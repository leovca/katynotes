declare module '@fugood/react-native-audio-pcm-stream' {
  type Options = {
    sampleRate: number;
    channels: 1 | 2;
    bitsPerSample: 8 | 16;
    /** Android: MediaRecorder.AudioSource (6 = VOICE_RECOGNITION). */
    audioSource?: number;
    bufferSize?: number;
    wavFile?: string;
  };
  const LiveAudioStream: {
    init(options: Options): Promise<void> | void;
    start(): void;
    stop(): Promise<string> | void;
    on(event: 'data', cb: (base64: string) => void): { remove(): void };
  };
  export default LiveAudioStream;
}
