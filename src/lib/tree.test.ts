/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allFolderPaths, folderPath, renderTreeForPrompt, resolvePath } from './tree.ts';

const folders = [
  { id: 1, name: 'Trabalho', parent_id: null },
  { id: 2, name: 'Reuniões', parent_id: 1 },
  { id: 3, name: 'Pessoal', parent_id: null },
  { id: 4, name: 'Saúde', parent_id: 3 },
  { id: 5, name: 'Clientes', parent_id: 1 },
];

test('folderPath monta o caminho completo', () => {
  assert.equal(folderPath(folders, 2), 'Trabalho/Reuniões');
  assert.equal(folderPath(folders, null), '');
});

test('allFolderPaths ordena em árvore', () => {
  assert.deepEqual(
    allFolderPaths(folders).map((f) => f.path),
    ['Pessoal', 'Pessoal/Saúde', 'Trabalho', 'Trabalho/Clientes', 'Trabalho/Reuniões'],
  );
});

test('resolvePath ignora acentos e maiúsculas e aponta o que falta', () => {
  assert.deepEqual(resolvePath(folders, 'trabalho/reunioes'), { existingId: 2, missing: [] });
  assert.deepEqual(resolvePath(folders, 'Pessoal/Saude/Exames'), { existingId: 4, missing: ['Exames'] });
  assert.deepEqual(resolvePath(folders, 'Estudos/IA'), { existingId: null, missing: ['Estudos', 'IA'] });
  assert.deepEqual(resolvePath(folders, ''), { existingId: null, missing: [] });
});

test('renderTreeForPrompt inclui títulos das notas', () => {
  const text = renderTreeForPrompt(folders, [{ id: 1, folder_id: 2, title: 'Daily 10/12' }]);
  assert.match(text, /Trabalho\/Reuniões — notas: "Daily 10\/12"/);
  assert.match(text, /^- Início \(raiz\)/);
});
