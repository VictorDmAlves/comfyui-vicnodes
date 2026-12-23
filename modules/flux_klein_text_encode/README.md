<div align="center">

# Flux Klein Text Encode

**Multi-image reference conditioning for FLUX.2 Klein in a single node.**

![Text Encode Flux Klein Workflow](./images/main.png)

</div>

**Text Encode Flux Klein** combines positive text encoding and native image-reference conditioning for **FLUX.2 Klein 4B and 9B**. It replaces the need to chain a separate `VAE Encode` and `Set Reference Latent` for every reference image, keeping Workflows compact.

It works particularly well with the VicNodes [Load Multi Image](../load_multi_image/) node, as shown above.

## Latest release

### 1.0.1
- Improved test isolation to prevent mocked ComfyUI modules from persisting in sys.modules and interfering with other tests.
- Improved VAE encoding error messages, identifying the affected image input and providing clearer guidance for common failures, including out-of-memory errors.
- Preserved the original exceptions and traceback information for easier debugging.

### 1.0
- Initial commit.

## Node

### Input

| Input | Type | Description |
| --- | --- | --- |
| `clip` | `CLIP` | FLUX.2 Klein-compatible text encoder. |
| `prompt` | `STRING` | Multiline positive prompt. |
| `vae` | `VAE` (optional) | Required when any reference image is connected; not needed for text-only generation. |
| `image_1` … `image_N` | `IMAGE` (optional) | Automatically growing reference inputs, starting at `image_1`. Four are available by default. |

### Output

| Output | Type | Description |
| --- | --- | --- |
| `positive` | `CONDITIONING` | Encoded positive prompt with any attached reference latents. |
| `negative` | `CONDITIONING` | The completed positive conditioning passed through ComfyUI's native **Conditioning Zero Out**. |

There is **no negative prompt field**, latent output, or resolution control.

## How to use

**Compatibility:** Requires a ComfyUI version that supports the V3 Node API and native Autogrow inputs. No additional Python dependencies or custom frontend scripts are required.

Connect a Klein-compatible `CLIP`, enter your prompt, and optionally connect a `VAE` and one or more images. Additional image sockets appear as you connect references. Send the `positive` and `negative` outputs to your sampler, and provide the model and generation latent through your usual Workflow.

Example prompt for two references:

> Change the visual style of image 1 to match image 2 while preserving the original scene's composition and architecture.

References are processed in numeric order (`image_1`, `image_2`, and so on), regardless of the order in which their sockets are delivered. Referring to image numbers in the prompt can help describe the intended roles, but does not guarantee exact reference matching.

## How conditioning works

The node uses ComfyUI's native conditioning operations:

1. **Text encoding:** encodes the positive prompt once with the connected `CLIP`.
2. **Image references:** VAE-encodes each connected image and appends its latent to the positive conditioning's `reference_latents` metadata, following the `Set Reference Latent` mechanism.
3. **Negative conditioning:** applies the native `Conditioning Zero Out` operation **after** the references have been attached. The conditioning tensors are zeroed while reference metadata is retained.

The negative output therefore does **not** encode an empty or separate negative prompt. No additional `Conditioning Zero Out` node is required.

Images are encoded at their supplied resolution. The node does not insert visual tokens into CLIP, resize references, assign reference weights, or alter sampler settings. Resize large images upstream when necessary to manage memory use; set output dimensions through the generation latent as usual.

## Configure reference inputs

The module includes [`settings.config`](./settings.config):

```ini
[references]
max_images = 4
```

Set `max_images` to an integer from **1 to 10**, save the file, and **fully restart ComfyUI** to refresh the available inputs. Missing or invalid values fall back to `4`.

**Four references are the default and the officially documented FLUX.2 Klein limit.** Values from **5 to 10 are experimental and not officially supported**; they may require more VRAM and may not behave consistently.

## Sources

- [ComfyUI — Conditioning Zero Out (`nodes.py`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py)
- [ComfyUI — Set Reference Latent (`nodes_edit_model.py`)](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_edit_model.py)
- [ComfyUI — Qwen Image 2.1 dynamic image inputs (`nodes_qwen.py`)](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_qwen.py)
- [Black Forest Labs — FLUX.2 Klein reference-image guidance](https://help.bfl.ai/articles/7592221790-how-do-i-generate-quickly-with-flux-2-klein)
- [ComfyUI — V3 Node API and Autogrow documentation](https://docs.comfy.org/custom-nodes/v3_migration)

Thanks to the ComfyUI contributors and Black Forest Labs for the native conditioning mechanisms and model documentation.

## License

See the [VicNodes LICENSE](../../LICENSE).