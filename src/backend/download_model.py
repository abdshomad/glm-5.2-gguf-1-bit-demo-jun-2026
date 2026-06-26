# src/backend/download_model.py
import os
import sys
from huggingface_hub import snapshot_download

def main():
    model_id = "unsloth/GLM-5.2-GGUF"
    local_dir = "./models/GLM-5.2-GGUF"
    quant_type = "UD-IQ1_S"
    
    if len(sys.argv) > 1:
        quant_type = sys.argv[1]
        
    print(f"Starting download of GLM-5.2 GGUF splits for '{quant_type}' from {model_id}...")
    
    try:
        snapshot_download(
            repo_id=model_id,
            local_dir=local_dir,
            allow_patterns=f"{quant_type}/*",
            max_workers=4,
            resume_download=True
        )
        print(f"\nDownload complete! Files saved to: {os.path.abspath(local_dir)}/{quant_type}")
    except Exception as e:
        print(f"\nError downloading model: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
