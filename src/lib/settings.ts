import * as SecureStore from 'expo-secure-store';

import type { LlmConfig } from './agents.ts';
import type { WhisperModelId } from './whisper.ts';

export type Settings = LlmConfig & { whisperModel: WhisperModelId; lastBackupAt?: string };

export const PROVIDER_PRESETS: { label: string; baseUrl: string; model: string }[] = [
  { label: 'Alibaba Qwen (intl)', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { label: 'Alibaba Qwen (China)', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'qwen/qwen-2.5-72b-instruct' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { label: 'Ollama (rede local)', baseUrl: 'http://192.168.0.10:11434/v1', model: 'qwen2.5:7b' },
];

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: PROVIDER_PRESETS[0].baseUrl,
  model: PROVIDER_PRESETS[0].model,
  apiKey: '',
  whisperModel: 'small-q5_1',
};

const KEY = 'katynotes.settings.v1';

export async function loadSettings(): Promise<Settings> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(settings));
}
