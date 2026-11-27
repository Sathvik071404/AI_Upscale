import WebSR from '@websr/websr';

import type {
  WorkerRequestMessage,
  WorkerResponseMessage,
  InitData,
  NetworkData,
  PreviewData,
  Resolution
} from './types/worker-messages';

// Processors
import pipelineProcessor from './processors/pipeline-processor';
 import mediabunnyProcessor from './processors/mediabunny-processor'; // Fallback if needed

// Worker state
let gpu: any | false;
let gpuInitialization: Promise<any | false> | null = null;
let websr: WebSR;
let upscaled_canvas: OffscreenCanvas;
let original_canvas: OffscreenCanvas;
let resolution: Resolution;
let ctx: ImageBitmapRenderingContext | null;
let networkName: string;
let pauseLock: Promise<void> | null = null;
let resolvePause: (() => void) | null = null;
let networkSwitch: Promise<void> = Promise.resolve();

function initializeGPU(): Promise<any | false> {
  gpuInitialization ??= WebSR.initWebGPU();
  return gpuInitialization;
}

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
  gpu = await initializeGPU();

  postMessage({
    cmd: 'isSupported',
    data: gpu !== false
  } satisfies WorkerResponseMessage);
}

/**
 * Initialize the worker with canvases and create WebSR instance
 */
async function init(config: InitData): Promise<number> {
  gpu = await initializeGPU();
  if (!gpu) throw new Error('WebGPU is not available');

  const modelWeights = await loadWeights(config.weights, config.weightsUrl);
  websr = new WebSR({
    network_name: config.name as any,
    weights: modelWeights,
    resolution: config.previewCrop,
    outputResolution: config.previewResolution,
    gpu: gpu,
    canvas: config.upscaled as any // OffscreenCanvas is valid but types may be strict
  });
  networkName = config.name;

  resolution = config.resolution;
  upscaled_canvas = config.upscaled;
  original_canvas = config.original;

  ctx = original_canvas.getContext('bitmaprenderer');

  const renderStarted = performance.now();
  try {
    const bitmap2 = await createImageBitmap(config.bitmap, {
      resizeHeight: config.bitmap.height * 2,
      resizeWidth: config.bitmap.width * 2,
    });
    if (ctx) ctx.transferFromImageBitmap(bitmap2);
    else bitmap2.close();
    await websr.render(config.bitmap as any);
  } finally {
    config.bitmap.close();
  }
  return performance.now() - renderStarted;
}

/**
 * Switch to a different AI upscaling network
 */
async function switchNetwork(data: NetworkData): Promise<number> {
  try {
    const modelWeights = await loadWeights(data.weights, data.weightsUrl);
    websr.switchNetwork(data.name as any, modelWeights);
    websr.setOutputResolution(data.previewResolution);
    networkName = data.name;

    const renderStarted = performance.now();
    await drawOriginal(data.bitmap);
    await websr.render(data.bitmap as any);
    return performance.now() - renderStarted;
  } finally {
    data.bitmap.close();
  }
}

async function renderPreview(data: PreviewData): Promise<number> {
  websr.setOutputResolution(data.previewResolution);
  try {
    await drawOriginal(data.bitmap);
    const renderStarted = performance.now();
    await websr.render(data.bitmap);
    return performance.now() - renderStarted;
  } finally {
    data.bitmap.close();
  }
}

async function drawOriginal(bitmap: ImageBitmap): Promise<void> {
  const original = await createImageBitmap(bitmap, {
    resizeWidth: bitmap.width * 2,
    resizeHeight: bitmap.height * 2,
  });
  if (ctx) ctx.transferFromImageBitmap(original);
  else original.close();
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
        const renderTimeMs = await init(event.data.data);
        postMessage({ cmd: 'ready', data: { renderTimeMs, outputResolution: event.data.data.outputResolution } } satisfies WorkerResponseMessage);
      } catch (error) {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      }
      break;

    case 'preview': {
      const data = event.data.data;
      let renderTimeMs = 0;
      networkSwitch = networkSwitch.catch(() => undefined).then(async () => {
        renderTimeMs = await renderPreview(data);
      }).then(() => {
        postMessage({
          cmd: 'previewed',
          data: { renderTimeMs, outputResolution: data.outputResolution, requestId: data.requestId }
        } satisfies WorkerResponseMessage);
      }).catch(error => {
        postMessage({
          cmd: 'previewError',
          data: { message: error instanceof Error ? error.message : String(error), requestId: data.requestId }
        } satisfies WorkerResponseMessage);
      });
      await networkSwitch;
      break;
    }

    case 'processImage': {
      try {
        await networkSwitch;
        websr.setOutputResolution(event.data.outputResolution);
        await websr.render(event.data.bitmap, (done, total) => {
          postMessage({ cmd: 'progress', data: Math.round(done / total * 100) } satisfies WorkerResponseMessage);
        });
        const snapshot = await createImageBitmap(upscaled_canvas);
        try {
          await gpu.queue.onSubmittedWorkDone();
          const resultCanvas = new OffscreenCanvas(snapshot.width, snapshot.height);
          const resultContext = resultCanvas.getContext('2d');
          if (!resultContext) throw new Error('Could not create a readable image output canvas');
          resultContext.drawImage(snapshot, 0, 0);
          const blob = await resultCanvas.convertToBlob({ type: 'image/png' });
          postMessage({ cmd: 'imageFinished', data: blob } satisfies WorkerResponseMessage);
        } finally {
          snapshot.close();
        }
      } catch (error) {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      } finally {
        event.data.bitmap.close();
      }
      break;
    }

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
        let renderTimeMs = 0;
        networkSwitch = networkSwitch.catch(() => undefined).then(async () => {
          renderTimeMs = await switchNetwork(data);
        });
        await networkSwitch;
        postMessage({
          cmd: 'previewed',
          data: { renderTimeMs, outputResolution: data.outputResolution, requestId: data.requestId }
        } satisfies WorkerResponseMessage);
      } catch (error) {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      }
      break;
  }
};


