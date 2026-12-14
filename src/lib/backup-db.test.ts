/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { buildBackupData, createBackupZip, readBackup } from './backup.ts';
import { readAll, restoreBackup, type Sql } from './backup-db.ts';
import { migrate } from './db.ts';

// Banco SQLite real em memória, com o mesmo esquema do app (migrate de db.ts).
async function openDb() {
  const raw = new DatabaseSync(':memory:');
  await migrate({ execAsync: async (s: string) => raw.exec(s) } as any);
  const sql: Sql = {
    run: async (q, ...p) => ({ lastInsertRowId: Number(raw.prepare(q).run(...p).lastInsertRowid) }),
    all: async <T,>(q: string, ...p: (string | number | null)[]) => raw.prepare(q).all(...p) as T[],
    transaction: async (task) => {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return sql;
}

async function seed(sql: Sql) {
  const w = (await sql.run("INSERT INTO folders (name, parent_id) VALUES ('Trabalho', NULL)")).lastInsertRowId;
  const m = (await sql.run("INSERT INTO folders (name, parent_id) VALUES ('Reuniões', ?)", w)).lastInsertRowId;
  await sql.run("INSERT INTO folders (name, parent_id) VALUES ('Vazia', NULL)");
  await sql.run("INSERT INTO notes (folder_id, title, content, transcript, created_at, updated_at) VALUES (?, 'Daily', 'texto', 'fala', '2026-12-01 10:00:00', '2026-12-02 10:00:00')", m);
  await sql.run("INSERT INTO notes (folder_id, title, content, transcript, created_at, updated_at) VALUES (NULL, 'Solta', 'na raiz', '', '2026-12-03 10:00:00', '2026-12-03 10:00:00')");
}

const snapshot = async (sql: Sql) => {
  const { folders, notes } = await readAll(sql);
  const path = (id: number | null): string => {
    if (id == null) return '';
    const f = folders.find((x) => x.id === id)!;
    return [path(f.parent_id), f.name].filter(Boolean).join('/');
  };
  return {
    folders: folders.map((f) => path(f.id)).sort(),
    notes: notes.map((n) => `${path(n.folder_id)}|${n.title}|${n.content}|${n.transcript}|${n.created_at}|${n.updated_at}`).sort(),
  };
};

test('exportar -> zip -> restaurar em banco vazio recria tudo igual, com datas originais', async () => {
  const a = await openDb();
  await seed(a);
  const { folders, notes } = await readAll(a);
  const data = readBackup(createBackupZip(buildBackupData(folders, notes)));

  const b = await openDb();
  const res = await restoreBackup(b, data, 'replace');
  assert.deepEqual(res, { foldersCreated: 3, foldersReused: 0, notesCreated: 2, notesSkipped: 0 });
  assert.deepEqual(await snapshot(b), await snapshot(a));
});

test('replace apaga o que existia antes', async () => {
  const a = await openDb();
  await seed(a);
  const { folders, notes } = await readAll(a);
  const data = buildBackupData(folders, notes);

  const b = await openDb();
  await b.run("INSERT INTO folders (name, parent_id) VALUES ('Lixo', NULL)");
  await b.run("INSERT INTO notes (folder_id, title, content) VALUES (NULL, 'velha', 'x')");
  await restoreBackup(b, data, 'replace');
  assert.deepEqual(await snapshot(b), await snapshot(a));
});

test('merge reaproveita pastas, não duplica notas e mantém as que já existiam', async () => {
  const a = await openDb();
  await seed(a);
  const { folders, notes } = await readAll(a);
  const data = buildBackupData(folders, notes);

  const b = await openDb();
  await seed(b); // já tem tudo
  const w = (await b.all<{ id: number }>("SELECT id FROM folders WHERE name = 'Trabalho'"))[0].id;
  await b.run("INSERT INTO notes (folder_id, title, content) VALUES (?, 'Só no aparelho', 'ok')", w);

  const res = await restoreBackup(b, data, 'merge');
  assert.deepEqual(res, { foldersCreated: 0, foldersReused: 3, notesCreated: 0, notesSkipped: 2 });
  const snap = await snapshot(b);
  assert.equal(snap.notes.length, 3);
  assert.ok(snap.notes.some((n) => n.includes('Só no aparelho')));

  // Rodar o merge de novo não muda nada (idempotente).
  const again = await restoreBackup(b, data, 'merge');
  assert.equal(again.notesCreated, 0);
  assert.deepEqual(await snapshot(b), snap);
});

test('merge adiciona só o que falta, criando pastas novas sob pastas existentes', async () => {
  const a = await openDb();
  await seed(a);
  const { folders, notes } = await readAll(a);
  const data = buildBackupData(folders, notes);

  const b = await openDb();
  await b.run("INSERT INTO folders (name, parent_id) VALUES ('trabalho', NULL)"); // mesmo nome, outra caixa
  const res = await restoreBackup(b, data, 'merge');
  assert.deepEqual([res.foldersCreated, res.foldersReused, res.notesCreated], [2, 1, 2]);
  const snap = await snapshot(b);
  assert.deepEqual(snap.folders, ['Vazia', 'trabalho', 'trabalho/Reuniões']);
});

test('se algo falhar no meio, a transação desfaz tudo', async () => {
  const a = await openDb();
  await seed(a);
  const { folders, notes } = await readAll(a);
  const data = buildBackupData(folders, notes);
  data.notes[1].created_at = null as any; // viola NOT NULL / lógica no meio da restauração

  const b = await openDb();
  await b.run("INSERT INTO notes (folder_id, title, content) VALUES (NULL, 'minha', 'x')");
  await assert.rejects(restoreBackup(b, data, 'replace'));
  const snap = await snapshot(b);
  assert.equal(snap.notes.length, 1);
  assert.match(snap.notes[0], /minha/);
});
