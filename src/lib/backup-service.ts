// Ponte entre o backup (puro) e o celular: SQLite do app, arquivos, compartilhar e seletor de arquivo.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import { backupFileName, buildBackupData, createBackupZip, readBackup, type BackupData } from './backup.ts';
import { readAll, restoreBackup, type RestoreMode, type RestoreResult, type Sql } from './backup-db.ts';

function toSql(db: SQLiteDatabase): Sql {
  return {
    run: async (sql, ...params) => ({ lastInsertRowId: (await db.runAsync(sql, params)).lastInsertRowId }),
    all: <T,>(sql: string, ...params: (string | number | null)[]) => db.getAllAsync<T>(sql, params),
    transaction: (task) => db.withTransactionAsync(task),
  };
}

/** Gera o .zip e abre o menu de compartilhar (Drive, e-mail, WhatsApp, "Salvar em arquivos"...). */
export async function exportBackup(db: SQLiteDatabase): Promise<{ folders: number; notes: number }> {
  const { folders, notes } = await readAll(toSql(db));
  const data = buildBackupData(folders, notes);
  const file = new File(Paths.cache, backupFileName());
  if (file.exists) file.delete();
  file.create();
  await file.write(createBackupZip(data));
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Este aparelho não tem menu de compartilhar. O backup ficou em: ' + file.uri);
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/zip',
    UTI: 'public.zip-archive',
    dialogTitle: 'Salvar backup do KatyNotes',
  });
  return { folders: folders.length, notes: notes.length };
}

/** Abre o seletor de arquivos e lê o backup escolhido. null = o usuário cancelou. */
export async function pickBackup(): Promise<BackupData | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.[0]) return null;
  const picked = new File(res.assets[0].uri);
  try {
    return readBackup(await picked.bytes());
  } finally {
    if (picked.exists) picked.delete(); // era só uma cópia em cache
  }
}

export function restoreFromBackup(db: SQLiteDatabase, data: BackupData, mode: RestoreMode): Promise<RestoreResult> {
  return restoreBackup(toSql(db), data, mode);
}
