# Third-party model credits and notices

Upscale Studio bundles third-party model weights and uses the WebSR library. These assets are not authored by this project. The root [LICENSE](LICENSE) covers original Upscale Studio code; each third-party asset remains subject to its upstream terms.

## Bundled models

| App option | Bundled asset | Provider and provenance | License / notice |
| --- | --- | --- | --- |
| Video · Sharpen | Anime4K CNN real-life weights (`src/weights/cnn-2x-{s,m,l}-rl.json`) | Anime4K model family by bloc97; WebSR distributes the `-rl` real-life retrains. | Anime4K project: MIT. The WebSR weight list does not state a separate license for the `-rl` files. |
| Video · Detail Lite | `src/weights/websr/gan-s.bin` (`websr/gan-s`) | WebSR by Sam Bhattacharyya; documented as distilled from Real-ESRGAN x4v3. | WebSR library: MIT. The WebSR weight list does not state a separate license for this weight. |
| Video · Detail Balanced | `src/weights/websr/gan-m.bin` (`websr/gan-m`) | WebSR by Sam Bhattacharyya; documented as distilled from Real-ESRGAN x4v3. | WebSR library: MIT. The WebSR weight list does not state a separate license for this weight. |
| Video · Detail Max | `src/weights/realesrgan/x4v3.bin` (`realesrgan/x4v3`) | Repacked from Real-ESRGAN's `realesr-general-x4v3.pth`. | BSD 3-Clause, Xintao Wang. |
| Image · General | `src/weights/realesrgan-image/RealESRGAN_x4plus_fp16.onnx` | Real-ESRGAN x4plus checkpoint and architecture by Xintao Wang; browser-ready FP16 ONNX conversion published by SkillSafe AI. | BSD 3-Clause for the model weights. |
| Image · Anime / illustration | `src/weights/realesrgan-image/RealESRGAN_x4plus_anime_6B_fp16.onnx` | Real-ESRGAN x4plus anime 6B checkpoint and architecture by Xintao Wang; browser-ready FP16 ONNX conversion published by SkillSafe AI. | BSD 3-Clause for the model weights. |

## Source projects

- **Anime4K** — model family and original CNN weights by [bloc97](https://github.com/bloc97/Anime4K), MIT License, Copyright © 2019 bloc97.
- **WebSR** — browser inference library and distributed CNN/GAN weights by [Sam Bhattacharyya](https://github.com/sb2702/websr), MIT License, Copyright © 2023 Sam Bhattacharyya. The bundled npm library is `@websr/websr` 0.1.1.
- **Real-ESRGAN** — x4v3 and x4plus model checkpoints/architectures by [Xintao Wang](https://github.com/xinntao/Real-ESRGAN), BSD 3-Clause License, Copyright © 2021 Xintao Wang.
- **SkillSafe AI** — published the [general x4plus](https://huggingface.co/skillsafe-ai/realesrgan-x4plus) and [anime 6B](https://huggingface.co/skillsafe-ai/realesrgan-x4plus-anime-6b) browser-ready ONNX conversions and provenance cards. Their cards identify the bundled model weights as Real-ESRGAN BSD 3-Clause assets.
- **Base application** — this project began as an adaptation of [Free AI Video Upscaler](https://github.com/sb2702/free-ai-video-upscaler), Copyright © 2026 Sam Bhattacharyya, MIT License.

## Home-page sample photo

The original image in the landing-page comparison is NASA's [Apollo 17 Earth photograph AS17-148-22727](https://images.nasa.gov/details/as17-148-22727), credited to NASA. NASA's [image and media guidance](https://www.nasa.gov/nasa-brand-center/images-and-media/) says NASA imagery is generally not subject to U.S. copyright, while third-party materials identified on NASA pages may require separate permission. The individual asset page identified the image but did not expose a specific rights statement during this review; verify its record before commercial or promotional use. The displayed 4× version was generated locally with the bundled general RealESRGAN x4plus model.

## Weight-specific licensing note

The [WebSR `WEIGHTS.md`](https://github.com/sb2702/websr/blob/main/WEIGHTS.md) identifies the GAN-S/GAN-M assets, their checksums, their Real-ESRGAN x4v3 distillation, and the Anime4K original plus real-life retrained CNN weights. It does not state separate licenses for the GAN or real-life retrained weight files. The WebSR library and Anime4K project publish MIT notices, but those code licenses are not treated here as proof of separate terms for every distributed weight. Confirm the weight terms with the upstream maintainers before redistributing those individual files separately.

## Browser software and notices

| Runtime package | Locked version | Declared license | Notice/source |
| --- | --- | --- | --- |
| Alpine.js | 3.4.2 | MIT | [License text](src/licenses/Alpine-MIT.txt); [source](https://github.com/alpinejs/alpine/tree/v3.4.2/packages/alpinejs) |
| `@vue/reactivity`, `@vue/shared` (Alpine dependency) | 3.1.5 | MIT | [Vue license text](src/licenses/Vue-MIT.txt); [source](https://github.com/vuejs/vue-next/tree/v3.1.5) |
| `@websr/websr` | 0.1.1 | MIT | [License text](src/licenses/WebSR-MIT.txt); [source](https://github.com/sb2702/websr/tree/v0.1.1) |
| Mediabunny | 1.27.0 | MPL-2.0 | [License text](src/licenses/Mediabunny-MPL-2.0.txt); [source](https://github.com/Vanilagy/mediabunny/tree/v1.27.0) |
| ONNX Runtime Web and Common | 1.31.1 | MIT | [License text](src/licenses/ONNXRuntime-MIT.txt); [source](https://github.com/microsoft/onnxruntime) |
| `flatbuffers`, `long` (ONNX dependencies) | 25.9.23, 5.3.2 | Apache-2.0 | [FlatBuffers text](src/licenses/FlatBuffers-Apache-2.0.txt); [Long text](src/licenses/Long-Apache-2.0.txt) |
| `protobufjs`, `@protobufjs/*` (ONNX dependencies) | 7.6.6, 1.x | BSD-3-Clause | [License text](src/licenses/ProtobufJS-BSD-3-Clause.txt); [source](https://github.com/protobufjs/protobuf.js) |
| `guid-typescript` (ONNX dependency) | 1.0.9 | ISC | [License text](src/licenses/guid-typescript-ISC.txt); [source](https://github.com/NicolasDeveloper/guid-typescript) |
| `platform` (ONNX dependency) | 1.3.6 | MIT | [License text](src/licenses/platform-MIT.txt); [source](https://github.com/bestiejs/platform.js) |
| `web-demuxer` | 4.0.0 | MIT | [License text](src/licenses/web-demuxer-MIT.txt); [source](https://github.com/ForeverSc/web-demuxer/tree/005fbf4f286296c53f031ce8b54030d0a20a8744) |
| FFmpeg-derived WebAssembly shipped by `web-demuxer` | bundled with 4.0.0 | LGPL-2.1-or-later | [License text](src/licenses/FFmpeg-LGPL-2.1.txt); [web-demuxer build source](https://github.com/ForeverSc/web-demuxer/tree/005fbf4f286296c53f031ce8b54030d0a20a8744/lib) |

The npm package for ONNX Runtime Web declares MIT and contains its WebAssembly runtime, but it does not include a version-matched `ThirdPartyNotices.txt`. Microsoft's [upstream notice file](https://github.com/microsoft/onnxruntime/blob/main/ThirdPartyNotices.txt) is available, but this review could not tie that moving file to the exact bundled 1.31.1 WebAssembly build. The notices for components compiled into that binary therefore remain unverified; do not treat this inventory as full clearance for that binary.

`@types/*` packages used by Mediabunny are type declarations and are not emitted into the browser bundle. Webpack, loaders, and other build tools are development dependencies; they are not integrated runtime services. The runtime packages listed above make no analytics, advertising, or tracking calls in this application.

## MIT License notices

The following MIT notices apply to the credited WebSR and Anime4K projects. The full text is included to preserve their copyright and permission notices.

MIT License

Copyright (c) 2023 Sam Bhattacharyya
Copyright (c) 2019 bloc97

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## BSD 3-Clause License

Copyright (c) 2021, Xintao Wang
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
