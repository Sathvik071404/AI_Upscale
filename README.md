# Upscale Studio

A local-first video upscaler that runs AI inference in your browser with WebGPU. Video frames are processed on your device; the app does not upload them to a processing server.

## What it does

- Previews an MP4 and compares the source with the 2× model output.
- Runs the Anime4K CNN WebSR model in a dedicated worker using your graphics device.
- Defaults to the largest Detail model for anime and line art. Sharpen uses the real-world model; Lite and Balanced are available for faster processing. Output sizing, progress, pause/resume, and MP4 download are included.
- Uses browser file APIs to save large outputs without holding the entire result in memory.

This first version is based on the supplied `free-ai-video-upscaler-main` WebSR/WebCodecs implementation. The Anime4K model JSON files are in `src/weights`. The supplied Real-ESRGAN project is a separate PyTorch reference and is not currently wired into this browser app; its model weights are not included. Anime4K GLSL shaders are designed for real-time player filters, so this app uses the WebSR CNN weights rather than loading GLSL directly.

## Run locally

Requirements: Node.js 20 or newer and a current desktop Chrome or Edge with WebGPU, WebCodecs, and the File System Access API available.

```bash
npm ci
npm run serve
```

Open the local URL printed by webpack-dev-server (usually `http://localhost:8080`). Keep the tab open during processing. The browser may ask you to choose where to save large outputs.

## Build

```bash
npm run build
```

## Limits

The current implementation accepts MP4 input, runs a 2× AI model, then fits the output to the selected resolution (720p–4K). When the requested output differs from 2×, the final step is browser canvas resampling, not an additional AI pass. Processing speed and practical video size depend on your GPU, browser, and available memory. This is a browser GPU workflow; it does not call the Real-ESRGAN Python model.

## License

MIT. See [LICENSE](LICENSE). The upstream WebSR browser implementation and model assets retain their respective upstream notices.

