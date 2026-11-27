import WebSR from '@websr/websr';

import type {
  WorkerRequestMessage,
  WorkerResponseMessage,
  InitData,
  NetworkData,
  Resolution
} from './types/worker-messages';

// Processors
import pipelineProcessor from './processors/pipeline-processor';
 import mediabunnyProcessor from './processors/mediabunny-processor'; // Fallback if needed

// Worker state
let gpu: any | false;
let websr: WebSR;
let upscaled_canvas: OffscreenCanvas;
let original_canvas: OffscreenCanvas;
let resolution: Resolution;
let ctx: ImageBitmapRenderingContext | null;
let networkName: string;
let pauseLock: Promise<void> | null = null;
let resolvePause: (() => void) | null = null;
let networkSwitch: Promise<void> = Promise.resolve();

async function loadWeights(weights: any, weightsUrl?: string): Promise<any> {
  if (!weightsUrl) return weights;
  const response = await fetch(new URL(weightsUrl, self.location.href));
  if (!response.ok) throw new Error(`Could not load model weights: ${response.status} ${response.statusText}`);
  return WebSR.parseBinaryWeights(await response.arrayBuffer());
}

/**
 * Check if WebGPU is supported in this environment
 */
async function isSupported(): Promise<void> {
  gpu = await WebSR.initWebGPU();

  postMessage({
    cmd: 'isSupported',
    data: gpu !== false
  } satisfies WorkerResponseMessage);
}

/**
 * Initialize the worker with canvases and create WebSR instance
 */
async function init(config: InitData): Promise<void> {
  if (!gpu) {
    gpu = await WebSR.initWebGPU();
  }
  if (!gpu) throw new Error('WebGPU is not available');

  const modelWeights = await loadWeights(config.weights, config.weightsUrl);
  websr = new WebSR({
    network_name: config.name as any,
    weights: modelWeights,
    resolution: config.resolution,
    gpu: gpu,
    canvas: config.upscaled as any // OffscreenCanvas is valid but types may be strict
  });
  networkName = config.name;

  resolution = config.resolution;
  upscaled_canvas = config.upscaled;
  original_canvas = config.original;

  ctx = original_canvas.getContext('bitmaprenderer');

  const bitmap2 = await createImageBitmap(config.bitmap, {
    resizeHeight: config.resolution.height * 2,
    resizeWidth: config.resolution.width * 2,
  });

  await websr.render(config.bitmap as any);

  if (ctx) {
    ctx.transferFromImageBitmap(bitmap2);
  }
}

/**
 * Switch to a different AI upscaling network
 */
async function switchNetwork(data: NetworkData): Promise<void> {
  const modelWeights = await loadWeights(data.weights, data.weightsUrl);
  websr.switchNetwork(data.name as any, modelWeights);
  networkName = data.name;

  await websr.render(data.bitmap as any);
}






// Processing functions moved to processors/

/**
 * Worker message handler with type-safe message routing
 */
self.onmessage = async function (event: MessageEvent<WorkerRequestMessage>) {
  if (!event.data.cmd) return;

  switch (event.data.cmd) {
    case 'init':
      try {
        await init(event.data.data);
        postMessage({ cmd: 'ready' } satisfies WorkerResponseMessage);
      } catch (error) {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      }
      break;

    case 'isSupported':
      await isSupported();
      break;

    case 'pause':
      if (!pauseLock) {
        pauseLock = new Promise(resolve => { resolvePause = resolve; });
        postMessage({ cmd: 'paused' } satisfies WorkerResponseMessage);
      }
      break;

    case 'resume':
      if (pauseLock && resolvePause) {
        resolvePause();
        pauseLock = null;
        resolvePause = null;
        postMessage({ cmd: 'resumed' } satisfies WorkerResponseMessage);
      }
      break;
    
    case 'process':
      postMessage({ cmd: 'process' } satisfies WorkerResponseMessage);
      try {
        await networkSwitch;
        await pipelineProcessor({
          inputHandle: event.data.inputHandle,
          outputHandle: event.data.outputHandle,
          websr,
          original_canvas,
          gpu,
          resolution,
          outputResolution: event.data.outputResolution,
          wasmFilePath: event.data.wasmFilePath,
          networkName,
          getPauseLock: () => pauseLock
        });
      } catch (error) {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      }
      break;

    case 'network':
      try {
        const data = event.data.data;
        networkSwitch = networkSwitch.catch(() => undefined).then(() => switchNetwork(data));
        await networkSwitch;
      } catch (error) {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      }
      break;
  }
};


