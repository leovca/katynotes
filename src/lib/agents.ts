// Agentes de IA. Falam com qualquer API compatível com a OpenAI
// (OpenAI, Alibaba Qwen/DashScope, Groq, OpenRouter, Ollama, LM Studio...).
// Sem dependências de React Native: testado em agents.test.ts.

import { renderTreeForPrompt, resolvePath, ROOT_LABEL, splitPath } from './tree.ts';
import type { Folder, NoteSummary } from './tree.ts';

export type LlmConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
};

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type OrganizedNote = { title: string; content: string };

export type FolderSuggestion = {
  /** Caminho sugerido, ex.: "Trabalho/Reuniões". "" = raiz. */
  path: string;
  /** Pasta existente mais funda do caminho (null = raiz). */
  existingId: number | null;
  /** Segmentos que ainda não existem e serão criados ao confirmar. */
  missing: string[];
  reason: string;
  confidence: number;
};

export class LlmError extends Error {}

const TIMEOUT_MS = 90_000;

/** Extrai o primeiro objeto JSON de uma resposta (tolera ```json, <think>, texto extra). */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : cleaned;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) throw new LlmError('O modelo não devolveu JSON.');
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new LlmError('O modelo devolveu um JSON inválido.');
  }
}

export function chatUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

/** Chamada a /chat/completions pedindo JSON; refaz sem response_format se o provedor não suportar. */
export async function chatJson(
  config: LlmConfig,
  messages: ChatMessage[],
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  if (!config.baseUrl.trim() || !config.model.trim()) {
    throw new LlmError('Configure a URL da API e o modelo nas Configurações.');
  }
  const send = async (useJsonMode: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await fetchImpl(chatUrl(config.baseUrl), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
        },
        body: JSON.stringify({
          model: config.model.trim(),
          messages,
          temperature: 0.2,
          ...(useJsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
    } catch (e) {
      const aborted = e instanceof Error && e.name === 'AbortError';
      throw new LlmError(aborted ? 'A API demorou demais para responder.' : `Falha de rede: ${String(e)}`);
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await send(true);
  if (res.status === 400 || res.status === 422) {
    const body = await res.text();
    if (!/response_format|json_object|json mode/i.test(body)) {
      throw new LlmError(`A API recusou o pedido (${res.status}): ${body.slice(0, 300)}`);
    }
    res = await send(false);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const hint = res.status === 401 || res.status === 403 ? ' Verifique a chave da API.' : '';
    throw new LlmError(`A API respondeu ${res.status}.${hint} ${body.slice(0, 300)}`.trim());
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new LlmError('A API devolveu uma resposta vazia.');
  }
  return extractJson(content);
}

// ---------- Agente 1: Redator — transforma a fala em uma nota organizada ----------

const ORGANIZER_PROMPT = `Você é o Redator de um app de notas por voz.
Recebe a transcrição automática (Whisper) de uma nota falada em português.
Sua tarefa:
- Corrigir erros óbvios de transcrição, pontuação e repetições da fala ("é...", "tipo", "né").
- Organizar o conteúdo em Markdown simples: parágrafos curtos, listas com "-" quando houver itens ou tarefas ("- [ ]" para afazeres).
- NÃO inventar informações nem resumir demais: preserve todos os fatos, nomes, datas e números ditos.
- Criar um título curto (até 60 caracteres) e descritivo.
Responda SOMENTE com JSON: {"title": "...", "content": "..."}`;

export async function organizeNote(
  config: LlmConfig,
  transcript: string,
  fetchImpl?: typeof fetch,
): Promise<OrganizedNote> {
  const json = (await chatJson(
    config,
    [
      { role: 'system', content: ORGANIZER_PROMPT },
      { role: 'user', content: `Transcrição:\n"""\n${transcript}\n"""` },
    ],
    fetchImpl,
  )) as Partial<OrganizedNote>;
  const title = typeof json.title === 'string' ? json.title.trim() : '';
  const content = typeof json.content === 'string' ? json.content.trim() : '';
  return {
    title: title || transcript.slice(0, 60),
    content: content || transcript,
  };
}

// ---------- Agente 2: Arquivista — decide em qual pasta a nota deve ficar ----------

const FOLDER_PROMPT = `Você é o Arquivista de um app de notas organizado em pastas (pastas podem ter subpastas).
Recebe a estrutura atual (caminhos completos e títulos de notas de cada pasta) e uma nota nova.
Sugira de 1 a 3 lugares para guardar a nota, do mais provável para o menos provável.
Regras:
- Prefira pastas existentes; use o caminho EXATAMENTE como aparece na estrutura (ex.: "Trabalho/Reuniões").
- Só proponha uma pasta nova se nenhuma existente servir bem; nesse caso use um caminho que parta de uma pasta existente quando fizer sentido (ex.: "Trabalho/Projeto X") e nomes curtos.
- Para a raiz use o caminho "".
- "confidence" vai de 0 a 1. "reason" é uma frase curta em português explicando a escolha.
Responda SOMENTE com JSON: {"suggestions": [{"path": "...", "confidence": 0.0, "reason": "..."}]}`;

export async function suggestFolders(
  config: LlmConfig,
  note: OrganizedNote,
  folders: Folder[],
  notes: NoteSummary[],
  fetchImpl?: typeof fetch,
): Promise<FolderSuggestion[]> {
  const tree = renderTreeForPrompt(folders, notes);
  const json = (await chatJson(
    config,
    [
      { role: 'system', content: FOLDER_PROMPT },
      {
        role: 'user',
        content: `Estrutura atual:\n${tree}\n\nNota nova:\nTítulo: ${note.title}\nConteúdo:\n${note.content.slice(0, 4000)}`,
      },
    ],
    fetchImpl,
  )) as { suggestions?: unknown };
  return normalizeSuggestions(json.suggestions, folders);
}

export function normalizeSuggestions(raw: unknown, folders: Folder[]): FolderSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: FolderSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawPath = typeof obj.path === 'string' ? obj.path : '';
    const segments = splitPath(rawPath.replace(new RegExp(`^${ROOT_LABEL}\\s*/?`, 'i'), ''));
    const { existingId, missing } = resolvePath(folders, segments.join('/'));
    const key = `${existingId}|${missing.join('/').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const confidence = Number(obj.confidence);
    out.push({
      path: segments.join('/'),
      existingId,
      missing,
      reason: typeof obj.reason === 'string' ? obj.reason : '',
      confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.5,
    });
    if (out.length === 3) break;
  }
  return out;
}

/** Testa a conexão com a API configurada. */
export async function pingLlm(config: LlmConfig, fetchImpl?: typeof fetch): Promise<void> {
  await chatJson(
    config,
    [
      { role: 'system', content: 'Responda somente com JSON.' },
      { role: 'user', content: 'Responda {"ok": true}' },
    ],
    fetchImpl,
  );
}
