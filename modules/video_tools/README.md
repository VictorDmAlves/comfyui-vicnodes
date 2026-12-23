<div align="center">

# Video Tools

**Plan video duration, load clips, export video, and stitch continuations — all inside ComfyUI.**

<img src="./images/example.gif" alt="ComfyUI Workflow showing Video Duration, Wan 2.2 generation, Video Combine, and Video Stitch" width="1100" />

</div>

Video Tools is a **VicNodes module** with four nodes for video timing, loading, encoding, and stitching. It supports short-clip workflows such as **Wan 2.2 image-to-video continuations**, while also working with other ComfyUI image-frame pipelines.

## Latest release

### 1.0.1
- Fixed Video Load memory calculations to account for RGB tensors, masks, and temporary frame buffers.
- Added independent memory safeguards for audio decoding.
- Added FFprobe media validation, configurable upload limits, and safer concurrent file handling.
- Improved process timeouts, interruption handling, error reporting, and resource cleanup.
- Fixed rounding inconsistencies between the frontend preview and Python backend.
- Video exports are now preserved when optional PNG snapshot generation fails.
- Added atomic filename reservations to prevent collisions during concurrent executions.
- Updated context-menu integration using the official ComfyUI extension API, with legacy compatibility support.

### 1.0
- Initial commit.

## Nodes

| Node | Purpose | Outputs |
| --- | --- | --- |
| **Video Duration** | Convert a desired duration and FPS into a frame count, including Wan's `4n+1` rule. | `length`, `frame_rate`, `actual_seconds`, `summary` |
| **Video Load** | Decode a video into an IMAGE batch, with optional trimming, resizing, FPS conversion, and audio. | `images`, `mask`, `audio`, `frame_rate`, `frame_count`, `duration`, `video_info` |
| **Video Combine** | Encode IMAGE frames into a video, save optional PNG snapshots, and expose the last frame. | `file_path`, `frame_rate`, `frame_count`, `duration`, `last_frame` |
| **Video Stitch** | Join 2–16 existing video clips without creating a ComfyUI IMAGE batch. | `file_path`, `frame_rate`, `frame_count`, `duration`, `method` |

All four nodes are available under **VicNodes > Video Tools**.

## Requirements

- **FFmpeg and FFprobe** must be accessible from ComfyUI's `PATH`. Alternatively, set `VICVIDEO_FFMPEG` and `VICVIDEO_FFPROBE` to the respective executable paths.
- The module uses ComfyUI's existing Python dependencies (`torch`, `numpy`, `Pillow`, and `aiohttp`). No additional `pip` installation or model scan is required.
- After installing or updating VicNodes, restart ComfyUI and refresh the browser (`Ctrl + F5`).

## Quick Start: Wan 2.2 Video Continuation

Connect Video Duration to both the Wan latent node and Video Combine:

```text
Video Duration.length -----------------> Wan22ImageToVideoLatent.length
Video Duration.frame_rate -------------> Video Combine.frame_rate

Wan22ImageToVideoLatent -> KSampler -> VAE Decode -> Video Combine.images
```

For example, **6 seconds at 24 FPS** with `Wan (4n+1)` produces **145 frames** and a final duration of approximately **6.04 seconds**. The `length` widget on `Wan22ImageToVideoLatent` may need to be converted into an input socket.

To extend the video:

1. Generate the first clip with **Video Combine**.
2. Reuse its `last_frame` IMAGE output, or its saved `_last.png`, as the next clip's starting image.
3. Generate the continuation with another **Video Combine**.
4. Connect both `file_path` outputs to **Video Stitch**, in playback order. Repeat for additional clips.

> **Tip:** Keep short clips as separate files. You can regenerate one segment without rebuilding the entire sequence.

## Node Reference

### Video Duration

| Setting | Description |
| --- | --- |
| `seconds` | Desired video duration. |
| `fps` | Reference playback frame rate; **24 FPS** is a useful starting point for Wan 2.2 5B. |
| `temporal_rule` | `Wan (4n+1)` aligns the length to valid Wan frame counts; the alternative uses an unrestricted frame count. |
| `rounding` | Controls how the requested frame count is rounded to a valid value. |

`actual_seconds` reports the resulting `length / fps`. This node **does not generate or interpolate frames**; it calculates the values for the rest of the workflow.

### Video Load

Use **Upload Video** to select a clip from ComfyUI's input folder or upload a new one.

| Setting | Description |
| --- | --- |
| `start_time` / `duration` | Select a time range in seconds. `duration = 0` reads through the end. |
| `force_fps` | `0` preserves the nominal source FPS; a positive value resamples the frames. |
| `force_width` / `force_height` | `0` retains the original size; setting one dimension preserves aspect ratio. Output dimensions are even. |
| `resize_mode` | `Fit` preserves aspect ratio inside the requested size; `Stretch` fills it; `Crop` fills then center-crops. |
| `skip_first_frames` / `select_every_nth` | Skip initial frames or keep every Nth frame. The reported output FPS accounts for frame selection. |
| `frame_load_cap` / `max_memory_mb` | Limit the returned frames and IMAGE-batch memory. `frame_load_cap = 0` does not disable the memory safety limit. |

> **Memory usage:** `max_memory_mb` controls the frame-loading budget, not total peak RAM usage. Additional allocations for IMAGE batches, masks, decoded frames, audio, and temporary buffers can increase memory consumption. For long or high-resolution videos, use a shorter duration, lower resolution, or explicit frame cap.

> **Uploads:** Uploaded videos are stored in ComfyUI's `input` directory. Files are checked for supported extensions during upload and processed by FFmpeg when loaded. Remove unused clips manually to free disk space.

When present, audio is returned separately as `AUDIO`; otherwise an empty waveform is returned. `images` is an RGB float32 batch and `mask` is an opaque zero mask. For long or high-resolution videos, set a reasonable frame cap to manage RAM use.

### Video Combine

Converts an IMAGE batch into MP4, MKV, WebM, or GIF. Its default configuration is **MP4 / H.264 CPU / CRF 18 / yuv420p / 24 FPS**.

| Setting | Description |
| --- | --- |
| `fps_mode` / `manual_fps` | `Auto` uses a connected `frame_rate` input or falls back to `manual_fps`; `Manual` forces the selected output FPS. |
| `format` / `encoder` | Choose a compatible container and encoder: H.264/H.265 (CPU or NVENC), AV1 NVENC, VP9 CPU, or GIF, subject to FFmpeg availability. |
| `quality_crf` / `cpu_preset` | Control output quality and CPU encoding speed. Lower CRF/CQ generally means better quality and larger files. |
| `pingpong` / `loops` | Play forward and backward without duplicated endpoints, or repeat the sequence. |
| `filename_prefix` | Supports output subfolders, such as `Videos/VicVideo`. |
| `save_first_frame` / `save_last_frame` | Optionally save the first PNG and the final timeline frame as `_last.png`. Both are enabled by default. |
| `save_metadata` | Embed available ComfyUI workflow metadata in the saved PNGs. **No separate `.workflow.json` file is created.** |
| `save_output` | `false` writes to ComfyUI's temporary directory rather than the normal output folder. |

The `last_frame` IMAGE output is available **even when PNG saving is disabled**. It follows the actual exported sequence, including pingpong and loops. `frame_count` and `duration` also describe the final timeline.

If connected, nonempty `audio` is padded or trimmed to the output duration. Changing only the export FPS changes playback timing without adding new frames and can affect audio sync.

NVENC requires an NVIDIA GPU supported by the chosen encoder and an FFmpeg build containing that encoder; unavailable NVENC encoders do not automatically fall back to CPU.

### Video Stitch

**Video Stitch combines encoded clips directly**, avoiding the RAM cost of decoding them all into a ComfyUI IMAGE batch. Connect `Video Combine.file_path` to `video_1` and `video_2`, or use **Upload Clips** / `manual_files`.

| Setting | Description |
| --- | --- |
| `stitch_mode` | `Auto` attempts stream copy and re-encodes if needed; `Copy` requires compatible streams; `Re-encode` always encodes a new video. |
| `seam_mode` | Choose `Cut`, `Remove Duplicate`, or `Crossfade`. |
| `audio_mode` | `Auto` preserves audio where available; `Mute` produces silent output. Re-encoding can fill missing audio segments with silence. |
| `target_fps` | `0` uses the first clip's FPS; overriding it triggers re-encoding. |
| `crossfade_seconds` | Duration of each crossfade, **0.35 s** by default. |
| `duplicate_threshold` | Similarity threshold for duplicate-frame removal, **0.02** by default (lower is stricter). |
| `filename_prefix` / `save_*` | Same subfolder, PNG snapshot, embedded metadata, and output options as Video Combine. |

#### Seam Modes

| Mode | Behavior | Re-encoding |
| --- | --- | --- |
| **Cut** | Join clips at a hard cut. Fastest choice for compatible files. | Not required when stream copy is possible. |
| **Remove Duplicate** | Compare the last frame of one clip with the first of the next, removing at most **one matching frame per join**. Recommended for continuations based on the previous last frame. | Required if a frame is removed. |
| **Crossfade** | Blend adjacent clips using FFmpeg's `xfade`, with `acrossfade` for audio when available. | Always required. |

Use **`stitch_mode = Auto`** with Remove Duplicate or Crossfade. `Copy` cannot perform a transition that requires modifying frames. Crossfade is a dissolve, not motion interpolation, and may introduce ghosting with moving subjects.

Use **+ Add Video** / **- Remove** to manage sockets `video_3` through `video_16`; connected sockets cannot be removed accidentally. Manually uploaded files follow the connected clips, and all inputs are stitched in their specified order. `manual_files` accepts one file per line from ComfyUI's input/output/temp folders, for example `input:clip.mp4` or `output:Videos/VicVideo_00001.mp4`.

Clips remain untouched after stitching. The `method` output reports whether the result used **Copy** or **Re-encode**.

## Saved Files & Previews

For `filename_prefix = Videos/VicVideo`, a typical result is:

```text
ComfyUI/output/
└── Videos/
    ├── VicVideo_00001.mp4
    ├── VicVideo_00001.png
    └── VicVideo_00001_last.png
```

The PNG files are created only when their save options are enabled. With `save_metadata = true`, available `prompt` and `workflow` metadata are embedded in those PNGs so they can be dragged into ComfyUI to recover the workflow. **A standalone JSON sidecar is not generated.** The in-node player supports responsive sizing, remembers the most recent rendered result across workflow-tab changes, and includes a Download control.

> **Playback compatibility:** Browser previews depend on codec support. H.265, AV1, and MKV exports may encode successfully but fail to play in certain browsers. MP4/H.264 is the safest default.

## Current Limitations

- Remove Duplicate checks one boundary frame on each side and removes at most one repeated frame per join; it is not semantic motion matching.
- Crossfade does not use optical-flow interpolation. It always re-encodes the result.
- Direct stream copy requires compatible codecs, time bases, and stream layouts; otherwise Video Stitch re-encodes in Auto mode.
- Video Load is bounded by `max_memory_mb`, even without an explicit frame cap; long clips may be truncated to protect RAM.
- Video Load does not provide alpha masks or arbitrary URL loading, and there is no VHS Meta Batch or latent-streaming interoperability.
- No custom VHS format JSONs, lossless 16-bit processing, or embedded workflow metadata inside the video container.
- Audio is not time-stretched when changing playback speed through FPS alone.

## Acknowledgments

Special thanks to **[Kosinkadink](https://github.com/Kosinkadink)**, creator of **[ComfyUI-VideoHelperSuite](https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite)**. VideoHelperSuite has been an important contribution to ComfyUI video workflows and a valuable functional reference for this module.

Video Tools is independently developed for VicNodes; it is not an official VideoHelperSuite extension.

## Sources

- **[ComfyUI-VideoHelperSuite](https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite)** — Video loading, combining, frame handling, and preview reference.
- **[Wan 2.2](https://github.com/Wan-Video/Wan2.2)** — Official model documentation and temporal specifications.
- **[FFmpeg Documentation](https://ffmpeg.org/ffmpeg.html)** — Encoding, decoding, formats, and audio/video processing.
- **[FFmpeg Concat Demuxer](https://ffmpeg.org/ffmpeg-formats.html#concat-1)** — Joining compatible clips without re-encoding.
- **[FFmpeg Filters](https://ffmpeg.org/ffmpeg-filters.html)** — Video `xfade` and audio `acrossfade` transitions.
- **[FFprobe Documentation](https://ffmpeg.org/ffprobe.html)** — Video metadata and stream inspection.
- **[ComfyUI Custom Nodes](https://docs.comfy.org/custom-nodes/walkthrough)** — Backend node architecture and registration.
- **[ComfyUI JavaScript Extensions](https://docs.comfy.org/custom-nodes/js/javascript_overview)** — Frontend widgets and previews.
- **[ComfyUI JavaScript Hooks](https://docs.comfy.org/custom-nodes/js/javascript_hooks)** — Frontend lifecycle and workflow restoration.

## License

See the [VicNodes LICENSE](../../LICENSE).