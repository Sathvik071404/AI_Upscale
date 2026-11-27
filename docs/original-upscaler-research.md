# Original upscaler model and pipeline research

Checked 2026-11-27 against the current site documentation, its public `main` branch, and the official WebSR repository. This note describes public evidence; the deployed site may not match the repository branch exactly.

## Findings

- The site's October 2026 update describes **Sharpen** as a small convolutional model and **Detail** as a GAN-trained family for restoring hair, skin, fabric, and foliage. Detail uses a 2x objective, has dynamic content routing, and is described as roughly 15x faster than full Real-ESRGAN. The author says diffusion models are only in the paid product. [Site update](https://free.upscaler.video/blog/new-models-batch-upscaling-october-2026/)
- The FAQ says Detail models are distilled from Real-ESRGAN; it also says Detail Large is full Real-ESRGAN. This is not fully consistent with the October post's summary of the faster Detail family, so treat exact model-size mapping as unconfirmed. [FAQ: model choice](https://free.upscaler.video/faq/)
- The site says it detects effective input resolution and may process a previously enlarged video at a lower real resolution, while retaining the requested output size. The October post specifically says this downscaling change had been applied to the paid preview and output; the FAQ describes it as behavior of the upscaler generally. [Site update](https://free.upscaler.video/blog/new-models-batch-upscaling-october-2026/) · [FAQ: effective resolution](https://free.upscaler.video/faq/)
- The site's public GitHub `main` branch appears behind those current model descriptions: its package pins `@websr/websr` 0.0.14, and `src/worker.ts` initializes `anime4k/cnn-2x-m` with Real-Life weights. Its `src/index.ts` exposes only small/medium/large CNN size and content weights, and its export pipeline calls `websr.render(frame)` once per decoded frame while preserving `timestamp` and `duration`. This source is evidence for that branch, not proof of the currently deployed site implementation. [package.json](https://github.com/sb2702/free-ai-video-upscaler/blob/main/package.json) · [worker.ts](https://github.com/sb2702/free-ai-video-upscaler/blob/main/src/worker.ts) · [index.ts](https://github.com/sb2702/free-ai-video-upscaler/blob/main/src/index.ts) · [pipeline-processor.ts](https://github.com/sb2702/free-ai-video-upscaler/blob/main/src/processors/pipeline-processor.ts)
- The closest publicly usable Detail-style model in official WebSR is `websr/gan-m` (16.4 MB), an UNet distilled from Real-ESRGAN x4v3 and aimed at real-life/detail content. `websr/gan-s` is its smaller alternative. The full `realesrgan/x4v3` is 4x and heavier. WebSR provides `WebSR.parseBinaryWeights()` for these binaries. These are related open models, **not confirmed to be the exact proprietary/current Detail weights** described by the site. [WebSR model table and API](https://github.com/sb2702/websr/blob/main/README.md) · [Official weights and checksums](https://github.com/sb2702/websr/blob/main/WEIGHTS.md)
- GAN UNets support optional per-video GPU calibration from representative frames; input can also be antialiased-downscaled with `inputScale`, while `outputResolution` retains the desired output dimensions. This is the public WebSR feature set that most closely matches the site's published effective-resolution and Detail approach. [WebSR README: calibration and inputScale](https://github.com/sb2702/websr/blob/main/README.md)

## Local project verification

The project already has `@websr/websr` 0.1.1 and local `gan-m.bin` / `x4v3.bin` files. SHA-256 checks matched the official WebSR `WEIGHTS.md` entries exactly:

| Local file | SHA-256 | Official match |
|---|---|---|
| `src/weights/websr/gan-m.bin` | `5cf3548391bac234df20a5fe130d27295c48c982c5b910a12eba2a0d42ffb865` | `websr/gan-m` |
| `src/weights/realesrgan/x4v3.bin` | `adf05e65b2988f92d16fe988a05b450fab098261dae62e9f50fb3da6e35969cf` | `realesrgan/x4v3` |

## Local implementation

- The local Sharpen selector now uses the existing Real-Life Anime4K CNNs by size. Detail Lite uses `websr/gan-s`, Balanced uses `websr/gan-m`, and Max uses the full `realesrgan/x4v3` model. The two GAN choices calibrate once from up to the first three decoded frames; every output frame still gets one model render, and its original timestamp and duration are retained. The choice of `x4v3` for local Max is a quality-oriented local option, not a verified copy of the current site's size mapping.
- The model files are bundled into `dist/weights/` and loaded locally by the worker. The GAN-S file was fetched from the official WebSR v0.1.0 weights URL and verified against its published SHA-256.
- Automatic effective-resolution detection was not added. The site describes SSIM-based downscaling for its paid counterpart, but does not publish enough implementation detail to reproduce that detector safely, and it is not established as part of the free local pipeline. Exact parity with the deployed Detail model remains unverified because the site's public application branch is older than its current model announcement.
