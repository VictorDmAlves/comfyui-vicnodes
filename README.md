<div align="center">

# VicNodes

**A custom collection of practical and useful nodes for ComfyUI.**

![VicNodes Workflow](./images/main.png)
Currently, this package is ~196MB in size and is loading with 0.1 to 0.2 seconds at my end.
<br>🟡 = Currently updated | 🟢 = Currently new

</div>

## About

In simple terms, this `custom_node` is a collection of all the nodes I have created so far, with the help of ChatGPT Pro.

These nodes have been developed and tested across various scenarios, designed to be fast, dynamic, and easy to update and use. I made a real point of optimizing it as much as possible.

The goal of these nodes was to replace those created by authors who, often, do not update their projects in line with the release of new models; furthermore, since these are tailored made custom nodes, I was able to adapt them to my own Workflows, making them more useful and with new features that I like.

Due to the limitations of my machine, I only consider updates for models that I am currently able to use and train. Of course, feel free to fork the project and make your own updates.

This package is used in all my [Workflows](https://github.com/VictorDmAlves/comfyui-workflows) that have a "+" symbol at the end of their name. These are Workflows I’ve been using for years, constantly adapted and always highly practical and efficient.

This are the nodes created and compiled into this collection so far; to understand what each node does, consult the links below:

- [Hybrid Sampler](./modules/hybrid_sampler) (v1.0.1).
- [Keyword Wildcard Processor](./modules/keyword_wildcard_processor) (v1.0.1).
- [Load Multi Image](./modules/load_multi_image) (v1.2.1).
- [MOSS Smart Sampler](./modules/moss_smart_sampler) (v1.2.2).
- [Ollama Bridge](./modules/ollama_bridge) (v1.0.6).
- [Persistent Save Image](./modules/persistent_save_image) (v1.1.3).
- [Spatial LoRA](./modules/spatial_lora) (v0.7.1).
- [Flux Klein Text Encode](./modules/flux_klein_text_encode) (v1.0.1).
- [Visual Compare](./modules/visual_compare) (v1.0.1).
- [Krea2 Smart Sampler](./modules/krea2_smart_sampler) (v1.0.5).
- [Unified Model Loader](./modules/unified_model_loader) (v1.1.2).
- [Experiment Studio](./modules/experiment_studio) (v1.3.0).
- [Style String Injector](./modules/style_string_injector) (v1.3.1).
- [Latent Size Picker](./modules/latent_size_picker) (v1.0.3).
- [VAE Encode Resize](./modules/vae_encode_resize) (v1.0.1).
- [Smart Tile Upscaler](./modules/smart_tile_upscaler) (v1.0.1). 🟡
- [Fast Groups Control](./modules/fast_groups_control) (v1.0.2).
- [Video Tools](./modules/video_tools) (v1.0.1).
- [Node Follow Path](./modules/node_follow_path) (v1.0.1).
- [Workflow Capture](./modules/workflow_capture) (v0.2.0).
- [Image and Text Tools](./modules/image_text_tools) (v1.2.0). 🟢
- [Execution Flow](./modules/execution_flow) (v1.2.1).
- [Smart Reroute](./modules/smart_reroute) (v1.0.2).
- [Z-Image Smart Sampler](./modules/zimage_smart_sampler) (v1.0.1).
- [Unified Sampler Selector](./modules/unified_sampler_selector) (v1.0.1).
- [Ideogram 4.6 Smart Sampler](./modules/ideogram46_smart_sampler) (v1.0.2).
- [Ideogram 4.6 Spatial Prompt](./modules/ideogram46_spatial_prompt) (v1.0.1).
- [VicNodes Studio](./modules/studio) (v1.3.2).
- [Workflow Recreator](./modules/workflow_recreator) (v1.1.0).

Nodes with versions below 1.0 are experimental or are still in a state of development.

## Latest release

### 1.3.9
- Added a new node to the Image and Text Tools module.
- Updated the Smart Tile Upscaler module.

## Installation

### ComfyUI

Open `ComfyUI Manager`, go to `Custom Node Manager`, and search for the name `ComfyUI VicNodes`; install the latest version of it.

### Git

Open a terminal inside the ComfyUI `custom_nodes` directory and clone the repository:

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/VictorDmAlves/comfyui-vicnodes.git
```

### ZIP

1. Download the repository as a ZIP file.
2. Extract it into `ComfyUI/custom_nodes/`.
3. Make sure the final structure is not nested twice.

## Getting Started

Make sure to restart your ComfyUI first.

You can find the nodes via the following path:
- `Nodes>Comfy Nodes>VicNodes`
- `Nodes>Extensions>VicNodes`

Some features are built directly into the context menu of each node.

Some features can be modified directly via ComfyUI Settings; simply navigate to the following location: `ComfyUI > Settings > Other > VicNodes`.

## License

See [LICENSE](LICENSE).

## Made with ♥ from Brazil
![Thank you Artwork](./images/main2.png)