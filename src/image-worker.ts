import * as ort from 'onnxruntime-web/webgpu';
import type { ImageModel, Resolution, WorkerResponseMessage } from './types/worker-messages';

type PreviewData = { bitmap: ImageBitmap; outputResolution: Resolution; previewResolution: Resolution; requestId?: number };
type ModelData = PreviewData & { model: ImageModel };
type LoadData = Omit<ModelData, 'requestId'>;
type InitData = LoadData & { upscaled: OffscreenCanvas; original: OffscreenCanvas };
type ImageWorkerMessage =
  | { cmd: 'init'; data: InitData }
  | { cmd: 'load'; data: LoadData }
  | { cmd: 'model'; data: ModelData }
  | { cmd: 'preview'; data: PreviewData }
  | { cmd: 'processImage'; bitmap: ImageBitmap; outputResolution: Resolution };

const modelPaths: Record<ImageModel, string> = {
  general: './weights/realesrgan-image/RealESRGAN_x4plus_fp16.onnx',
  anime: './weights/realesrgan-image/RealESRGAN_x4plus_anime_6B_fp16.onnx',
};

let session: ort.InferenceSession | null = null;
let activeModel: ImageModel | null = null;
let outputCanvas: OffscreenCanvas;
let originalCanvas: OffscreenCanvas;
let operations: Promise<void> = Promise.resolve();

async function loadModel(model: ImageModel): Promise<void> {
  if (session && activeModel === model) return;
  const webgpu = (navigator as any).gpu;
  if (!webgpu) throw new Error('WebGPU is not available for image upscaling.');
  const adapter = await webgpu.requestAdapter();
  if (!adapter?.features.has('shader-f16')) throw new Error('These FP16 image models need a GPU with WebGPU shader-f16 support. Update Chrome or Edge and its graphics driver.');
  const response = await fetch(new URL(modelPaths[model], self.location.href));
  if (!response.ok) throw new Error(`Could not load the ${model === 'anime' ? 'Anime' : 'General'} Real-ESRGAN model (${response.status}).`);
  const next = await ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()), { executionProviders: ['webgpu'] });
  const previous = session;
  session = next;
  activeModel = model;
  await previous?.release();
}

async function upscaleImage(bitmap: ImageBitmap, size: Resolution, canvas: OffscreenCanvas, onProgress?: (percent: number) => void): Promise<void> {
  if (!session) throw new Error('The Real-ESRGAN image model is not ready.');
  const sourceCanvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) throw new Error('Could not read the input image.');
  sourceContext.drawImage(bitmap, 0, 0);

  canvas.width = size.width;
  canvas.height = size.height;
  const outputContext = canvas.getContext('2d');
  if (!outputContext) throw new Error('Could not create the upscaled image canvas.');
  outputContext.imageSmoothingEnabled = true;
  outputContext.imageSmoothingQuality = 'high';

  const originalContext = originalCanvas.getContext('2d');
  if (!originalContext) throw new Error('Could not create the original image canvas.');
  originalCanvas.width = bitmap.width * 2;
  originalCanvas.height = bitmap.height * 2;
  originalContext.drawImage(bitmap, 0, 0, originalCanvas.width, originalCanvas.height);

  const tileCanvas = new OffscreenCanvas(1, 1);
  const tileContext = tileCanvas.getContext('2d');
  const alphaCanvas = new OffscreenCanvas(1, 1);
  const alphaContext = alphaCanvas.getContext('2d', { willReadFrequently: true });
  if (!tileContext || !alphaContext) throw new Error('Could not create the model output canvas.');

  // shortcut: fixed 256px tiles with a 16px halo; tune after testing memory and seams on target GPUs.
  const tileSize = 256;
  const padding = 16;
  const columns = Math.ceil(bitmap.width / tileSize);
  const rows = Math.ceil(bitmap.height / tileSize);
  const totalTiles = columns * rows;
  const scaleX = size.width / bitmap.width;
  const scaleY = size.height / bitmap.height;
  let completedTiles = 0;

  for (let y = 0; y < bitmap.height; y += tileSize) {
    for (let x = 0; x < bitmap.width; x += tileSize) {
      const coreWidth = Math.min(tileSize, bitmap.width - x);
      const coreHeight = Math.min(tileSize, bitmap.height - y);
      const left = Math.max(0, x - padding);
      const top = Math.max(0, y - padding);
      const right = Math.min(bitmap.width, x + coreWidth + padding);
      const bottom = Math.min(bitmap.height, y + coreHeight + padding);
      const inputWidth = right - left;
      const inputHeight = bottom - top;
      const rgba = sourceContext.getImageData(left, top, inputWidth, inputHeight).data;
      const planeSize = inputWidth * inputHeight;
      const rgb = new Float32Array(planeSize * 3);
      for (let pixel = 0; pixel < planeSize; pixel++) {
        rgb[pixel] = rgba[pixel * 4] / 255;
        rgb[planeSize + pixel] = rgba[pixel * 4 + 1] / 255;
        rgb[planeSize * 2 + pixel] = rgba[pixel * 4 + 2] / 255;
      }

      const input = new ort.Tensor('float32', rgb, [1, 3, inputHeight, inputWidth]);
      let output: ort.Tensor | null = null;
      try {
        const result = await session.run({ [session.inputNames[0]]: input });
        output = result[session.outputNames[0]] as ort.Tensor;
        const outputWidth = output.dims[3];
        const outputHeight = output.dims[2];
        if (outputWidth !== inputWidth * 4 || outputHeight !== inputHeight * 4) throw new Error('The selected Real-ESRGAN model returned an unexpected output size.');
        const outputPixels = output.data as Float32Array;
        tileCanvas.width = outputWidth;
        tileCanvas.height = outputHeight;
        alphaCanvas.width = outputWidth;
        alphaCanvas.height = outputHeight;
        alphaContext.clearRect(0, 0, outputWidth, outputHeight);
        alphaContext.imageSmoothingEnabled = true;
        alphaContext.imageSmoothingQuality = 'high';
        alphaContext.drawImage(sourceCanvas, left, top, inputWidth, inputHeight, 0, 0, outputWidth, outputHeight);
        const alphaPixels = alphaContext.getImageData(0, 0, outputWidth, outputHeight).data;
        const rgbaOutput = tileContext.createImageData(outputWidth, outputHeight);
        const outputPlaneSize = outputWidth * outputHeight;
        for (let pixel = 0; pixel < outputPlaneSize; pixel++) {
          const channel = pixel * 4;
          rgbaOutput.data[channel] = Math.max(0, Math.min(255, Math.round(outputPixels[pixel] * 255)));
          rgbaOutput.data[channel + 1] = Math.max(0, Math.min(255, Math.round(outputPixels[outputPlaneSize + pixel] * 255)));
          rgbaOutput.data[channel + 2] = Math.max(0, Math.min(255, Math.round(outputPixels[outputPlaneSize * 2 + pixel] * 255)));
          rgbaOutput.data[channel + 3] = alphaPixels[channel + 3];
        }
        tileContext.putImageData(rgbaOutput, 0, 0);
        const sourceLeft = (x - left) * 4;
        const sourceTop = (y - top) * 4;
        const destinationX = Math.round(x * scaleX);
        const destinationY = Math.round(y * scaleY);
        outputContext.drawImage(
          tileCanvas,
          sourceLeft, sourceTop, coreWidth * 4, coreHeight * 4,
          destinationX, destinationY,
          Math.round((x + coreWidth) * scaleX) - destinationX,
          Math.round((y + coreHeight) * scaleY) - destinationY,
        );
      } finally {
        input.dispose();
        output?.dispose();
      }
      onProgress?.(Math.round(++completedTiles / totalTiles * 100));
    }
  }
}

async function renderPreview(data: PreviewData): Promise<number> {
  try {
    const started = performance.now();
    await upscaleImage(data.bitmap, data.previewResolution, outputCanvas);
    return performance.now() - started;
  } finally {
    data.bitmap.close();
  }
}

async function replaceModelAndRender(data: LoadData | ModelData): Promise<number> {
  try {
    await loadModel(data.model);
    return await renderPreview(data);
  } catch (error) {
    data.bitmap.close();
    throw error;
  }
}

self.onmessage = (event: MessageEvent<ImageWorkerMessage>) => {
  const message = event.data;
  operations = operations.catch(() => undefined).then(async () => {
    try {
      if (message.cmd === 'init') {
        outputCanvas = message.data.upscaled;
        originalCanvas = message.data.original;
        await loadModel(message.data.model);
        const renderTimeMs = await renderPreview(message.data);
        postMessage({ cmd: 'ready', data: { renderTimeMs, outputResolution: message.data.outputResolution } } satisfies WorkerResponseMessage);
      } else if (message.cmd === 'load') {
        const renderTimeMs = await replaceModelAndRender(message.data);
        postMessage({ cmd: 'ready', data: { renderTimeMs, outputResolution: message.data.outputResolution } } satisfies WorkerResponseMessage);
      } else if (message.cmd === 'model') {
        const renderTimeMs = await replaceModelAndRender(message.data);
        postMessage({ cmd: 'previewed', data: { renderTimeMs, outputResolution: message.data.outputResolution, requestId: message.data.requestId ?? 0 } } satisfies WorkerResponseMessage);
      } else if (message.cmd === 'preview') {
        const renderTimeMs = await renderPreview(message.data);
        postMessage({ cmd: 'previewed', data: { renderTimeMs, outputResolution: message.data.outputResolution, requestId: message.data.requestId ?? 0 } } satisfies WorkerResponseMessage);
      } else {
        await upscaleImage(message.bitmap, message.outputResolution, outputCanvas, percent => {
          postMessage({ cmd: 'progress', data: percent } satisfies WorkerResponseMessage);
        });
        postMessage({ cmd: 'imageFinished', data: await outputCanvas.convertToBlob({ type: 'image/png' }) } satisfies WorkerResponseMessage);
        message.bitmap.close();
      }
    } catch (error) {
      if (message.cmd === 'preview' || message.cmd === 'model') {
        postMessage({ cmd: 'previewError', data: { message: error instanceof Error ? error.message : String(error), requestId: message.data.requestId ?? 0 } } satisfies WorkerResponseMessage);
      } else {
        postMessage({ cmd: 'error', data: error instanceof Error ? error.message : String(error) } satisfies WorkerResponseMessage);
      }
      if (message.cmd === 'processImage') message.bitmap.close();
      else if (message.cmd === 'init' || message.cmd === 'load') message.data.bitmap.close();
    }
  });
};
