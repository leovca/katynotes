// Leitura e restauração do banco para o backup. Escrito sobre uma interface mínima (Sql)
// para rodar tanto com expo-sqlite no app quanto com node:sqlite nos testes.

import type { BackupData, BackupNote } from './backup.ts';
import { normalize, type Folder } from './tree.ts';

export interface Sql {
  run(sql: string, ...params: (string | number | null)[]): Promise<{ lastInsertRowId: number }>;
  all<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
  transaction(task: () => Promise<void>): Promise<void>;
}

export type RestoreMode = 'merge' | 'replace';

export type RestoreResult = {
  foldersCreated: number;
  foldersReused: number;
  notesCreated: number;
  notesSkipped: number;
};

export async function readAll(sql: Sql): Promise<{ folders: Folder[]; notes: BackupNote[] }> {
  const folders = await sql.all<Folder>('SELECT id, name, parent_id FROM folders ORDER BY id');
  const notes = await sql.all<BackupNote>(
    'SELECT id, folder_id, title, content, transcript, created_at, updated_at FROM notes ORDER BY id',
  );
  return { folders, notes };
}

const noteKey = (folderId: number | null, title: string, content: string) =>
  `${folderId ?? 'root'}\u0000${title}\u0000${content}`;

/**
 * Restaura um backup já validado (parseBackup).
 * - replace: apaga tudo e recria exatamente o que está no backup.
 * - merge: mantém o que existe; reaproveita pastas com o mesmo caminho e só adiciona
 *   as notas que ainda não existem (mesma pasta, mesmo título e mesmo conteúdo).
 * Tudo numa transação: se algo falhar, nada muda.
 */
export async function restoreBackup(sql: Sql, data: BackupData, mode: RestoreMode): Promise<RestoreResult> {
  const result: RestoreResult = { foldersCreated: 0, foldersReused: 0, notesCreated: 0, notesSkipped: 0 };

  await sql.transaction(async () => {
    if (mode === 'replace') {
      await sql.run('DELETE FROM notes');
      await sql.run('DELETE FROM folders');
    }
    const existingFolders = mode === 'merge' ? (await readAll(sql)).folders : [];

    // Pastas: pais antes dos filhos (parseBackup garante que não há ciclos).
    const idMap = new Map<number, number>();
    const pending = data.folders.slice().sort((a, b) => a.id - b.id);
    while (pending.length) {
      const before = pending.length;
      for (let i = 0; i < pending.length; ) {
        const f = pending[i];
        if (f.parent_id != null && !idMap.has(f.parent_id)) {
          i++;
          continue;
        }
        const parent = f.parent_id == null ? null : idMap.get(f.parent_id)!;
        const match = existingFolders.find((e) => e.parent_id === parent && normalize(e.name) === normalize(f.name));
        if (match) {
          idMap.set(f.id, match.id);
          result.foldersReused++;
        } else {
          const res = await sql.run('INSERT INTO folders (name, parent_id) VALUES (?, ?)', f.name, parent);
          existingFolders.push({ id: res.lastInsertRowId, name: f.name, parent_id: parent });
          idMap.set(f.id, res.lastInsertRowId);
          result.foldersCreated++;
        }
        pending.splice(i, 1);
      }
      if (pending.length === before) throw new Error('Backup inconsistente: não foi possível ordenar as pastas.');
    }

    // Notas.
    const known = new Set<string>();
    if (mode === 'merge') {
      for (const n of (await readAll(sql)).notes) known.add(noteKey(n.folder_id, n.title, n.content));
    }
    const notes = data.notes.slice().sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    for (const n of notes) {
      const folderId = n.folder_id == null ? null : idMap.get(n.folder_id)!;
      const key = noteKey(folderId, n.title, n.content);
      if (known.has(key)) {
        result.notesSkipped++;
        continue;
      }
      known.add(key);
      await sql.run(
        'INSERT INTO notes (folder_id, title, content, transcript, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        folderId,
        n.title,
        n.content,
        n.transcript,
        n.created_at,
        n.updated_at,
      );
      result.notesCreated++;
    }
  });

  return result;
}
