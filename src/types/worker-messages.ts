/**
 * Type-safe worker message definitions for communication between
 * the main thread and the video processing worker.
 */

export interface Resolution {
  width: number;
  height: number;
}

export interface PreviewCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ImageModel = 'general' | 'anime';

// Messages sent FROM main thread TO worker
export type WorkerRequestMessage =
  | { cmd: 'isSupported' }
  | { cmd: 'init'; data: InitData }
  | { cmd: 'network'; data: NetworkData }
  | { cmd: 'preview'; data: PreviewData }
  | { cmd: 'processImage'; bitmap: ImageBitmap; outputResolution: Resolution }
  | { cmd: 'process'; inputHandle: FileSystemFileHandle; outputHandle?: FileSystemFileHandle; outputResolution: Resolution; wasmFilePath: string }
  | { cmd: 'pause' }
  | { cmd: 'resume' };

export interface InitData {
  bitmap: ImageBitmap;
  upscaled: OffscreenCanvas;
  original: OffscreenCanvas;
  resolution: Resolution;
  outputResolution: Resolution;
  previewResolution: Resolution;
  previewCrop: PreviewCrop;
  name: string;
  weights?: any;
  weightsUrl?: string;
}

export interface NetworkData {
  name: string;
  bitmap: ImageBitmap;
  weights?: any;
  weightsUrl?: string;
  outputResolution: Resolution;
  previewResolution: Resolution;
  requestId: number;
}

export interface PreviewData {
  bitmap: ImageBitmap;
  outputResolution: Resolution;
  previewResolution: Resolution;
  requestId: number;
}

// Messages sent FROM worker TO main thread
export type WorkerResponseMessage =
  | { cmd: 'ready'; data: { renderTimeMs: number; outputResolution: Resolution } }
  | { cmd: 'previewed'; data: { renderTimeMs: number; outputResolution: Resolution; requestId: number } }
  | { cmd: 'previewError'; data: { message: string; requestId: number } }
  | { cmd: 'isSupported'; data: boolean }
  | { cmd: 'progress'; data: number }
  | { cmd: 'eta'; data: string }
  | { cmd: 'process' }
  | { cmd: 'imageFinished'; data: Blob }
  | { cmd: 'error'; data: string }
  | { cmd: 'finished'; data: Blob | null }
  | { cmd: 'paused' }
  | { cmd: 'resumed' };

// Type guard helpers
export function isWorkerRequestMessage(msg: any): msg is WorkerRequestMessage {
  return msg && typeof msg.cmd === 'string';
}

export function isWorkerResponseMessage(msg: any): msg is WorkerResponseMessage {
  return msg && typeof msg.cmd === 'string';
}

