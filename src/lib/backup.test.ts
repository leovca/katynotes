/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import {
  backupFileName,
  BackupError,
  buildBackupData,
  buildMarkdownFiles,
  createBackupZip,
  parseBackup,
  readBackup,
  safeName,
} from './backup.ts';

const folders = [
  { id: 1, name: 'Trabalho', parent_id: null },
  { id: 2, name: 'Reuniões', parent_id: 1 },
  { id: 3, name: 'Ideias', parent_id: null },
  { id: 4, name: 'ideias?', parent_id: null },
];
const note = (id: number, folder_id: number | null, title: string, extra = {}) => ({
  id, folder_id, title, content: `conteúdo ${id}`, transcript: '', created_at: '2026-12-01 10:00:00', updated_at: '2026-12-02 11:00:00', ...extra,
});
const notes = [
  note(1, 2, 'Daily 10/12', { transcript: 'é... a daily\nfoi boa' }),
  note(2, 2, 'Daily 10/12'),
  note(3, null, '???'),
  note(4, 3, 'Ideia A'),
];

test('zip -> readBackup devolve exatamente os mesmos dados (inclusive acentos)', () => {
  const data = buildBackupData(folders, notes, new Date('2026-12-14T12:00:00Z'));
  const back = readBackup(createBackupZip(data));
  assert.deepEqual(back, data);
});

test('readBackup aceita o backup.json solto', () => {
  const data = buildBackupData(folders, notes);
  assert.deepEqual(readBackup(new TextEncoder().encode(JSON.stringify(data))), data);
});

test('o zip traz markdown com a mesma estrutura de pastas e sem colisões de nome', () => {
  const zip = unzipSync(createBackupZip(buildBackupData(folders, notes)));
  const names = Object.keys(zip).sort();
  assert.ok(names.includes('backup.json') && names.includes('LEIA-ME.txt'));
  assert.ok(names.includes('markdown/Trabalho/Reuniões/Daily 10-12.md'));
  assert.ok(names.includes('markdown/Trabalho/Reuniões/Daily 10-12 (2).md'));
  assert.ok(names.includes('markdown/---.md'));
  assert.ok(names.includes('markdown/Ideias/Ideia A.md'));
  const md = strFromU8(zip['markdown/Trabalho/Reuniões/Daily 10-12.md']);
  assert.match(md, /^---\ncriada: 2026-12-01 10:00:00/);
  assert.match(md, /# Daily 10\/12\n\nconteúdo 1/);
  assert.match(md, /> é\.\.\. a daily\n> foi boa/);
});

test('pastas irmãs com nome igual depois de limpar não se sobrescrevem', () => {
  const data = buildBackupData(folders, [note(9, 3, 'a'), note(10, 4, 'a')]);
  const paths = buildMarkdownFiles(data).map((f) => f.path).sort();
  assert.deepEqual(paths, ['Ideias/a.md', 'ideias-/a.md']);
});

test('safeName remove caracteres proibidos e limita o tamanho', () => {
  assert.equal(safeName('a/b:c*d', 'x'), 'a-b-c-d');
  assert.equal(safeName('  ..oculto. ', 'x'), 'oculto');
  assert.equal(safeName('   ', 'x'), 'x');
  assert.equal(safeName('a'.repeat(200), 'x').length, 80);
});

test('parseBackup rejeita arquivos que não são backup, versões novas e dados quebrados', () => {
  const ok = buildBackupData(folders, notes);
  assert.throws(() => parseBackup(null), BackupError);
  assert.throws(() => parseBackup({ ...ok, format: 'outro' }), /não é um backup/);
  assert.throws(() => parseBackup({ ...ok, version: 99 }), /versão mais nova/);
  assert.throws(() => parseBackup({ ...ok, folders: [{ id: 1, name: 'A', parent_id: 7 }] }), /não existe/);
  assert.throws(
    () => parseBackup({ ...ok, folders: [{ id: 1, name: 'A', parent_id: 2 }, { id: 2, name: 'B', parent_id: 1 }], notes: [] }),
    /ciclo/,
  );
  assert.throws(() => parseBackup({ ...ok, folders: [{ id: 1, name: 'A', parent_id: null }, { id: 1, name: 'B', parent_id: null }] }), /repetidas/);
  assert.throws(() => parseBackup({ ...ok, notes: [note(1, 99, 't')] }), /não existe/);
  assert.throws(() => parseBackup({ ...ok, notes: [{ id: 1, folder_id: null, title: 5, content: '' }] }), /nota inválida/);
});

test('readBackup reclama de arquivos que não são zip nem json', () => {
  assert.throws(() => readBackup(new Uint8Array([1, 2, 3, 4])), BackupError);
  assert.throws(() => readBackup(new Uint8Array()), BackupError);
});

test('backupFileName usa data e hora locais', () => {
  assert.equal(backupFileName(new Date(2026, 11, 4, 9, 5)), 'katynotes-backup-2026-12-04-0905.zip');
});
