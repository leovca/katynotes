import LiveAudioStream from '@fugood/react-native-audio-pcm-stream';
import { PermissionsAndroid, Platform } from 'react-native';

export const SAMPLE_RATE = 16_000;

export async function ensureMicPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS pergunta sozinho na primeira gravação
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: 'Microfone',
    message: 'O app precisa do microfone para gravar suas notas.',
    buttonPositive: 'Permitir',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Nível de 0 a 1 de um trecho PCM 16 bits, para animar o botão. */
function level(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sum = 0;
  const n = Math.floor(bytes.byteLength / 2);
  for (let i = 0; i < n; i++) {
    const s = view.getInt16(i * 2, true) / 32768;
    sum += s * s;
  }
  return n ? Math.min(1, Math.sqrt(sum / n) * 4) : 0;
}

/** Grava PCM 16 kHz mono em memória (sem arquivo), pronto para o Whisper. */
export class PcmRecorder {
  private chunks: Uint8Array[] = [];
  private sub: { remove(): void } | null = null;

  async start(onLevel?: (level: number) => void) {
    this.chunks = [];
    await LiveAudioStream.init({
      sampleRate: SAMPLE_RATE,
      channels: 1,
      bitsPerSample: 16,
      audioSource: 6,
      bufferSize: 4096,
      wavFile: '',
    });
    this.sub = LiveAudioStream.on('data', (b64) => {
      const bytes = base64ToBytes(b64);
      this.chunks.push(bytes);
      onLevel?.(level(bytes));
    });
    LiveAudioStream.start();
  }

  async stop(): Promise<{ pcm: ArrayBuffer; seconds: number }> {
    await LiveAudioStream.stop();
    this.sub?.remove();
    this.sub = null;
    const total = this.chunks.reduce((n, c) => n + c.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of this.chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    this.chunks = [];
    return { pcm: out.buffer, seconds: total / 2 / SAMPLE_RATE };
  }
}
