<div align="center">

# VicNodes

**A custom collection of practical and useful nodes for ComfyUI.**

![VicNodes Workflow](./images/main.png)
Currently, this package is ~175MB in size and is loading with 0.1 to 0.2 seconds at my end.

</div>

## About

In simple terms, this `custom_node` is a collection of all the nodes I have created so far, with the help of ChatGPT Pro.

These nodes have been developed and tested across various scenarios, designed to be fast, dynamic, and easy to update and use. I made a real point of optimizing it as much as possible.

The goal of these nodes was to replace those created by authors who, often, do not update their projects in line with the release of new models; furthermore, since these are tailored made custom nodes, I was able to adapt them to my own Workflows, making them more useful and with new features that I like.

Due to the limitations of my machine, I only consider updates for models that I am currently able to use and train. Of course, feel free to fork the project and make your own updates.

This package is used in all my [Workflows](https://github.com/VictorDmAlves/comfyui-workflows) that have a "+" symbol at the end of their name. These are Workflows I’ve been using for years, constantly adapted and always highly practical and efficient.

This are the nodes created and compiled into this collection so far; to understand what each node does, consult the links below:

| Name &emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp;&emsp; | &emsp;&emsp;&emsp; Version &emsp;&emsp;&emsp; |
| :--- | :---: |
| [Hybrid Sampler](./modules/hybrid_sampler) | 1.0 |
| [Keyword Wildcard Processor](./modules/keyword_wildcard_processor) | 1.0 |
| [Load Multi Image](./modules/load_multi_image) | 1.2.0 |
| [MOSS Smart Sampler](./modules/moss_smart_sampler) | 1.2.0 |
| [Ollama Bridge](./modules/ollama_bridge) | 1.0.5 |
| [Persistent Save Image](./modules/persistent_save_image) | 1.1.2 |
| [Spatial LoRA](./modules/spatial_lora) | 0.7.1 |
| [Flux Klein Text Encode](./modules/flux_klein_text_encode) | 1.0 |
| [Visual Compare](./modules/visual_compare) | 1.0 |
| [Krea2 Smart Sampler](./modules/krea2_smart_sampler) | 1.0.4 |
| [Unified Model Loader](./modules/unified_model_loader) | 1.1.1 |
| [Experiment Studio](./modules/experiment_studio) | 1.2.3 |
| [Style String Injector](./modules/style_string_injector) | 1.1.4 |
| [Latent Size Picker](./modules/latent_size_picker) | 1.0.2 |
| [VAE Encode (Resize)](./modules/vae_encode_resize) | 1.0 |
| [Smart Tile Upscaler](./modules/smart_tile_upscaler) | 1.0 |
| [Fast Groups Control](./modules/fast_groups_control) | 1.0.1 |
| [Video Tools](./modules/video_tools) | 1.0 |
| [Node Follow Path](./modules/node_follow_path) | 1.0 |
| [Workflow Capture](./modules/workflow_capture) | 0.2.0 |
| [Image and Text Tools](./modules/image_text_tools) | 1.0 |
| [Execution Flow](./modules/execution_flow) | 1.2.0 |
| [Smart Reroute](./modules/smart_reroute) | 1.0 |
| [Z-Image Smart Sampler](./modules/zimage_smart_sampler) | 1.0 |
| [Unified Sampler Selector](./modules/unified_sampler_selector) | 1.0 |
| [Ideogram 4.6 Smart Sampler](./modules/ideogram46_smart_sampler) | 1.0 |

Nodes with versions below 1.0 are experimental or are still in a state of development.

## Latest release

### 1.2.8
- Updated Smart Rerout Channel Manager.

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