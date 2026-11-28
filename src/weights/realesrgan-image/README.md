# Real-ESRGAN image models

These local FP16 ONNX exports are converted from the official Real-ESRGAN checkpoints. Their SHA-256 values were checked after download.

| File | Use | SHA-256 |
| --- | --- | --- |
| `RealESRGAN_x4plus_fp16.onnx` | General images | `38fe853c9cd8e1d6fd0ff387f2d43c51c1352feb9d7b3e2533d4c07b1b932f68` |
| `RealESRGAN_x4plus_anime_6B_fp16.onnx` | Anime and illustrations | `1777c7dffecdf356c234e3387d456a196ed9b72f9f14ed96bc097b9798b7ddbf` |

The original checkpoints and RRDBNet architecture are from [Xintao Wang's Real-ESRGAN project](https://github.com/xinntao/Real-ESRGAN). The browser-ready ONNX conversions and their parity results are documented in the [General model card](https://huggingface.co/skillsafe-ai/realesrgan-x4plus) and [Anime model card](https://huggingface.co/skillsafe-ai/realesrgan-x4plus-anime-6b).

## BSD 3-Clause License

Copyright (c) 2021, Xintao Wang
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
