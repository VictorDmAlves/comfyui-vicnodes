# Third-Party Notices

The Krea 2 image-query → text-key attention-odds patch was adapted for VicNodes from the approach described and implemented by **capitan01R** in [ComfyUI-Krea2-Enhancer](https://github.com/perfectgf/ComfyUI-Krea2-Enhancer), maintained by **perfectgf**. The local implementation modifies the tokenizer handling, exposes only the requested controls, adds CFG positive-row isolation, and checks for duplicate patches. The original project's license notice is preserved below.

The Qwen Image 2.1 text-only conditioning hook, phrase-offset mapping and
image-query/text-key attention-score design in `qwen21_phrase_attention.py`
were informed by **capitan01R**'s MIT-licensed [ComfyUI Qwen Image 2.1
Enhancer](https://github.com/AugmentedRealityCat/ComfyUI-qwen_img_2_1_enhancer),
especially its `qwen_image21_conditioning_phrase_encoder` module. VicNodes
restricts this approach to its own text-only native encoder, isolates the
positive hook from Zero Out and preserves all existing node inputs/outputs.
The upstream Qwen Enhancer license bears the same copyright and MIT notice
below; attribution covers both references.

## MIT License (Krea 2 Enhancer and Qwen Image 2.1 Enhancer)

Copyright (c) 2026 capitan01R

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

---

MOSS research references include [levzzz5154/ComfyUI-MOSS-PromptWeight](https://github.com/levzzz5154/ComfyUI-MOSS-PromptWeight) and [kijai/ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes). They are GPL-3.0 projects. This module's MOSS implementation instead uses the native `context_attention_bias` interface in ComfyUI core and independently implements its local prompt parser and tokenizer alignment. No GPL-licensed implementation has been vendored.

---

## Ideogram 4 / 4.6 research reference

[kijai/ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes/blob/main/nodes/ideogram4_nodes.py)
contains the GPL-3.0-licensed `Ideogram4PromptWeight` node, which was studied as
an architectural reference for token value scaling, attention-score bias and
transformer wrappers. The VicNodes implementation in
`ideogram4_phrase_attention.py` was written independently using ComfyUI's
public model wrapper and CLIP tokenizer APIs. No KJNodes source code or
license-covered code is bundled in this module. This is not a derivative
redistribution of the KJNodes implementation.
