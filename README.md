# Upscale Studio

Upscale Studio is a local-first image and video upscaler for desktop browsers. It runs AI models with WebGPU on your device. Media is not uploaded to a processing server.

## Features

- **Images:** upscale browser-decodable images to 2× or 4× PNG using bundled Real-ESRGAN x4plus models for general images or anime and illustrations.
- **Videos:** process MP4 videos frame by frame and export H.264 MP4 locally.
- **Video models:** Sharpen uses Anime4K CNN real-life weights. Detail Lite and Balanced use WebSR GAN-S and GAN-M. Detail Max uses Real-ESRGAN x4v3; selecting 4K selects Max automatically.
- **Preview:** compare original and upscaled content with a draggable split, inspect a movable crop, and choose from five sample video frames.
- **Landing page:** drag the before/after slider to compare a NASA Apollo 17 Earth photo with its 4× RealESRGAN x4plus result.
- **Settings:** select output size, model quality, and supported export options. Pause and resume video processing.
- **Themes:** switch between a deep navy theme and a soft blue light theme, with aqua and coral accents. Both themes share the centered, crisp-edged, draggable before/after landing preview and upload action.
- **Privacy:** model weights are bundled locally. Inference and outputs stay on your device; there is no cloud processing path.

## Requirements

- Node.js 20 or newer to build and serve the project.
- A current desktop version of Chrome or Edge with WebGPU and the File System Access API.
- WebCodecs for video export.
- A WebGPU adapter with `shader-f16` support for the FP16 image models.

## Run locally

```bash
npm ci
npm run serve
```

Open the local URL printed by webpack-dev-server, usually `http://localhost:8080`. Keep the tab open while processing. Choose a save location if the browser asks where to write a large video.

## Build and type-check

```bash
npm run type-check
npm run build
```

## Publish on GitHub Pages

Live site: [Upscale Studio](https://sathvik071404.github.io/AI_Upscale/)

The **Deploy static content to Pages** workflow builds and publishes `dist` on pushes to `main` and can also be run manually. To enable it:

1. In **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Push changes to `main`, or run **Deploy static content to Pages** from **Actions**.

The site is static and has no processing backend or secrets. Use the HTTPS GitHub Pages URL so browser GPU and file APIs can run. Before making the site public, review [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): the website serves its bundled models to visitors, and the terms for some WebSR/Anime4K weight files still need confirmation from their maintainers.

Cloudflare Pages is not a direct fit for the current build: its [single-asset limit is 25 MiB](https://developers.cloudflare.com/pages/platform/limits/), while the bundled general image model is about 32 MiB and the ONNX runtime WebAssembly file is about 27 MiB. Serving those files there would require moving them to a larger-file host such as R2 and configuring the app to load them from that host.

## Input and output limits

- Video input is MP4 that the browser can decode; video output is H.264 in an MP4 container.
- Image input must be a browser-decodable image. Images are saved as PNG, and the longest output edge is limited to 8192 pixels.
- The image models infer at 4×; choosing 2× downsizes that result.
- Video models run one selected inference pass per decoded frame. The source timestamps and durations are preserved. Output dimensions above the model's 2× result are resized in the browser; they are not extra AI passes.
- Processing time, maximum practical file size, and image memory use depend on the browser and GPU. Large images and 4K video can require substantial memory and time.
- H.265, VP9, AV1, and non-MP4 export choices are shown but are not enabled in this build.

## Model credits and licenses

Upscale Studio uses models and model assets from Anime4K, WebSR, and Real-ESRGAN. The image-ready ONNX conversions are published by SkillSafe AI and derive from the official Real-ESRGAN checkpoints. Provider links, weight provenance, checksums, and third-party license notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Image-model provenance and checksums are also recorded in [`src/weights/realesrgan-image/README.md`](src/weights/realesrgan-image/README.md).

The landing-page comparison uses NASA's [Apollo 17 Earth photograph](https://images.nasa.gov/details/as17-148-22727) and links back to its source. NASA's [media guidance](https://www.nasa.gov/nasa-brand-center/images-and-media/) says NASA imagery is generally not subject to U.S. copyright and asks users to credit NASA; third-party material identified on NASA pages may have separate rights. The 4× display result was rendered locally with the bundled general RealESRGAN x4plus model.

The MIT license in [LICENSE](LICENSE) covers original Upscale Studio code. Third-party software and model assets keep their own notices and terms; do not treat the root MIT license as relicensing them. The site serves model weights to each visitor, so confirm the WebSR GAN-S/GAN-M and Anime4K real-life retrain terms with their maintainers before public deployment.
