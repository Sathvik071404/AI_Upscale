# Upscale Studio — Agent Guide

## Project

This is a local-first image and video upscaler for desktop browsers. It runs selected WebSR models with WebGPU in a worker, exports still images as PNG, and exports videos as H.264 MP4. Media and model assets are processed locally in the browser; there is no cloud processing path.

## Main files

- `src/index.html` — upload, editor, settings, progress, and download UI.
- `src/index.css` — app styles. This stylesheet is mostly concatenated; add focused overrides at the end unless a broader cleanup is needed.
- `src/index.ts` — file selection, preview, comparison slider, settings, worker messages, and save flow.
- `src/legal.html` — privacy policy, terms, provider inventory, copyright report links, and open-source license links.
- `src/licenses/` — license texts copied into the static build at `dist/licenses/`.
- `src/worker.ts` — WebGPU/model setup and worker message routing.
- `src/processors/pipeline-processor.ts` — decode, model inference, output scaling, audio/video muxing, pause handling, and streaming output.
- `src/processors/mediabunny-processor.ts` and `src/processors/in-memory-storage.ts` — media processing/storage helpers.
- `src/types/worker-messages.ts` — worker protocol types.
- `src/weights/` — locally bundled Anime4K, WebSR, and Real-ESRGAN model weights.
- `webpack.config.js` — build setup; copies model weights and `web-demuxer.wasm` into `dist/`.
- `docs/original-upscaler-research.md` — public evidence about the reference site's models and limits of what could be confirmed.

## Run and build

Requires Node.js 20+ and a current desktop Chrome or Edge with WebGPU and the File System Access API. WebCodecs is required for video export.

```powershell
npm ci
npm run serve
npm run type-check
npm run build
```

The development server prints its local URL (usually `http://localhost:8080`).

## Current behavior

- Input is a browser-decodable image or MP4 video. Images export as PNG at 2× or 4×; the selected image output's longest edge is limited to 8192 pixels, and 4× is disabled when it would exceed that limit. Videos export as H.264 MP4.
- The native file picker defaults to MP4 videos and has a separate image filter; its all-files option is excluded.
- Unsupported file types and unsupported video formats receive a visible error state. Videos are previewed from a local object URL, without first copying the entire file into an ArrayBuffer.
- Sharpen selects the Anime4K real-life CNN weights. Detail Lite and Balanced use bundled WebSR GAN-S/GAN-M weights; Detail Max uses bundled Real-ESRGAN x4v3 weights.
- Each decoded frame gets one selected model inference pass. GAN calibration uses up to the first three decoded frames. The processor preserves each frame's timestamp and duration while scaling it to the selected output dimensions.
- The desktop editor uses a two-column layout: comparison preview on the left and controls on the right. The comparison stage keeps the source aspect ratio as the viewport changes. Tablet and mobile layouts stack the preview above the controls.
- The comparison preview shows a movable crop selected in a full-frame navigator inset. The longest preview output edge is capped at 640 pixels: the source crop shrinks as output scale rises and grows as it falls, reaching the whole source when that fits. Resolution/model/crop changes re-render only the crop through the worker; export still processes full video frames in `src/processors/pipeline-processor.ts`. During processing and completion, the preview switches to the full upscaled result and hides the crop navigator, split control, and preview hint.
- Video preview offers five evenly spaced thumbnail frames across the clip. Selecting one seeks to that timestamp and re-renders the comparison crop there.
- The landing screen shows an accessible draggable comparison slider for a locally bundled NASA Apollo 17 Earth photo and its 4× RealESRGAN x4plus result, above the centered upload action in both themes, with a small copyright footer; the editor remains responsive and keeps its compare, output, and save controls.
- Dark mode uses a deep navy/blue palette; light mode uses a light blue base with cobalt, aqua, and coral accents and a solid deep-blue upload button. A visible focus style, skip link, and keyboard-operable comparison slider support keyboard navigation. File-picker cancellation is silent, while unsupported file APIs and other picker/load errors are shown in the UI.
- The footer keeps privacy, terms, open-source notices, and GitHub contact links available in the editor. The informational privacy/cookie notice is dismissible for the tab session; no consent tracking is used.
- The storage estimate is a content-size heuristic based on the input file size and output-to-input pixel ratio, calibrated to the supplied 720p-to-4K example. The large-file save-path threshold still uses the existing conservative bitrate estimate. The pre-export time estimate extrapolates crop render time to full-frame area, assumes roughly 30 fps, and applies a broad 8–12× pipeline allowance; it is a rough range until local full-export benchmarks exist. The live ETA replaces it during processing.
- H.265, VP9, AV1, and non-MP4 export choices are visible but disabled in this build. Output resolutions above the model's 2× output are resized in the browser; they are not additional AI passes.

## Invariants to preserve

- Keep input images/video, intermediate frames, model inference, and output local to the user's browser/device.
- In preview state, keep the comparison split synchronized: original on the left, upscaled on the right, controlled by the draggable range input. In export/paused/complete states, show the full upscaled frame without the crop or comparison controls.
- Preserve source frame timestamps and durations. Do not independently renumber frames or flush the encoder for every frame; those changes previously caused visible artifacts or broken video output.
- Respect backpressure and release frame, bitmap, and GPU resources as the pipeline advances. Avoid accumulating every decoded/upscaled frame in memory.
- Keep model weights and demuxer WASM locally packaged; the app must not depend on a remote model/WASM fetch at run time.
- Keep unavailable codecs and cloud processing clearly disabled until implemented.

## Recent work

- Implemented the frame-by-frame browser pipeline with timestamp/duration preservation, bounded decode/inference flow, pause/resume, and MP4 output.
- Added bundled WebSR GAN and Real-ESRGAN detail models and model-size selection. See `docs/original-upscaler-research.md` before changing model claims or trying to match undocumented upstream behavior.
- Fixed local worker loading of the demuxer WASM and packaged model assets.
- Reworked the comparison preview into a draggable original/upscaled split.
- Reflowed the editor into a desktop two-column layout and hid secondary intro/help content while a video is being edited. Added responsive stacking for smaller screens.
- Fixed the landing view's fixed-height clipping and surfaced file-picker failures; changed the UI theme to monochrome.
- Updated the preview to honor the selected output size, added device-based time estimation, and replaced the displayed size estimate without changing the processor.

## Latest UI update and verification (2026-11-27)

- Files changed: `src/index.html`, `src/index.css`, `src/index.ts`, `src/worker.ts`, and `src/types/worker-messages.ts`; updated this guide. `src/processors/pipeline-processor.ts` was not changed.
- The landing page now grows to fit the upload card, picker/load errors are visible, and the app theme is monochrome. The preview follows the selected output dimensions and shows its measured render-time estimate beside the sample-calibrated storage estimate.
- `npm run type-check` and `npm run build` passed. Webpack reported old Browserslist data; it did not prevent the build. `git diff -- src/processors/pipeline-processor.ts` was empty.
- No browser preview at 4K, full video export, or output-quality comparison was run. Check the preview in Chrome and test a full export before treating the new render-size update as GPU-verified.
- Future work: update this section with each task's behavior, files touched, checks run, known limits, and useful next steps. Revisit `docs/original-upscaler-research.md` when investigating exact reference-site model behavior; the deployed production pipeline is not fully confirmed.

## Crop preview and timing update (2026-11-27)

- Files changed: `src/index.html`, `src/index.css`, `src/index.ts`, `src/worker.ts`, and `src/types/worker-messages.ts`; updated this guide. `src/processors/pipeline-processor.ts` remains unchanged.
- Added a full-frame navigator inset with a draggable, keyboard-movable crop box. The default crop covers half the source width and height. The original/upscaled comparison shows that crop; only it is rendered by WebSR. Preview output dimensions scale with the selected output dimensions, while export continues to process full-resolution frames.
- The time estimate displays a range based on preview inference, source duration, an assumed 30 fps, and an 8–12× allowance for decode/encode/pipeline overhead. This is deliberately rough and should be replaced with timing calibrated from this app's full exports when such measurements are available.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack reported stale Browserslist data, which did not block the build. `git diff -- src/processors/pipeline-processor.ts` was empty.
- No browser interaction, 4K GPU preview, or full video export was run. Verify crop dragging, keyboard movement, each output-size setting, and export on a supported Chrome/Edge GPU before relying on device behavior.

## Preview display fix and live reference notes (2026-11-27)

- The overview canvas was accidentally matched by the broad comparison-canvas CSS rule, stretching a corner of the full frame into the inset. The video-canvas selector is now limited to the original/upscaled panes.
- The initial seek now completes before drawing the navigator and scheduling the crop preview, so the overview and comparison start from the same video frame. Preview setup is scheduled on the next animation frame after seeking, and initialization failures reach the error panel instead of leaving the loading panel stuck.
- Export, paused, and complete states now show only the full upscaled canvas; the navigator, crop box, before/after split, labels, and preview hint are hidden. The underlying processor remains unchanged.
- The live reference FAQ says video output can be selected up to 4K and that a lower effective source resolution may be used internally while preserving the requested output dimensions. It lists Sharpen/Detail models, Fast/Balanced/Quality choices, and output codec/container controls. The public GitHub `main` source is older than the deployed settings UI, so use the FAQ and live page for current product behavior: [FAQ](https://free.upscaler.video/faq/), [source repository](https://github.com/sb2702/free-ai-video-upscaler).
- `npm run type-check`, `npm run build`, and `git diff --check` passed after these display fixes. No live UI/GPU export check was run. `src/processors/pipeline-processor.ts` remains unchanged.

## Image upload and adaptive preview update (2026-11-28)

- Files changed: `src/index.html`, `src/index.css`, `src/index.ts`, `src/worker.ts`, and `src/types/worker-messages.ts`; updated this guide. `src/processors/pipeline-processor.ts` remains unchanged.
- The loader validates file type and shows a visible error for unsupported files. Browser-decodable images use a worker `ImageBitmap` path and download as PNG at 2× or 4×. The 4× option is disabled if the output would exceed 8K on either edge; inputs too large for 2× show an error. MP4 video export remains on its existing processor path.
- Video preview now uses an object URL instead of reading and copying the complete video into memory before playback. The selected navigator crop is used for the preview; the full source image or video is still processed for the output.
- Rechecked the live reference: its home page accepts video or image files, its image page offers 2× and 4×, and its FAQ says image output can reach 8K depending on device limits: [home page](https://free.upscaler.video/), [image upscaler](https://free.upscaler.video/image-upscaler/), [FAQ](https://free.upscaler.video/faq/). Its deployed client code sizes the crop from the selected scale and available display budget. This app uses a fixed 640-pixel longest-edge preview cap as a simple approximation, not the reference's exact viewport formula: [client code](https://free.upscaler.video/main.js).
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack reported stale Browserslist data, but compiled successfully. `git diff -- src/processors/pipeline-processor.ts` is empty.
- No browser interaction or GPU image/video export was run. Verify image formats, 2×/4× output, crop dragging at each video resolution, and a full export in Chrome/Edge; large 8K outputs can still exceed device memory.

## Image readback, video frame selection, and picker filters (2026-11-28)

- Files changed: `src/index.html`, `src/index.css`, `src/index.ts`, and `src/worker.ts`; updated this guide. `src/processors/pipeline-processor.ts` remains unchanged.
- Image export now draws the completed WebGPU canvas into a separate 2D `OffscreenCanvas` before `convertToBlob`, avoiding direct PNG readback from the WebGPU canvas that failed on the user's device.
- Video preview has five evenly spaced, timestamped thumbnails. Selecting one seeks the local video and refreshes the before/after preview. Thumbnail seeks wait until the worker has received the initial preview bitmap, so thumbnail generation cannot replace that first frame.
- The native picker defaults to MP4 video and offers a separate image filter; the all-files filter is disabled. Unsupported type checks remain in the loader.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack only reported old Browserslist data. No browser-side image readback, video thumbnail interaction, or GPU export was run; verify these in Chrome/Edge. Device or browser GPU readback limitations remain possible.

## Image export readback and 4K model selection (2026-11-28)

- `src/worker.ts` snapshots the WebGPU canvas with `createImageBitmap` and encodes that snapshot through a 2D `OffscreenCanvas` for PNG downloads, using the video frame snapshot mechanism. Capture the bitmap before awaiting GPU queue completion; see the follow-up below. `src/processors/pipeline-processor.ts` remains unchanged.
- Selecting 4K video output automatically selects Detail Max (Real-ESRGAN x4), updates the model and quality controls, and switches the worker network so the preview and later export use that model. The model hint explains the automatic selection.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack reported stale Browserslist data, but compiled successfully. `src/processors/pipeline-processor.ts` has no changes.
- No GPU browser export was run in this change. Verify a downloaded image is nonblank and inspect a 4K preview/export in Chrome or Edge with WebGPU; the fix follows the existing video snapshot path but remains device-unverified.

## Model selection and image snapshot timing (2026-11-28)

- Image export now snapshots the rendered WebGPU canvas before waiting for the GPU queue, matching `renderAndSnapshot()` in `src/processors/pipeline-processor.ts`; only then does it copy the snapshot into a 2D canvas and encode PNG.
- New sessions start at Detail Balanced (WebSR GAN-M). Selecting 4K video switches to Detail Max (Real-ESRGAN x4). Images use GAN-M at 2× and Real-ESRGAN x4 at 4×, so the scale selector changes both the model and output dimensions.
- The preview still caps its output crop to 640 pixels. WebSR applies arbitrary output sizes by resampling the model result, so 1440p and 4K exports can share the same model if Max is manually selected for both. The 4K control now visibly switches from the Balanced default to Max.
- No browser/GPU output was available for direct inspection in this turn. `src/processors/pipeline-processor.ts` remains unchanged.

## Real-ESRGAN image models (2026-11-28)

- Added `onnxruntime-web` and bundled two pinned FP16 ONNX conversions in `src/weights/realesrgan-image/`: `RealESRGAN_x4plus_fp16.onnx` for general images and `RealESRGAN_x4plus_anime_6B_fp16.onnx` for anime/illustration. Their SHA-256 values, official checkpoint provenance, and BSD-3-Clause notice are in that folder's `README.md`. The model cards document parity against the upstream PyTorch checkpoints: [general](https://huggingface.co/skillsafe-ai/realesrgan-x4plus), [anime](https://huggingface.co/skillsafe-ai/realesrgan-x4plus-anime-6b). The official model zoo describes the general and anime model use cases: [Real-ESRGAN model zoo](https://github.com/xinntao/Real-ESRGAN/blob/master/docs/model_zoo.md).
- Image preview and PNG export now run in a lazy, image-only `src/image-worker.ts` using ONNX Runtime WebGPU. Dedicated image canvases keep its 2D output renderer separate from the video worker's WebGPU canvas. `src/worker.ts` and `src/processors/pipeline-processor.ts` were not changed; video commands continue through their existing path.
- The image model selector defaults to general RealESRGAN x4plus and offers the anime 6B model. Both infer at 4×; the 2× output option downsamples the same 4× inference. Preview upscales only the selected crop, while export processes the full image in 256-pixel tiles with a 16-pixel halo and preserves transparency. The output edge remains capped at 8192 pixels.
- Webpack copies both image models locally and emits ONNX Runtime's WebGPU runtime assets into the build. FP16 image inference requires a WebGPU adapter with `shader-f16` support; unsupported adapters show an image error. The runtime does not fetch model weights from a remote host.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack still reports the old Browserslist dataset. `npm install` reported 54 dependency advisories (5 low, 14 moderate, 24 high, 11 critical); they were not triaged as part of this image-only change.
- No browser/GPU preview, image download/readback, quality comparison, or 8K memory run was performed. Verify a general image and an anime image in Chrome/Edge on a `shader-f16` capable GPU before relying on visual quality or performance; 8K output can exceed browser memory on some devices.

## Interactive interface polish (2026-11-28)

- Changed `src/index.html` and `src/index.css`, and updated this guide. Added short fades between the existing Alpine UI states, a one-time landing entrance, button and setting feedback, hover lift/zoom on video-frame thumbnails, and a pressed/glowing comparison handle that continues to follow the range input directly. The completion checkmark now pops in with a brief ring.
- Kept the existing black and white palette as the base, with restrained lime, sky blue, and light pink details. Reduced-motion preferences shorten motion to near-instant. No runtime dependency was added.
- This task did not edit `src/index.ts`, either worker, model weights, worker messages, or `src/processors/pipeline-processor.ts`; image/video processing behavior is unchanged.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack reported the existing stale Browserslist data warning.
- No browser interaction, device/GPU preview, or export was run. Check the split drag and completion state in Chrome/Edge at desktop and mobile widths before relying on the visual result.

## Aurora and snow themes (2026-11-28)

- Updated `src/index.html`, `src/index.css`, and `src/index.ts`, and recorded this change. The header toggle switches between a dark aurora theme and a snowy light theme, remembers the choice in local storage, and updates the browser theme color. Dark mode uses still lime, sky blue, and pink aurora bands; light mode uses icy corner glows and soft sunlight rays from the top.
- Restyled the workspace cards, settings, controls, and primary buttons to match each theme. The before/after divider and handle now use translucent glass styling. The first visit defaults to dark mode. No image assets or new dependencies were added.
- This task only added theme selection in the UI initializer; it did not change worker messages, workers, model assets, or `src/processors/pipeline-processor.ts`.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Webpack continues to warn that the Browserslist data is old.
- The local page opened, but a browser screenshot/interaction capture did not complete. Verify both themes, the toggle persistence, small-screen header layout, and transparent preview bar in Chrome/Edge. No GPU export was run.

## README and model-credit update (2026-11-28)

- Rewrote `README.md` to describe the current image/video features, local requirements, run/build commands, model selection, and known limits. Added `THIRD_PARTY_NOTICES.md` with provider/provenance credits and the relevant MIT and BSD 3-Clause notices; clarified in `LICENSE` that the root MIT license covers original project code only.
- Credits cover Anime4K, WebSR, Real-ESRGAN, SkillSafe AI's browser-ready ONNX conversions, and the upstream application this project adapted. WebSR's published weight list does not give separate terms for its GAN or Anime4K real-life retrained files; keep that uncertainty explicit and do not claim the library's MIT license automatically licenses each weight.
- Documentation-only change. No application code, model assets, or video/image processing pipeline was changed. `git diff --check` passed; build, type-check, browser preview, and GPU processing were not run.

## Basic interface cleanup (2026-11-30)

- Removed the frost, fog, and sunray layers, the photo-textured cracked button, and their two bundled assets. The light landing now has a plain background and one solid deep-blue upload button. The dark theme remains unchanged.
- Flattened the light editor panels by removing their shadows. Kept the theme and local-processing indicators, working image/video controls, copyright, and disabled cloud/codec options.
- Removed the theme-toggle code that loaded the frost and crack assets. No worker, model, or processor behavior changed.
- `README.md` now describes the plain light theme. `npm run build` and `git diff --check` passed; Webpack reported the existing stale Browserslist data warning.
- No browser or GPU check was run. The in-app browser showed an earlier “AI Upscale” landing view at `localhost:8080`; the user confirmed this is their project server, so treat the visible page as an older served view rather than a separate application.

## Landing capability preview (2026-12-01)

- Replaced the bundled screenshot with the NASA Apollo 17 Earth photo and a local 4× result rendered by the general RealESRGAN x4plus image model. The landing comparison reuses the editor's range input styling and split helper; it works in either theme and stays responsive.
- Added local JPG/WebP packaging, NASA attribution in the page and third-party notices, and updated `README.md` plus this guide. The temporary sample-loading path was removed. Workers, model code, and `src/processors/pipeline-processor.ts` were not changed.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Browser preview at 8081 confirmed both themes, the NASA credit, and keyboard slider movement. The user's 8080 service remained running; no video export or pipeline processing was retested.

## Color-forward UI polish (2026-12-01)

- Updated only `src/index.css`, `README.md`, and this guide. Added a restrained navy/cobalt/aqua/coral palette to both themes, layered CSS lighting behind the existing landing comparison, clearer surfaces and selected controls, and a brighter upload action. The NASA before/after slider and all existing copy remain in place; no images, 3D assets, dependencies, or extra text were added.
- No HTML, JavaScript, worker, model, or processing-pipeline files changed. Image/video processing behavior is unchanged.
- `npm run build` compiled successfully (with the existing stale Browserslist data warning), and `git diff --check` passed. Browser previews on ports 8081 and 8080 showed the updated light and dark landing themes; the temporary 8081 server was stopped afterward.
- Port 8080 showed an older “AI Upscale” page before the build refreshed `dist`; afterward it returned the current “Upscale Studio” page. No image/video export or processing pipeline was retested.

## Landing preview halo removal (2026-12-01)

- Removed the blurred color glow behind the landing comparison, the soft outer frame shadow, and the hover zoom that could soften the preview while moving. The crisp gradient border and page background colors remain. Only `src/index.css`, `README.md`, and this guide changed; no HTML, JavaScript, image, model, or processing code changed.
- `npm run build` compiled successfully (with the existing stale Browserslist data warning), `git diff --check` passed, and the updated landing preview was checked on `localhost:8080` in both themes. The preview frame has no outer shadow, the landing glow layer is gone, and the sample image no longer zooms on hover.
- No image/video export or GPU processing was retested for this CSS-only adjustment.

## Home navigation and web publishing preparation (2026-12-01)

- The brand link goes to `./`; its click handler reloads when the app is outside its initial state, clearing the selected media/editor state. Added the existing SVG logo as the favicon.
- `npm run build` now creates a production bundle; `npm run serve` remains a development server. Set webpack's public path to `auto` for static subpath hosting.
- Added a manually triggered GitHub Pages workflow that builds `dist` with Node 22. It does not publish on pushes; Pages must be set to use GitHub Actions and the workflow must be run manually.
- Updated the README with deployment steps, a Cloudflare Pages file-size limitation, and a reminder to confirm rights for bundled model weights before public deployment. No model, worker, processor, or image/video pipeline code changed.
- `npm run build`, `npm run type-check`, and `git diff --check` passed. The production bundle is about 109 MiB; Webpack reports the existing Browserslist warning and expected large model/WASM asset warnings. The updated landing page and relative brand link were checked on temporary port 8081.
- The workflow was not run and no public deployment occurred. A media file was not selected, so the after-upload logo reset path was compiled but not exercised with a real upload. Image/video exports were not run.

## GitHub Pages URL and home preview fix (2026-12-01)

- The published URL `https://sathvik071404.github.io/AI_Upscale/` returned 404 because the new Pages workflow uploaded the repository root instead of the built app. The single Pages workflow now builds and deploys `dist` on pushes to `main` and remains manually triggerable; the duplicate workflow was removed.
- The home link and landing comparison image URLs now use the directory containing the loaded `main.js`, keeping the navigation reset and sample assets under the GitHub Pages project subpath.
- Added the live site URL and updated deployment instructions in `README.md`.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. In a browser at `localhost:8081`, both landing images loaded at 640×640 and 2560×2560, and both remained loaded after clicking the home link.
- Commit `56bc47d` deployed successfully: GitHub Actions run #2 completed in 44 seconds. The live URL and home-link reload were checked; both Earth images loaded at 640×640 and 2560×2560.
- GitHub Actions reported a non-blocking Node.js 20 deprecation warning for `actions/configure-pages@v5`. No image/video export was run and no media was selected. Model, worker, and processing pipeline files were not changed.

## Privacy, accessibility, and license audit (2026-12-01)

- Added `src/legal.html` with a privacy policy, terms of service, host/provider inventory, copyright reporting notes, and links to open-source license texts. `src/index.html` links to those sections from a footer that stays available in the editor and shows an informational, dismissible privacy/cookie notice without consent or tracking controls.
- The app sets no cookies or tracking SDKs. Its only app storage is a theme preference with an expiry timestamp (ignored after 180 days and removed on a later app open) and a session-only notice dismissal. Media remains in page memory; downloads remain where the user saves them. GitHub Pages receives ordinary site and asset requests under GitHub's own policies.
- Added a skip link, descriptive alt/ARIA labels for the sample and preview canvases, and visible focus styles. Adjusted light-theme text and primary-button colors and darkened the comparison handle so its label stays readable. Manual browser review confirmed both themes, the privacy notice dismissal, the skip link, and arrow-key operation of the comparison slider. Contrast was sampled for common page text and controls; a complete automated WCAG audit was not run.
- The landing sample is labelled as an Upscale Studio AI-upscaled transformation, with no NASA endorsement claim. The favicon is a project-created U mark. Only that favicon is copied into the build; no browser-brand logos or remote fonts are used. The individual NASA asset page did not expose a rights statement during this review; its usage relies on NASA's general media guidance and should be rechecked before commercial or promotional use.
- Expanded `THIRD_PARTY_NOTICES.md` and ship the available license texts under `dist/licenses`. Removed unused Bootstrap, jQuery, Popper, MP4Box, mp4-muxer, Grunt, AWS S3, and CloudFront dependencies; build tools now live under `devDependencies`. The current code makes no SOC 2 or uptime/SLA claim. The legal page links to GitHub's copyright process and makes no claim of a project DMCA-agent registration or safe-harbor qualification.
- **License clearance remains incomplete:** the separate terms for WebSR GAN-S/GAN-M and Anime4K real-life retrained weights are not stated in their upstream weight list. The ONNX Runtime Web npm package declares MIT, but its exact version-matched WASM third-party notices were not available in the package. The root MIT copyright ownership and the NASA asset's specific rights record also need owner/source confirmation before treating all public redistribution rights as cleared.
- `npm run type-check`, `npm run build`, and `git diff --check` passed. Build warnings are the existing large model/WASM asset and initial-bundle size warnings. Browser review ran on temporary port 8081 so the user's port 8080 server was left alone. No image/video upload, GPU output/export, automated axe audit, or deployment/push was performed; the processing workers and `src/processors/pipeline-processor.ts` remain unchanged.
