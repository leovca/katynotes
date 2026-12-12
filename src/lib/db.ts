import type { SQLiteDatabase } from 'expo-sqlite';

import type { Folder, NoteSummary } from './tree.ts';

export type Note = {
  id: number;
  folder_id: number | null;
  title: string;
  content: string;
  transcript: string;
  created_at: string;
  updated_at: string;
};

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folder_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      transcript TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);
    CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
  `);
}

export const listFolders = (db: SQLiteDatabase) =>
  db.getAllAsync<Folder>('SELECT id, name, parent_id FROM folders');

export const listNoteSummaries = (db: SQLiteDatabase) =>
  db.getAllAsync<NoteSummary>('SELECT id, folder_id, title FROM notes ORDER BY updated_at DESC');

export const listNotesIn = (db: SQLiteDatabase, folderId: number | null) =>
  db.getAllAsync<Note>('SELECT * FROM notes WHERE folder_id IS ? ORDER BY updated_at DESC', folderId);

export const getNote = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<Note>('SELECT * FROM notes WHERE id = ?', id);

export async function createFolder(db: SQLiteDatabase, name: string, parentId: number | null) {
  const res = await db.runAsync('INSERT INTO folders (name, parent_id) VALUES (?, ?)', name.trim(), parentId);
  return res.lastInsertRowId;
}

/** Cria (na ordem) os segmentos que faltam sob `existingId` e devolve o id da pasta final. */
export async function ensurePath(db: SQLiteDatabase, existingId: number | null, missing: string[]) {
  let parent = existingId;
  for (const name of missing) parent = await createFolder(db, name, parent);
  return parent;
}

export const renameFolder = (db: SQLiteDatabase, id: number, name: string) =>
  db.runAsync('UPDATE folders SET name = ? WHERE id = ?', name.trim(), id);

/** Apaga a pasta, as subpastas e todas as notas dentro delas (ON DELETE CASCADE). */
export const deleteFolder = (db: SQLiteDatabase, id: number) =>
  db.runAsync('DELETE FROM folders WHERE id = ?', id);

export async function createNote(
  db: SQLiteDatabase,
  note: { folderId: number | null; title: string; content: string; transcript: string },
) {
  const res = await db.runAsync(
    'INSERT INTO notes (folder_id, title, content, transcript) VALUES (?, ?, ?, ?)',
    note.folderId,
    note.title.trim(),
    note.content,
    note.transcript,
  );
  return res.lastInsertRowId;
}

export const updateNote = (db: SQLiteDatabase, id: number, title: string, content: string) =>
  db.runAsync(
    "UPDATE notes SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ?",
    title.trim(),
    content,
    id,
  );

export const moveNote = (db: SQLiteDatabase, id: number, folderId: number | null) =>
  db.runAsync("UPDATE notes SET folder_id = ?, updated_at = datetime('now') WHERE id = ?", folderId, id);

export const deleteNote = (db: SQLiteDatabase, id: number) =>
  db.runAsync('DELETE FROM notes WHERE id = ?', id);
