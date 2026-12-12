/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatUrl, extractJson, organizeNote, suggestFolders } from './agents.ts';

const config = { baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/', apiKey: 'k', model: 'qwen-plus' };
const folders = [
  { id: 1, name: 'Trabalho', parent_id: null },
  { id: 2, name: 'Reuniões', parent_id: 1 },
];

function fakeFetch(responses: { status: number; body: unknown }[], calls: any[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), headers: init.headers });
    const r = responses.shift()!;
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return new Response(text, { status: r.status });
  }) as unknown as typeof fetch;
}
const reply = (content: string) => ({ status: 200, body: { choices: [{ message: { content } }] } });

test('extractJson tolera cercas de código e <think>', () => {
  assert.deepEqual(extractJson('<think>hmm {x}</think>\n```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Claro! {"a": {"b": 2}} pronto'), { a: { b: 2 } });
  assert.throws(() => extractJson('sem json'));
});

test('chatUrl normaliza a URL base', () => {
  assert.equal(chatUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1/chat/completions');
  assert.equal(chatUrl('https://x/v1/chat/completions'), 'https://x/v1/chat/completions');
});

test('organizeNote envia modelo, chave e modo JSON', async () => {
  const calls: any[] = [];
  const note = await organizeNote(config, 'é... comprar pão e leite', fakeFetch([reply('{"title":"Compras","content":"- pão\\n- leite"}')], calls));
  assert.deepEqual(note, { title: 'Compras', content: '- pão\n- leite' });
  assert.equal(calls[0].url, 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions');
  assert.equal(calls[0].body.model, 'qwen-plus');
  assert.deepEqual(calls[0].body.response_format, { type: 'json_object' });
  assert.equal(calls[0].headers.Authorization, 'Bearer k');
});

test('refaz sem response_format quando o provedor não suporta', async () => {
  const calls: any[] = [];
  await organizeNote(config, 'oi', fakeFetch([
    { status: 400, body: { error: { message: "response_format is not supported" } } },
    reply('{"title":"Oi","content":"Oi"}'),
  ], calls));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.response_format, undefined);
});

test('erro 401 vira mensagem sobre a chave', async () => {
  await assert.rejects(organizeNote(config, 'oi', fakeFetch([{ status: 401, body: 'unauthorized' }])), /chave da API/);
});

test('suggestFolders resolve pastas existentes e novas, sem duplicar', async () => {
  const out = await suggestFolders(
    config,
    { title: 'Reunião com cliente', content: '...' },
    folders,
    [],
    fakeFetch([reply(JSON.stringify({ suggestions: [
      { path: 'Trabalho/Reuniões', confidence: 0.9, reason: 'É uma reunião' },
      { path: 'trabalho/reunioes', confidence: 0.8, reason: 'duplicada' },
      { path: 'Trabalho/Clientes', confidence: 1.7, reason: 'Pasta nova' },
      { path: '', reason: 'raiz' },
    ] }))]),
  );
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], { path: 'Trabalho/Reuniões', existingId: 2, missing: [], reason: 'É uma reunião', confidence: 0.9 });
  assert.deepEqual([out[1].existingId, out[1].missing, out[1].confidence], [1, ['Clientes'], 1]);
  assert.deepEqual([out[2].existingId, out[2].missing], [null, []]);
});
