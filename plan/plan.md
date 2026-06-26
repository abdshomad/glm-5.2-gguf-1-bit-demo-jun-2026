# Implementation Plan: GLM-5.2 1-bit GGUF Local Demo

This document outlines the step-by-step plan to implement a local demo for the **GLM-5.2 1-bit GGUF** model (`unsloth/GLM-5.2-GGUF`) from Unsloth. The plan is optimized for the local hardware profile.

---

## 🖥️ Target Hardware Profile
The current host hardware has been analyzed and the plan is tailored accordingly:
- **System Memory (RAM):** 503 GiB (Fully capable of loading the ~217 GB 1-bit GGUF model entirely in memory).
- **Storage:** 17 TB available on `/home` (Plenty of space to store GGUF splits and build directories).
- **CPU:** Dual Intel Xeon Gold 6526Y (32 physical cores, 64 logical threads).
- **GPU:** 2x NVIDIA L40 (46 GiB VRAM each, 92 GiB total VRAM. Supports multi-GPU CUDA offloading).
- **CUDA:** version 13.0, Driver 580.167.08. `nvcc` is available at `/usr/bin/nvcc`.

---

## 🗺️ Execution Roadmap

```mermaid
graph TD
    A[Phase 1: Environment Setup] --> B[Phase 2: Model Acquisition]
    B --> C[Phase 3: Compile llama.cpp]
    C --> D[Phase 4: Backend Server]
    D --> E[Phase 5: Frontend Web UI]
    E --> F[Phase 6: Verification & Polish]
```

---

## 📂 Phase 1: Environment & Project Setup

1. **Create Directory Structure:**
   Ensure the following directory structure is set up under the workspace:
   ```bash
   mkdir -p src/backend src/frontend models
   ```

2. **Initialize Python Virtual Environment:**
   Create a dedicated `.venv` in the workspace to manage Python dependencies cleanly:
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install --upgrade pip
   pip install huggingface_hub fastapi uvicorn requests jinja2
   ```

---

## 📥 Phase 2: Model Acquisition (Hugging Face Hub)

The 1-bit model is hosted on Hugging Face as `unsloth/GLM-5.2-GGUF` under the `UD-IQ1_S` directory. It is split into 6 parts (each ~49 GB except the first and last):
- `UD-IQ1_S/GLM-5.2-UD-IQ1_S-00001-of-00006.gguf` (~9.4 MB)
- `UD-IQ1_S/GLM-5.2-UD-IQ1_S-00002-of-00006.gguf` (~49.2 GB)
- `UD-IQ1_S/GLM-5.2-UD-IQ1_S-00003-of-00006.gguf` (~49.7 GB)
- `UD-IQ1_S/GLM-5.2-UD-IQ1_S-00004-of-00006.gguf` (~49.4 GB)
- `UD-IQ1_S/GLM-5.2-UD-IQ1_S-00005-of-00006.gguf` (~49.2 GB)
- `UD-IQ1_S/GLM-5.2-UD-IQ1_S-00006-of-00006.gguf` (~19.2 GB)
- **Total file size:** ~216.7 GB.

We will use a Python download script with huggingface_hub to download these files with parallel downloads and auto-resume capabilities:

```python
# src/backend/download_model.py
import os
from huggingface_hub import snapshot_download

model_id = "unsloth/GLM-5.2-GGUF"
local_dir = "./models/GLM-5.2-GGUF"

print(f"Starting download of GLM-5.2 1-bit GGUF splits from {model_id}...")
snapshot_download(
    repo_id=model_id,
    local_dir=local_dir,
    allow_patterns="UD-IQ1_S/*",
    max_workers=4
)
print(f"Download complete. Files saved to {local_dir}")
```

---

## 🛠️ Phase 3: Compile llama.cpp with CUDA Support

Since we have two high-end L40 GPUs, we must build `llama.cpp` with CUDA enabled. This allows offloading model layers to the GPU, dramatically accelerating inference.

1. **Clone the repository:**
   ```bash
   git clone --depth 1 https://github.com/ggml-org/llama.cpp.git third_party/llama.cpp
   ```

2. **Configure and Build:**
   ```bash
   cmake third_party/llama.cpp -B third_party/llama.cpp/build \
       -DBUILD_SHARED_LIBS=OFF \
       -DGGML_CUDA=ON \
       -DCMAKE_CUDA_COMPILER=/usr/bin/nvcc
       
   cmake --build third_party/llama.cpp/build --config Release -j$(nproc) --target llama-server llama-cli
   ```

3. **Verify CUDA availability:**
   Running `./third_party/llama.cpp/build/bin/llama-cli --help` should confirm CUDA devices are detected.

---

## 🚀 Phase 4: Serving GLM-5.2 via llama-server

We will run the compiled `llama-server` to host an OpenAI-compatible API.

### Offloading Strategy (2x L40 GPUs + CPU RAM):
- The model files total ~217 GB.
- Our total VRAM is 2 x 46 GB = 92 GB.
- We will offload as many layers to the GPUs as possible.
  - GLM-5.2 is a Mixture-of-Experts model. Offloading a subset of layers (e.g. attention, gates, or specific MoE expert layers) will allow GPU acceleration.
  - `llama-server` will automatically distribute layers across GPU 0 and GPU 1.
- We will run the server with KV cache quantization (`q4_1`) to save VRAM and support longer context lengths.

### Run Command:
```bash
./third_party/llama.cpp/build/bin/llama-server \
    --model models/GLM-5.2-GGUF/UD-IQ1_S/GLM-5.2-UD-IQ1_S-00001-of-00006.gguf \
    --host 0.0.0.0 \
    --port 8085 \
    --temp 1.0 \
    --top-p 0.95 \
    --min-p 0.01 \
    --cache-type-k q4_1 \
    --cache-type-v q4_1 \
    --ctx-size 8192 \
    --n-gpu-layers 12 \
    --reasoning on
```
> [!NOTE]
> We start with `--n-gpu-layers 12` and can adjust it upward dynamically based on observed VRAM usage. The remaining layers will seamlessly offload to the 503 GB CPU RAM.

---

## 🎨 Phase 5: Frontend Web UI Development

We will implement a responsive, modern web interface.

### Technology Stack:
- **Core:** HTML5 + Vanilla ES6 JavaScript (No bloated React or Next.js required for a clean, single-page demo).
- **Styling:** Premium Vanilla CSS featuring:
  - Dark mode aesthetic.
  - Glassmorphic panels with backdrop filters.
  - Dynamic micro-animations for message bubbles.
- **Serving:** A lightweight FastAPI server in `src/backend/main.py` that serves the static frontend and acts as a middleware to stream requests to `llama-server`.

### Key Features to Implement:
1. **Streaming Output:** Real-time token display using Server-Sent Events (SSE).
2. **Thinking Panel:** Custom parser for the `<thinking>` tag returned by GLM-5.2. The thinking process will be rendered in a collapsible, styled panel (matching modern AI interfaces) to separate logical reasoning from the final answer.
3. **Control Center:**
   - Sliders for Temperature and Top-P.
   - Dropdown for **Reasoning Effort** (Max, High, Disabled). If disabled, we pass `--chat-template-kwargs '{"enable_thinking":false}'`.
   - Context length parameter.
4. **Performance Monitor:** Displays tokens per second, prompt evaluation speed, and time-to-first-token (TTFT) using llama-server metrics.

---

## 🧪 Phase 6: Validation & Verification

1. **Direct CLI Smoke Test:**
   Run a short inference request directly using the compiled `llama-cli` to verify compilation and GPU loading:
   ```bash
   ./third_party/llama.cpp/build/bin/llama-cli \
       --model models/GLM-5.2-GGUF/UD-IQ1_S/GLM-5.2-UD-IQ1_S-00001-of-00006.gguf \
       --prompt "Explain quantum physics in one sentence." \
       --n-gpu-layers 12 \
       --temp 1.0 \
       -n 64
   ```

2. **VRAM and System RAM Monitoring:**
   Verify system metrics during active inference:
   ```bash
   # Monitor GPU usage
   watch -n 1 nvidia-smi
   
   # Monitor CPU RAM offload
   watch -n 1 free -h
   ```

3. **Web UI Launch:**
   Launch the FastAPI gateway and open the dashboard in a browser:
   ```bash
   python3 src/backend/main.py
   ```
