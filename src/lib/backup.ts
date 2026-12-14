// Formato do backup: um .zip com
//   backup.json  -> tudo (pastas, notas, transcrições); é o que o app restaura
//   markdown/    -> cópia legível: uma pasta por pasta e um .md por nota (abre no Obsidian, VS Code...)
// Sem dependências de React Native: testado em backup.test.ts.

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import type { Folder } from './tree.ts';

export const BACKUP_FORMAT = 'katynotes-backup';
export const BACKUP_VERSION = 1;

export type BackupNote = {
  id: number;
  folder_id: number | null;
  title: string;
  content: string;
  transcript: string;
  created_at: string;
  updated_at: string;
};

export type BackupData = {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  folders: Folder[];
  notes: BackupNote[];
};

export class BackupError extends Error {}

export function buildBackupData(folders: Folder[], notes: BackupNote[], now = new Date()): BackupData {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    folders: folders.map((f) => ({ id: f.id, name: f.name, parent_id: f.parent_id })),
    notes: notes.map((n) => ({
      id: n.id,
      folder_id: n.folder_id,
      title: n.title,
      content: n.content,
      transcript: n.transcript ?? '',
      created_at: n.created_at,
      updated_at: n.updated_at,
    })),
  };
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** Valida um backup lido de arquivo e devolve uma versão normalizada. Nunca confia no conteúdo. */
export function parseBackup(raw: unknown): BackupData {
  if (!raw || typeof raw !== 'object') throw new BackupError('O arquivo não é um backup do KatyNotes.');
  const obj = raw as Record<string, unknown>;
  if (obj.format !== BACKUP_FORMAT) throw new BackupError('O arquivo não é um backup do KatyNotes.');
  if (!isInt(obj.version) || obj.version < 1) throw new BackupError('Versão de backup inválida.');
  if (obj.version > BACKUP_VERSION) {
    throw new BackupError('Este backup foi criado por uma versão mais nova do app. Atualize o KatyNotes e tente de novo.');
  }
  if (!Array.isArray(obj.folders) || !Array.isArray(obj.notes)) {
    throw new BackupError('Backup incompleto: faltam pastas ou notas.');
  }
  const exportedAt = typeof obj.exportedAt === 'string' ? obj.exportedAt : '';

  const folders: Folder[] = [];
  const ids = new Set<number>();
  for (const f of obj.folders as unknown[]) {
    const r = (f ?? {}) as Record<string, unknown>;
    if (!isInt(r.id) || typeof r.name !== 'string' || !r.name.trim()) {
      throw new BackupError('Backup corrompido: pasta inválida.');
    }
    if (r.parent_id !== null && !isInt(r.parent_id)) throw new BackupError('Backup corrompido: pasta inválida.');
    if (ids.has(r.id)) throw new BackupError('Backup corrompido: pastas repetidas.');
    ids.add(r.id);
    folders.push({ id: r.id, name: r.name.trim(), parent_id: r.parent_id });
  }
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (const f of folders) {
    if (f.parent_id != null && !byId.has(f.parent_id)) {
      throw new BackupError('Backup corrompido: pasta aponta para uma pasta que não existe.');
    }
    const seen = new Set<number>([f.id]);
    for (let p = f.parent_id; p != null; p = byId.get(p)!.parent_id) {
      if (seen.has(p)) throw new BackupError('Backup corrompido: pastas em ciclo.');
      seen.add(p);
    }
  }

  const notes: BackupNote[] = [];
  for (const n of obj.notes as unknown[]) {
    const r = (n ?? {}) as Record<string, unknown>;
    if (!isInt(r.id) || typeof r.title !== 'string' || typeof r.content !== 'string') {
      throw new BackupError('Backup corrompido: nota inválida.');
    }
    if (r.folder_id !== null && !isInt(r.folder_id)) throw new BackupError('Backup corrompido: nota inválida.');
    if (r.folder_id != null && !ids.has(r.folder_id)) {
      throw new BackupError('Backup corrompido: nota aponta para uma pasta que não existe.');
    }
    const created = typeof r.created_at === 'string' && r.created_at ? r.created_at : exportedAt;
    notes.push({
      id: r.id,
      folder_id: r.folder_id,
      title: r.title,
      content: r.content,
      transcript: typeof r.transcript === 'string' ? r.transcript : '',
      created_at: created,
      updated_at: typeof r.updated_at === 'string' && r.updated_at ? r.updated_at : created,
    });
  }
  return { format: BACKUP_FORMAT, version: obj.version, exportedAt, folders, notes };
}

// ---------- Markdown legível ----------

/** Nome seguro para arquivo/pasta em qualquer sistema (Windows, Android, macOS). */
export function safeName(name: string, fallback: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 80)
    .trim();
  return cleaned || fallback;
}

function uniqueName(taken: Set<string>, base: string, ext = ''): string {
  let candidate = `${base}${ext}`;
  for (let i = 2; taken.has(candidate.toLowerCase()); i++) candidate = `${base} (${i})${ext}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

export function buildMarkdownFiles(data: BackupData): { path: string; content: string }[] {
  const children = new Map<number | null, Folder[]>();
  for (const f of data.folders) {
    const list = children.get(f.parent_id) ?? [];
    list.push(f);
    children.set(f.parent_id, list);
  }
  // Caminho em disco de cada pasta, sem colisões entre irmãs ("Ideias" e "ideias?" viram "Ideias" e "ideias- (2)").
  const dirOf = new Map<number | null, string>([[null, '']]);
  const walk = (parent: number | null) => {
    const taken = new Set<string>();
    const list = (children.get(parent) ?? []).slice().sort((a, b) => a.id - b.id);
    for (const f of list) {
      const name = uniqueName(taken, safeName(f.name, 'Pasta'));
      const base = dirOf.get(parent)!;
      dirOf.set(f.id, base ? `${base}/${name}` : name);
      walk(f.id);
    }
  };
  walk(null);

  const files: { path: string; content: string }[] = [];
  const takenIn = new Map<string, Set<string>>();
  const notes = data.notes.slice().sort((a, b) => a.id - b.id);
  for (const n of notes) {
    const dir = dirOf.get(n.folder_id) ?? '';
    const taken = takenIn.get(dir) ?? new Set<string>();
    takenIn.set(dir, taken);
    const file = uniqueName(taken, safeName(n.title, 'Sem título'), '.md');
    const lines = [
      '---',
      `criada: ${n.created_at}`,
      `atualizada: ${n.updated_at}`,
      '---',
      '',
      `# ${n.title}`,
      '',
      n.content.trimEnd(),
      '',
    ];
    if (n.transcript.trim()) lines.push('## Transcrição original', '', ...n.transcript.trim().split('\n').map((l) => `> ${l}`), '');
    files.push({ path: dir ? `${dir}/${file}` : file, content: lines.join('\n') });
  }
  return files;
}

// ---------- Zip ----------

const README = `KatyNotes — backup
===================
backup.json  Cópia completa. É este arquivo que o app KatyNotes restaura (Configurações > Restaurar backup).
markdown/    Cópia legível: uma pasta por pasta e um arquivo .md por nota. Pode abrir em qualquer editor.

A chave da API e os modelos do Whisper não fazem parte do backup.
`;

export function createBackupZip(data: BackupData): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'backup.json': strToU8(JSON.stringify(data, null, 2)),
    'LEIA-ME.txt': strToU8(README),
  };
  for (const f of buildMarkdownFiles(data)) entries[`markdown/${f.path}`] = strToU8(f.content);
  return zipSync(entries, { level: 6 });
}

/** Lê um backup: aceita o .zip gerado pelo app ou o backup.json solto. */
export function readBackup(bytes: Uint8Array): BackupData {
  let jsonText: string;
  if (bytes.length > 0 && bytes[0] === 0x7b /* "{" */) {
    jsonText = strFromU8(bytes);
  } else {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(bytes, { filter: (f) => f.name === 'backup.json' });
    } catch {
      throw new BackupError('Não consegui abrir o arquivo. Ele precisa ser um backup .zip do KatyNotes.');
    }
    const json = files['backup.json'];
    if (!json) throw new BackupError('Este .zip não contém um backup.json do KatyNotes.');
    jsonText = strFromU8(json);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new BackupError('O backup.json está corrompido.');
  }
  return parseBackup(parsed);
}

export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `katynotes-backup-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.zip`;
}
