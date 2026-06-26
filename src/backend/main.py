# src/backend/main.py
import os
import httpx
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import List, Dict, Any, Optional

app = FastAPI(title="GLM-5.2 1-bit GGUF Local Demo")

# Configure backend llama-server URL
LLAMA_SERVER_URL = os.environ.get("LLAMA_SERVER_URL", "http://localhost:8085")

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    temperature: Optional[float] = 1.0
    top_p: Optional[float] = 0.95
    reasoning_effort: Optional[str] = "high"  # "high", "max", "disabled"
    max_tokens: Optional[int] = 2048

# Serve frontend static files
frontend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "../frontend"))
os.makedirs(frontend_dir, exist_ok=True)

@app.post("/api/chat")
async def chat_endpoint(request: ChatRequest):
    """
    Proxy endpoint that takes chat requests, formats them,
    and forwards to the llama.cpp server OpenAI endpoint.
    """
    # Build payload for llama-server
    payload = {
        "messages": [msg.dict() for msg in request.messages],
        "temperature": request.temperature,
        "top_p": request.top_p,
        "max_tokens": request.max_tokens,
        "stream": True
    }
    
    # Customize template kwargs or parameters for thinking based on reasoning_effort
    chat_template_kwargs = {}
    if request.reasoning_effort == "disabled":
        chat_template_kwargs["enable_thinking"] = False
    else:
        chat_template_kwargs["enable_thinking"] = True
        chat_template_kwargs["reasoning_effort"] = request.reasoning_effort
        
    payload["chat_template_kwargs"] = chat_template_kwargs
    
    # Also support standard llama.cpp reasoning options if available
    if request.reasoning_effort == "disabled":
        payload["reasoning"] = False
    else:
        payload["reasoning"] = True

    async def event_generator():
        async with httpx.AsyncClient(timeout=120.0) as client:
            try:
                async with client.stream(
                    "POST",
                    f"{LLAMA_SERVER_URL}/v1/chat/completions",
                    json=payload
                ) as response:
                    if response.status_code != 200:
                        yield f"data: [ERROR] llama-server returned status {response.status_code}\n\n"
                        return
                    
                    async for chunk in response.aiter_bytes():
                        yield chunk
            except httpx.RequestError as exc:
                yield f"data: [ERROR] Failed to connect to llama-server: {exc}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")

@app.get("/api/health")
async def health_check():
    """
    Check if the llama-server is running and reachable.
    """
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(f"{LLAMA_SERVER_URL}/health", timeout=2.0)
            return {
                "status": "healthy",
                "llama_server": "connected",
                "llama_server_status": response.json()
            }
        except Exception as e:
            return {
                "status": "degraded",
                "llama_server": "disconnected",
                "error": str(e)
            }

# Fallback serving index.html for single-page app frontend routes
@app.get("/")
async def serve_index():
    index_path = os.path.join(frontend_dir, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return {"message": "Frontend files not created yet. Please create index.html in src/frontend."}

# Mount static directory for JS and CSS files
app.mount("/", StaticFiles(directory=frontend_dir), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
