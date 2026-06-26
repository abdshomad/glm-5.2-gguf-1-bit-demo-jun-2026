# GLM-5.2 1-bit GGUF Local Demo

This repository hosts a local demo environment to run and serve the **GLM-5.2 1-bit GGUF** model from Unsloth (`unsloth/GLM-5.2-GGUF`) using GPU offloading on dual NVIDIA L40 GPUs and CPU RAM.

GLM-5.2 is Z.ai's Mixture-of-Experts (MoE) flagship model (744B total parameters, 40B active parameters) supporting a **1M context window** and advanced reasoning effort controls.

---

## 🛠️ Project Structure
- `plan/plan.md`: The approved implementation plan.
- `src/backend/download_model.py`: Parallel model downloader script.
- `src/backend/main.py`: FastAPI server that serves the static frontend and proxies/streams requests to `llama-server`.
- `src/frontend/`: The clean, responsive web interface (HTML/CSS/JS) supporting real-time streaming, collapsible reasoning widgets, and generation metrics.
- `autonomous-coding-agents/` (Git Submodule): References to advanced autonomous agent setups. See [AGENTS.md](AGENTS.md) for details.

---

## 💻 Hardware Configuration
Designed for:
- **System Memory:** 500+ GiB CPU RAM
- **GPU Acceleration:** Dual NVIDIA L40 (92 GiB combined VRAM)
- **CUDA Toolkit:** version 13.0 (with compiler `nvcc` at `/usr/bin/nvcc`)

---

## 🚀 Quick Start Guide

### 1. Set Up Environment & Install Dependencies
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install huggingface_hub fastapi uvicorn requests jinja2
```

### 2. Download the 1-bit GGUF Splits
The 1-bit model (`UD-IQ1_S`) is ~217 GB total and split into 6 files. Run the parallel downloader:
```bash
python3 src/backend/download_model.py UD-IQ1_S
```

### 3. Compile llama.cpp with CUDA Support
```bash
git clone --depth 1 https://github.com/ggml-org/llama.cpp.git third_party/llama.cpp
cmake third_party/llama.cpp -B third_party/llama.cpp/build \
    -DBUILD_SHARED_LIBS=OFF \
    -DGGML_CUDA=ON \
    -DCMAKE_CUDA_COMPILER=/usr/bin/nvcc
cmake --build third_party/llama.cpp/build --config Release -j$(nproc) --target llama-server llama-cli
```

### 4. Serve the GGUF Model via llama-server
Run `llama-server` with multi-GPU CUDA offloading, KV cache quantization (`q4_1`), and default reasoning settings:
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

### 5. Launch FastAPI Gateway & UI
In another terminal (in `.venv`):
```bash
python3 src/backend/main.py
```
Open `http://localhost:8000` in your web browser.