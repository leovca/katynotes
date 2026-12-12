import { Directory, File, Paths } from 'expo-file-system';
import { initWhisper, type WhisperContext } from 'whisper.rn/index';

// Modelos multilíngues do whisper.cpp (quantizados). Baixados uma vez e guardados no aparelho.
export const WHISPER_MODELS = {
  'base-q5_1': { label: 'Base — rápido (~60 MB)', file: 'ggml-base-q5_1.bin' },
  'small-q5_1': { label: 'Small — equilibrado (~190 MB)', file: 'ggml-small-q5_1.bin' },
  'medium-q5_0': { label: 'Medium — mais preciso, lento (~540 MB)', file: 'ggml-medium-q5_0.bin' },
} as const;

export type WhisperModelId = keyof typeof WHISPER_MODELS;

const BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';

function modelsDir(): Directory {
  const dir = new Directory(Paths.document, 'whisper-models');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export function modelFile(id: WhisperModelId): File {
  return new File(modelsDir(), WHISPER_MODELS[id].file);
}

export function isModelDownloaded(id: WhisperModelId): boolean {
  const f = modelFile(id);
  return f.exists && (f.size ?? 0) > 1_000_000;
}

export async function downloadModel(id: WhisperModelId, onProgress?: (fraction: number) => void) {
  const target = modelFile(id);
  const partial = new File(modelsDir(), `${WHISPER_MODELS[id].file}.part`);
  if (partial.exists) partial.delete();
  await File.downloadFileAsync(BASE_URL + WHISPER_MODELS[id].file, partial, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0) onProgress?.(bytesWritten / totalBytes);
    },
  });
  if (target.exists) target.delete();
  partial.move(target);
}

export function deleteModel(id: WhisperModelId) {
  if (current?.id === id) {
    void current.ctx.then((c) => c.release()).catch(() => {});
    current = null;
  }
  const f = modelFile(id);
  if (f.exists) f.delete();
}

let current: { id: WhisperModelId; ctx: Promise<WhisperContext> } | null = null;

function getContext(id: WhisperModelId): Promise<WhisperContext> {
  if (current?.id === id) return current.ctx;
  if (current) void current.ctx.then((c) => c.release()).catch(() => {});
  const ctx = initWhisper({ filePath: modelFile(id).uri });
  current = { id, ctx };
  ctx.catch(() => {
    if (current?.ctx === ctx) current = null;
  });
  return ctx;
}

/** Transcreve PCM 16 kHz, mono, 16 bits (little-endian) inteiramente no aparelho. */
export async function transcribePcm(
  id: WhisperModelId,
  pcm: ArrayBuffer,
  onProgress?: (percent: number) => void,
): Promise<string> {
  if (!isModelDownloaded(id)) {
    throw new Error('Baixe o modelo do Whisper nas Configurações antes de gravar.');
  }
  const ctx = await getContext(id);
  const { promise } = ctx.transcribeData(pcm, {
    language: 'pt',
    prompt: 'Nota de voz em português, com pontuação.',
    onProgress,
  });
  const { result } = await promise;
  return result.trim();
}
