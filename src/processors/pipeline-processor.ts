import {
  Output,
  Mp4OutputFormat,
  StreamTarget,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  EncodedPacket,
} from 'mediabunny';
import WebSR from '@websr/websr';
import InMemoryStorage from './in-memory-storage';

type GPU = Exclude<Awaited<ReturnType<typeof WebSR.initWebGPU>>, false>;

interface ProcessorArgs {
  inputHandle: FileSystemFileHandle;
  outputHandle?: FileSystemFileHandle;
  websr: WebSR;
  original_canvas: OffscreenCanvas;
  gpu: GPU;
  networkName: string;
  resolution: { width: number; height: number };
  outputResolution: { width: number; height: number };
  wasmFilePath: string;
  getPauseLock?: () => Promise<void> | null;
}


/**
 * Track demuxed chunks with indices for keyframe detection
 */
class DemuxerTrackingStream extends TransformStream<EncodedVideoChunk, { chunk: EncodedVideoChunk; index: number }> {
  constructor() {
    let chunkIndex = 0;
    super(
      {

        async transform(chunk, controller) {
          // Apply backpressure if downstream is full
          while (controller.desiredSize !== null && controller.desiredSize < 0) {
            await new Promise((r) => setTimeout(r, 10));
          }

          controller.enqueue({ chunk, index: chunkIndex++ });
        },
      },
      { highWaterMark: 1 }
    );
  }
}

/**
 * Decode video chunks into frames with backpressure management
 */
class VideoDecoderStream extends TransformStream<
  { chunk: EncodedVideoChunk; index: number },
  { frame: VideoFrame; index: number }
> {
  constructor(config: VideoDecoderConfig, getPauseLock?: () => Promise<void> | null) {
    let pendingIndices: number[] = [];
    let decoder: VideoDecoder;


    super(
      {
        start(controller) {
          decoder = new VideoDecoder({
            output: (frame) => {
              const index = pendingIndices.shift()!;
              controller.enqueue({ frame, index });
            },
            error: (e) => {
              console.error('Decoder error:', e);
              controller.error(e);
            },
          });

          decoder.configure(config);
        },

        async transform(item, controller) {
          if (getPauseLock) {
            const lock = getPauseLock();
            if (lock) {
              await lock;
            }
          }
          // Check decoder queue backpressure
          while (decoder.decodeQueueSize >= 1) {
            await new Promise((r) => setTimeout(r, 10));
          }

          // Check downstream backpressure
          while (controller.desiredSize !== null && controller.desiredSize < 0) {
            await new Promise((r) => setTimeout(r, 10));
          }

          pendingIndices.push(item.index);
          decoder.decode(item.chunk);
        },

        async flush(controller) {
          await decoder.flush();
          try {
            decoder.close();
          } catch (e) {
            console.error('Error closing decoder:', e);
          }
        },
      },
      { highWaterMark: 1 }
    );
  }
}

async function renderAndSnapshot(
  model: WebSR,
  source: VideoFrame | ImageBitmap,
  gpu: GPU
): Promise<ImageBitmap> {
  await model.render(source);
  const snapshot = await createImageBitmap(model.canvas);
  await gpu.queue.onSubmittedWorkDone();
  return snapshot;
}

/** Run one selected model pass for each decoded frame; GAN models calibrate once from the opening frames. */
class VideoUpscaleStream extends TransformStream<
  { frame: VideoFrame; index: number },
  { frame: VideoFrame; index: number }
> {
  constructor(
    private websr: WebSR,
    private original_canvas: OffscreenCanvas,
    gpu: GPU,
    networkName: string,
    outputResolution: { width: number; height: number },
    getPauseLock?: () => Promise<void> | null
  ) {
    const gpuDevice = gpu;
    const selectedModel = websr;
    const needsCalibration = networkName.startsWith('websr/gan-');
    const calibrationFrames: Array<{ frame: VideoFrame; index: number }> = [];
    const outputCanvas = new OffscreenCanvas(outputResolution.width, outputResolution.height);
    const outputContext = outputCanvas.getContext('2d', { alpha: false });
    let calibrated = !needsCalibration;

    const processFrame = async (
      item: { frame: VideoFrame; index: number },
      controller: TransformStreamDefaultController<{ frame: VideoFrame; index: number }>
    ): Promise<void> => {
      const { frame, index } = item;
      let current: ImageBitmap | undefined;
      let upscaledFrame: VideoFrame | undefined;
      try {
        const beforeBitmap = await createImageBitmap(frame, {
          resizeHeight: frame.codedHeight * 2,
          resizeWidth: frame.codedWidth * 2,
        });
        const ctx = original_canvas.getContext('bitmaprenderer');
        if (ctx) ctx.transferFromImageBitmap(beforeBitmap);

        selectedModel.setOutputResolution(outputResolution);
        current = await renderAndSnapshot(selectedModel, frame, gpuDevice);
        frame.close();

        if (!outputContext) throw new Error('Could not create the output scaling canvas');
        outputContext.drawImage(current, 0, 0, outputCanvas.width, outputCanvas.height);
        upscaledFrame = new VideoFrame(outputCanvas, {
          timestamp: frame.timestamp,
          duration: frame.duration,
          alpha: 'discard',
        });
        current.close();
        current = undefined;

        await gpuDevice.queue.onSubmittedWorkDone();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        controller.enqueue({ frame: upscaledFrame, index });
        upscaledFrame = undefined;
      } catch (error) {
        frame.close();
        upscaledFrame?.close();
        throw error;
      } finally {
        current?.close();
      }
    };

    const calibrateAndProcess = async (
      controller: TransformStreamDefaultController<{ frame: VideoFrame; index: number }>
    ): Promise<void> => {
      try {
        if (!calibrated) {
          await selectedModel.calibrate(calibrationFrames.map(({ frame }) => frame));
          calibrated = true;
        }
        while (calibrationFrames.length) {
          await processFrame(calibrationFrames.shift()!, controller);
        }
      } catch (error) {
        calibrationFrames.forEach(({ frame }) => frame.close());
        calibrationFrames.length = 0;
        throw error;
      }
    };

    super(
      {
        async transform(item, controller) {
          if (getPauseLock) {
            const lock = getPauseLock();
            if (lock) await lock;
          }
          if (!calibrated) {
            calibrationFrames.push(item);
            if (calibrationFrames.length < 3) return;
            await calibrateAndProcess(controller);
            return;
          }
          await processFrame(item, controller);
        },

        async flush(controller) {
          if (calibrationFrames.length) await calibrateAndProcess(controller);
        },
      },
      { highWaterMark: 1 }
    );
  }
}
/**
 * Encode upscaled frames with backpressure management
 */
class VideoEncoderStream extends TransformStream<
  { frame: VideoFrame; index: number },
  { chunk: EncodedVideoChunk; meta: EncodedVideoChunkMetadata }
> {
  constructor(config: VideoEncoderConfig) {
    let encoder: VideoEncoder;
    super(
      {
        start(controller) {
          encoder = new VideoEncoder({
            output: (chunk, meta) => {
              controller.enqueue({ chunk, meta });
            },
            error: (e) => {
              console.error('Encoder error:', e);
              controller.error(e);
            },
          });

          encoder.configure(config);
        },

        async transform(item, controller) {
          // Check encoder queue backpressure
          while (encoder.encodeQueueSize >= 1) {
            await new Promise((r) => setTimeout(r, 10));
          }

          // Check downstream backpressure
          while (controller.desiredSize !== null && controller.desiredSize < 0) {
            await new Promise((r) => setTimeout(r, 10));
          }

          // Encode with keyframe every 60 frames
          encoder.encode(item.frame, { keyFrame: item.index % 60 === 0 });
          item.frame.close();
        },

        async flush(controller) {
          await encoder.flush();
          try {
            encoder.close();
          } catch (e) {
            console.error('Error closing encoder:', e);
          }
        },
      },
      { highWaterMark: 1 }
    );
  }
}

/**
 * Create WritableStream for video chunks with progress reporting
 */
function createVideoMuxerWriter(
  videoSource: EncodedVideoPacketSource,
  duration: number
) {
  const startTime = performance.now();
  let frameCount = 0;

  return new WritableStream<{ chunk: EncodedVideoChunk; meta: EncodedVideoChunkMetadata }>({
    async write(value) {
      try {
        await videoSource.add(EncodedPacket.fromEncodedChunk(value.chunk), value.meta);
      } catch (e) {
        console.error('Video muxer writer error:', e);
        throw e;
      }
      frameCount++;

      // Report the first completed frame and then every five frames.
      if (frameCount === 1 || frameCount % 5 === 0) {
        const elapsed = performance.now() - startTime;
        const progress = duration > 0
          ? Math.round(Math.min(99.9, Math.max(0, (value.chunk.timestamp / 1000000) / duration * 100)) * 10) / 10
          : 0;

        postMessage({ cmd: 'progress', data: progress });

        if (elapsed > 1000 && progress > 0) {
          const eta = Math.round((elapsed / 1000) * (100 - progress) / progress);
          postMessage({ cmd: 'eta', data: prettyTime(eta) });
        } else {
          postMessage({ cmd: 'eta', data: 'calculating...' });
        }
      }
    },

    close() {
      console.log('All video frames written to muxer');
    },

    abort(reason) {
      console.error('Video muxer writer aborted:', reason);
    }
  });
}

/**
 * Create WritableStream for audio chunks (passthrough)
 */
function createAudioMuxerWriter(
  audioSource: EncodedAudioPacketSource,
  audioConfig: AudioDecoderConfig
) {
  let configWritten = false;

  return new WritableStream<EncodedAudioChunk>({
    async write(chunk) {
      if (chunk.timestamp >= 0) {
        const config = configWritten ? undefined : { decoderConfig: audioConfig };
        configWritten = true;
        await audioSource.add(EncodedPacket.fromEncodedChunk(chunk), config);
      }
    },

    close() {
      console.log('All audio chunks written to muxer');
    },

    abort(reason) {
      console.error('Audio muxer writer aborted:', reason);
    }
  });
}

/**
 * Format seconds into HH:MM:SS
 */
function prettyTime(secs: number): string {
  const sec_num = parseInt(secs.toString(), 10);
  const hours = Math.floor(sec_num / 3600);
  const minutes = Math.floor(sec_num / 60) % 60;
  const seconds = sec_num % 60;

  return [hours, minutes, seconds]
    .map(v => v < 10 ? "0" + v : v)
    .filter((v, i) => v !== "00" || i > 0)
    .join(":");
}

/**
 * Main pipeline processor using Streams API
 */
export default async function pipelineProcessor(args: ProcessorArgs): Promise<void> {
  const { inputHandle, outputHandle, websr, original_canvas, gpu, networkName, resolution, outputResolution, wasmFilePath, getPauseLock } = args;

  console.log('Starting pipeline processor with Streams API');

  // Get file from handle
  const file = await inputHandle.getFile();

  // Initialize demuxer
  const workerScope = self as typeof self & { window?: typeof self };
  // web-demuxer otherwise uses a data worker that cannot fetch this app's same-origin WASM.
  workerScope.window ??= workerScope;
  const { WebDemuxer } = await import('web-demuxer');
  const demuxer = new WebDemuxer({ wasmFilePath });

  try {
    await demuxer.load(file);
  } catch (error) {
    console.error('WebDemuxer could not load its WASM runtime:', wasmFilePath, error);
    throw new Error(`Could not load the local video decoder from ${wasmFilePath}: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Get media info
  const mediaInfo = await demuxer.getMediaInfo();
  const videoTrack = mediaInfo.streams.find((s: any) => s.codec_type_string === 'video');
  const audioTrack = mediaInfo.streams.find((s: any) => s.codec_type_string === 'audio');

  if (!videoTrack) {
    return postMessage({ cmd: 'error', data: 'No video track found' });
  }

  const videoDecoderConfig = await demuxer.getDecoderConfig('video');
  const audioConfig = audioTrack ? await demuxer.getDecoderConfig('audio') : null;

  const duration = videoTrack.duration;
  const width = resolution.width;
  const height = resolution.height;

  // Set up MediaBunny output
  let target: StreamTarget;
  let writer: FileSystemWritableFileStream | undefined;
  let storage: InMemoryStorage | undefined;

  if (outputHandle) {
    writer = await outputHandle.createWritable();
    target = new StreamTarget(writer);
  } else {
    storage = new InMemoryStorage();
    const writableStream = new WritableStream({
      write(chunk) {
        storage!.write(chunk.data, chunk.position);
      }
    });
    target = new StreamTarget(writableStream);
  }

  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  });

  // Parse framerate from demuxer (e.g. "30/1" or "24000/1001"), fall back to 30
  const [fpsNum, fpsDen] = (videoTrack.r_frame_rate || '30/1').split('/').map(Number);
  const framerate = (fpsNum && fpsDen) ? fpsNum / fpsDen : 30;

  // Configure encoder
  const bitrate = 2.5e6 * (outputResolution.width * outputResolution.height) / (1280 * 720);

  const videoEncoderConfig: VideoEncoderConfig = {
    codec: 'avc1.4d0034',
    width: outputResolution.width,
    height: outputResolution.height,
    bitrate: Math.round(bitrate),
    framerate: framerate,
  };

  const videoSource = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(videoSource);

  let audioSource: EncodedAudioPacketSource | undefined;
  if (audioConfig) {
    audioSource = new EncodedAudioPacketSource('aac');
    output.addAudioTrack(audioSource);
  }

  // Build the pipeline!
  const chunkStream = demuxer.read('video', 0) as ReadableStream<EncodedVideoChunk>;

  const videoWriter = createVideoMuxerWriter(videoSource, duration);

  const pipeline = chunkStream
    .pipeThrough(new DemuxerTrackingStream())
    .pipeThrough(new VideoDecoderStream(videoDecoderConfig, getPauseLock))
    .pipeThrough(new VideoUpscaleStream(websr, original_canvas, gpu, networkName, outputResolution, getPauseLock))
    .pipeThrough(new VideoEncoderStream(videoEncoderConfig))
    .pipeTo(videoWriter);

  await output.start();

  // Process video
  await pipeline;

  // Process audio (passthrough)
  if (audioConfig && audioSource) {
    console.log('Processing audio...');
    const audioStream = demuxer.read('audio', 0) as ReadableStream<EncodedAudioChunk>;
    const audioWriter = createAudioMuxerWriter(audioSource, audioConfig);
    await audioStream.pipeTo(audioWriter);
  }

  // Finalize
  await output.finalize();

  if (writer) {
    await writer.close();
    postMessage({ cmd: 'finished', data: null }, []);
  } else {
    const blob = storage!.toBlob('video/mp4');
    postMessage({ cmd: 'finished', data: blob });
  }

  console.log('Pipeline processing complete!');
}



