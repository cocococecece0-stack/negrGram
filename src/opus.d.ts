/// <reference types="vite/client" />
declare module "opus-recorder" {
  export default class Recorder {
    constructor(options: {
      encoderPath: string;
      numberOfChannels: number;
      encoderSampleRate: number;
      encoderBitRate: number;
    });
    ondataavailable: (data: Uint8Array) => void;
    start(): Promise<void>;
    stop(): Promise<void>;
    close(): void;
  }
}
