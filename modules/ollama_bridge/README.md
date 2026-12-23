<div align="center">

# Ollama Bridge
**Local text and vision analysis with Ollama, integrated into VicNodes.**

![Ollama Bridge Workflow](./images/main.png)

</div>

**Ollama Bridge** adds a single ComfyUI node, **Ollama Chat (Local)**, for sending text prompts and optional images to an Ollama server. Its output is a standard `STRING` named **Response**, ready to connect to text-display, prompt-processing, or other compatible nodes.

The plugin works with locally hosted Ollama models and requires no cloud account or API key. It uses libraries already included in a typical ComfyUI installation (`aiohttp`, `Pillow`, and PyTorch).

## Latest release

### 1.0.6
- Improved frontend stability by preventing duplicate Workflow serialization patches during node registration.
- Preserved compatibility with existing Workflows, including those created with older versions of the plugin.
- Updated the main Workflow screenshot to reflect the current node interface.
- Added frontend regression tests to verify consistent behavior during repeated node registration.
- Preserved all existing node parameters, default values, and functionality without changes to the Ollama processing logic.

### 1.0.5
- Removed automatic Ollama model scanning during ComfyUI startup, improving initialization performance.
- Model discovery is now performed exclusively through Edit > Ollama: Refresh Models.
- Prevented unnecessary Ollama API requests when refreshing node definitions using the R shortcut.
- Preserved model caching, existing node parameters, and compatibility with saved Workflows.

## Quick start

1. Install and start [Ollama](https://ollama.com/) on the machine running the ComfyUI backend.
2. Download a compatible model, for example `ollama pull gemma3:4b`. For image analysis, choose a model with vision support.
3. In ComfyUI, open **Edit > Ollama: Refresh Models** to load the models installed in Ollama.
4. Add **VicNodes > Ollama Bridge > Ollama Chat (Local)**.
5. Select your model, enter a **Prompt**, and optionally connect an `IMAGE` to the `images` input.
6. Connect **Response** to a node that accepts `STRING`, then queue the Workflow.

The default Ollama address is `http://localhost:11434`, resolved from the **ComfyUI backend**, not necessarily from the browser.

An example [Workflow](./workflow/) is included in this module.

## Refreshing models

Ollama Bridge does not scan for models at startup. After starting ComfyUI, or after installing or removing a model, use `Edit > Ollama: Refresh Models`.

The command refreshes available model choices for Ollama nodes in the currently active Workflow and updates the default model list used when creating new nodes.

If you use different Ollama servers across multiple Workflows, open the corresponding Workflow and run the command again to refresh its configured server.

The `R shortcut / Refresh Node Definitions` does not query Ollama. Saved Workflows retain their selected model names, even before the first manual refresh of a new session.

## Usage

### Text-to-text

```text
Ollama Chat (Local) ── Response (STRING) ──> Text Display / compatible STRING input
```

Enter the request in **Prompt**. Use **System Prompt** when you want reusable instructions about the model's role, tone, or output format.

### Image-to-text

```text
Load Image ── IMAGE ──> Ollama Chat (Local) ── Response ──> Text Display
```

Connect an image and select a **vision-capable** Ollama model. The **Prompt** can contain instructions such as *“Describe the visible subject, clothing, pose, lighting, and composition.”* If the Prompt is empty and an image is attached, the node requests a description of the image.

### Multiple images

The `images` input accepts a single ComfyUI `IMAGE`, an image batch, or an image list from a compatible upstream node. To use separate `Load Image` nodes, combine their outputs with a batch/list node first.

**All attached images are submitted together in one Ollama request, producing one Response.** This supports comparisons and shared descriptions, but **does not generate a separate caption for each image**. For one-caption-per-image training datasets, run each image separately.

## Prompt vs. System Prompt

| Field | What it controls | Example |
|---|---|---|
| **System Prompt** | The model's role, style, general rules, and expected response format across executions. | “You are an image analyst. Describe visible details in English and return only one paragraph.” |
| **Prompt** | The current task or text that the model must process. | “Analyze this image and describe the face, clothing, pose, and lighting.” |

**System Prompt** is optional, and the same system instruction can be reused while the Prompt changes. An explicit Prompt is recommended for image analysis when you need a specific kind of description. How strictly these instructions are followed depends on the selected model.

## Node controls

| Control | Description |
|---|---|
| **Ollama URL** | Ollama address, default `http://localhost:11434`. |
| **Model** | Locally installed model selected after refreshing from **Edit**. |
| **Prompt** | Current text request to Ollama. |
| **Seed** | Sampling seed with ComfyUI's fixed, increment, decrement, and randomize controls. |
| **Temperature** | Controls response variability; default `0.7`. |
| **Max Tokens** | Maximum generated tokens (`num_predict`); default `512`. |
| **Context Size** | Context window (`num_ctx`); default `4096`. |
| **System Prompt** | Optional reusable system-level instruction. |
| **Thinking** | Model Default, Enabled, or Disabled for supported models. |
| **Keep Alive** | Model residency: `5m`, `30m`, `1h`, `0`, or `-1`. |
| **Image Format** | `JPEG` or `PNG` for attached images. |
| **Image Max Side** | Longest side after resizing an image; default `1024`. |
| **JPEG Quality** | JPEG compression quality; default `90`. |
| **Max Images** | Maximum images in one request; default `8`. |
| **Timeout Seconds** | Generation timeout; default `300`. |
| **Cache Mode** | **Cache Identical Inputs** or **Always Run**. |
| **images** | Optional `IMAGE` input supporting batches/lists. |

Some controls are marked **Advanced** in ComfyUI frontends that support advanced widgets.

## Performance and caching

- **Cache Identical Inputs** prevents unnecessary repeated requests with unchanged inputs. Choose **Always Run** to force a new Ollama request on each queued execution.
- **Keep Alive** can reduce repeated model-loading delays; longer durations retain the model in memory.
- For image analysis, **JPEG** and a smaller **Image Max Side** usually reduce transfer overhead. **PNG** preserves sharper fine text or screenshot details.
- Reduce **Max Tokens** when short answers are sufficient. A fixed seed improves repeatability but does not guarantee identical results across models or hardware.

## Troubleshooting

| Problem | Suggested check |
|---|---|
| Model dropdown shows `Click Refresh Models` | Start Ollama, then select **Edit > Ollama: Refresh Models**. |
| Refresh fails or a model is missing | Confirm the server URL and run `ollama list`; install missing models with `ollama pull MODEL_NAME`, then refresh. |
| A model cannot interpret images | Select an Ollama model with vision support. |
| The response appears unchanged | Try **Always Run**, change the input, or adjust the seed. |
| The Edit-menu command is missing | Confirm `VicNodes/web/ollama_bridge/ollama_bridge.js` exists, restart ComfyUI, and hard-reload the browser (`Ctrl+F5`). |
| Ollama runs in Docker/WSL or another machine | `localhost` refers to the backend environment; configure a trusted reachable address and the remote-access opt-in if required. |

## Network safety

The Python backend communicates with Ollama through `/api/tags` and `/api/chat`. It allows loopback addresses (`localhost`, `127.0.0.1`, and `::1`) by default and blocks HTTP redirects.

To access Ollama on a **trusted remote host**, set `OLLAMA_BRIDGE_ALLOW_REMOTE=1` in the ComfyUI backend environment **before startup**. Do not enable remote access on an untrusted or publicly accessible instance without appropriate protections; Ollama's local API normally does not require authentication.

## Sources

- [Ollama — Official website](https://ollama.com/) and [GitHub repository](https://github.com/ollama/ollama) — local model runtime and API.
- [Ollama API documentation](https://docs.ollama.com/api) — chat requests and model listing endpoints.
- [ComfyUI — GitHub repository](https://github.com/Comfy-Org/ComfyUI) — host application and custom node environment.
- [ComfyUI Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack) — reference for the manual-refresh command pattern in the **Edit** menu.

## Acknowledgements

Special thanks to the **Ollama team and community** for making local language and vision-language inference accessible. Thanks also to the **ComfyUI community** and the projects referenced above for the extension ecosystem and UI conventions that support this integration.

Ollama Bridge is an independent community integration; it is not officially maintained or endorsed by Ollama.

## License

See the [VicNodes LICENSE](../../LICENSE).