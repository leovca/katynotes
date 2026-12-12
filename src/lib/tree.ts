// Funções puras sobre a árvore de pastas (sem dependências de React Native),
// usadas pelas telas, pelo banco e pelos agentes. Testadas em tree.test.ts.

export type Folder = {
  id: number;
  name: string;
  parent_id: number | null;
};

export type NoteSummary = {
  id: number;
  folder_id: number | null;
  title: string;
};

export type FolderPathEntry = {
  id: number;
  path: string;
  depth: number;
};

export const ROOT_LABEL = 'Início';

/** Divide "Trabalho / Reuniões/" em ["Trabalho", "Reuniões"]. */
export function splitPath(path: string): string[] {
  return path
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== ROOT_LABEL);
}

function byId(folders: Folder[]): Map<number, Folder> {
  return new Map(folders.map((f) => [f.id, f]));
}

/** Caminho completo de uma pasta, ex.: "Trabalho/Reuniões". Pasta raiz (null) = "". */
export function folderPath(folders: Folder[], id: number | null): string {
  if (id == null) return '';
  const map = byId(folders);
  const parts: string[] = [];
  const seen = new Set<number>();
  let current = map.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parent_id == null ? undefined : map.get(current.parent_id);
  }
  return parts.join('/');
}

/** Todas as pastas em ordem de árvore (pais antes dos filhos, irmãos em ordem alfabética). */
export function allFolderPaths(folders: Folder[]): FolderPathEntry[] {
  const children = new Map<number | null, Folder[]>();
  for (const f of folders) {
    const list = children.get(f.parent_id) ?? [];
    list.push(f);
    children.set(f.parent_id, list);
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  const out: FolderPathEntry[] = [];
  const walk = (parent: number | null, prefix: string, depth: number, seen: Set<number>) => {
    for (const f of children.get(parent) ?? []) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      const path = prefix ? `${prefix}/${f.name}` : f.name;
      out.push({ id: f.id, path, depth });
      walk(f.id, path, depth + 1, seen);
    }
  };
  walk(null, '', 0, new Set());
  return out;
}

/**
 * Procura um caminho na árvore (sem diferenciar maiúsculas/acentos).
 * Retorna a pasta mais funda que existe e os segmentos que ainda faltam criar.
 */
export function resolvePath(
  folders: Folder[],
  path: string,
): { existingId: number | null; missing: string[] } {
  const segments = splitPath(path);
  let parent: number | null = null;
  for (let i = 0; i < segments.length; i++) {
    const wanted = normalize(segments[i]);
    const match = folders.find((f) => f.parent_id === parent && normalize(f.name) === wanted);
    if (!match) return { existingId: parent, missing: segments.slice(i) };
    parent = match.id;
  }
  return { existingId: parent, missing: [] };
}

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Representação textual da base para o agente: cada pasta com caminho completo
 * e alguns títulos de notas, para ele entender o assunto de cada pasta.
 */
export function renderTreeForPrompt(
  folders: Folder[],
  notes: NoteSummary[],
  maxNotesPerFolder = 8,
): string {
  const notesBy = new Map<number | null, string[]>();
  for (const n of notes) {
    const list = notesBy.get(n.folder_id) ?? [];
    list.push(n.title);
    notesBy.set(n.folder_id, list);
  }
  const line = (label: string, depth: number, titles: string[] | undefined) => {
    const indent = '  '.repeat(depth);
    const shown = (titles ?? []).slice(0, maxNotesPerFolder);
    const extra = (titles?.length ?? 0) - shown.length;
    const notesText = shown.length
      ? ` — notas: ${shown.map((t) => `"${t}"`).join(', ')}${extra > 0 ? ` (+${extra})` : ''}`
      : '';
    return `${indent}- ${label}${notesText}`;
  };
  const lines = [line(`${ROOT_LABEL} (raiz)`, 0, notesBy.get(null))];
  for (const entry of allFolderPaths(folders)) {
    lines.push(line(entry.path, entry.depth + 1, notesBy.get(entry.id)));
  }
  return lines.join('\n');
}
