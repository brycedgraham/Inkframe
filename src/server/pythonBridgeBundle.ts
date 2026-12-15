export interface PythonBridgeFile {
  filename: string;
  language: string;
  description: string;
  content: string;
}

export function getPythonBridgeFiles(): PythonBridgeFile[] {
  return [
    {
      filename: 'swarmui_mcp_server.py',
      language: 'python',
      description: 'Standalone FastMCP Python server exposing SwarmUI models, LoRAs, T2I parameters, and image generation tools.',
      content: `"""
Inkframe SwarmUI MCP Server (Python / FastMCP)
----------------------------------------------
Connects any MCP-compatible LLM client or local Inkframe studio directly to a
running SwarmUI server with full support for:
  - Session lifecycle (/API/GetNewSession)
  - Model & LoRA listing and keyword search (/API/ListModels)
  - Sampler, scheduler, CFG, and step discovery (/API/ListT2IParams)
  - Controlled image generation & seed iteration (/API/GenerateText2Image)
"""

from __future__ import annotations

import base64
import os
from typing import Any

import httpx
from mcp.server.fastmcp import FastMCP

SWARMUI_BASE_URL = os.environ.get("SWARMUI_BASE_URL", "http://127.0.0.1:7801").rstrip("/")
SWARMUI_API_KEY = os.environ.get("SWARMUI_API_KEY", "").strip()

mcp = FastMCP("inkframe-swarmui-mcp")
_session_cache: dict[str, str | None] = {"session_id": None}


def _headers() -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if SWARMUI_API_KEY:
        headers["Authorization"] = f"Bearer {SWARMUI_API_KEY}"
    return headers


async def _post_swarm(route: str, payload: dict[str, Any], timeout: float = 30.0) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=timeout) as client:
        res = await client.post(f"{SWARMUI_BASE_URL}/API/{route}", json=payload, headers=_headers())
        res.raise_for_status()
        return res.json()


async def _ensure_session(force_refresh: bool = False) -> str:
    if _session_cache["session_id"] and not force_refresh:
        return _session_cache["session_id"]  # type: ignore[return-value]
    data = await _post_swarm("GetNewSession", {}, timeout=10.0)
    session_id = data.get("session_id")
    if not session_id:
        raise RuntimeError(f"SwarmUI GetNewSession failed: {data}")
    _session_cache["session_id"] = session_id
    return session_id


@mcp.tool()
async def swarm_list_models(query: str = "", path: str = "", depth: int = 4) -> dict[str, Any]:
    """List or search Stable Diffusion / Flux checkpoint models installed in SwarmUI."""
    session_id = await _ensure_session()
    data = await _post_swarm(
        "ListModels",
        {
            "session_id": session_id,
            "path": path,
            "depth": depth,
            "subtype": "Stable-Diffusion",
            "sortBy": "Name",
            "sortReverse": False,
            "images": False,
        },
    )
    q = query.strip().lower()
    files = data.get("files", [])
    matched = [
        {
            "name": f.get("name"),
            "title": f.get("title") or f.get("name"),
            "architecture": f.get("architecture", "unknown"),
            "description": f.get("description", ""),
        }
        for f in files
        if not q
        or q in str(f.get("name", "")).lower()
        or q in str(f.get("title", "")).lower()
        or q in str(f.get("description", "")).lower()
    ]
    return {"count": len(matched), "models": matched}


@mcp.tool()
async def swarm_list_loras(query: str = "", path: str = "", depth: int = 4) -> dict[str, Any]:
    """List or search LoRA weights installed in SwarmUI along with trigger phrases."""
    session_id = await _ensure_session()
    data = await _post_swarm(
        "ListModels",
        {
            "session_id": session_id,
            "path": path,
            "depth": depth,
            "subtype": "LoRA",
            "sortBy": "Name",
            "sortReverse": False,
            "images": False,
        },
    )
    q = query.strip().lower()
    files = data.get("files", [])
    matched = [
        {
            "name": f.get("name"),
            "title": f.get("title") or f.get("name"),
            "architecture": f.get("architecture", "unknown"),
            "trigger_phrase": f.get("trigger_phrase", ""),
            "description": f.get("description", ""),
        }
        for f in files
        if not q
        or q in str(f.get("name", "")).lower()
        or q in str(f.get("title", "")).lower()
        or q in str(f.get("trigger_phrase", "")).lower()
        or q in str(f.get("description", "")).lower()
    ]
    return {"count": len(matched), "loras": matched}


@mcp.tool()
async def swarm_get_t2i_params() -> dict[str, Any]:
    """Fetch supported samplers, schedulers, CFG bounds, and step parameters from SwarmUI."""
    session_id = await _ensure_session()
    data = await _post_swarm("ListT2IParams", {"session_id": session_id})
    items = {item.get("id"): item for item in data.get("list", []) if isinstance(item, dict)}
    return {
        "samplers": items.get("sampler", {}).get("values", []),
        "schedulers": items.get("scheduler", {}).get("values", []),
        "steps": {
            "default": items.get("steps", {}).get("default", 24),
            "min": items.get("steps", {}).get("min", 1),
            "max": items.get("steps", {}).get("max", 100),
        },
        "cfgscale": {
            "default": items.get("cfgscale", {}).get("default", 6.5),
            "min": items.get("cfgscale", {}).get("min", 1.0),
            "max": items.get("cfgscale", {}).get("max", 20.0),
        },
    }


@mcp.tool()
async def swarm_generate_image(
    prompt: str,
    model: str = "Flux/flux1-dev-fp8",
    negative_prompt: str = "",
    loras: list[dict[str, Any]] | None = None,
    cfg_scale: float = 6.5,
    steps: int = 24,
    sampler: str = "euler",
    scheduler: str = "normal",
    width: int = 1024,
    height: int = 768,
    seed: int = -1,
    return_base64: bool = False,
) -> dict[str, Any]:
    """Generate an image via SwarmUI /API/GenerateText2Image with LoRA strengths, CFG, steps, and scheduler control."""
    session_id = await _ensure_session()
    payload: dict[str, Any] = {
        "session_id": session_id,
        "images": 1,
        "prompt": prompt,
        "negativeprompt": negative_prompt,
        "model": model,
        "width": max(256, min(2048, width)),
        "height": max(256, min(2048, height)),
        "steps": max(1, min(100, steps)),
        "cfgscale": max(1.0, min(20.0, cfg_scale)),
        "sampler": sampler,
        "scheduler": scheduler,
        "seed": seed,
    }
    if loras:
        payload["loras"] = [str(item["name"]) for item in loras if item.get("name")]
        payload["loraweights"] = [str(item.get("strength", 0.8)) for item in loras if item.get("name")]

    result = await _post_swarm("GenerateText2Image", payload, timeout=180.0)
    images = result.get("images", [])
    if not images:
        raise RuntimeError(f"SwarmUI returned no images: {result}")

    image_path = images[0]
    output: dict[str, Any] = {
        "image_path": image_path,
        "image_url": f"{SWARMUI_BASE_URL}/{image_path.lstrip('/')}",
        "model": model,
        "steps": steps,
        "cfg_scale": cfg_scale,
        "sampler": sampler,
        "scheduler": scheduler,
        "seed": seed,
        "loras": loras or [],
    }

    if return_base64:
        async with httpx.AsyncClient(timeout=30.0) as client:
            img_res = await client.get(output["image_url"], headers=_headers())
            img_res.raise_for_status()
            mime = img_res.headers.get("content-type", "image/png")
            b64 = base64.b64encode(img_res.content).decode("ascii")
            output["data_url"] = f"data:{mime};base64,{b64}"

    return output


if __name__ == "__main__":
    mcp.run()
`,
    },
    {
      filename: 'requirements.txt',
      language: 'text',
      description: 'Minimal Python dependencies for running the FastMCP SwarmUI bridge.',
      content: `mcp>=1.6.0
httpx>=0.28.0
`,
    },
    {
      filename: 'mcp_client_config.json',
      language: 'json',
      description: 'MCP server configuration snippet for connecting Claude Desktop, Cursor, or local OpenAI agents.',
      content: `{
  "mcpServers": {
    "inkframe-swarmui": {
      "command": "python",
      "args": ["swarmui_mcp_server.py"],
      "env": {
        "SWARMUI_BASE_URL": "http://127.0.0.1:7801",
        "SWARMUI_API_KEY": ""
      }
    }
  }
}
`,
    },
    {
      filename: 'README.md',
      language: 'markdown',
      description: 'Quick-start setup instructions for running the Python SwarmUI MCP bridge locally.',
      content: `# Inkframe Python SwarmUI MCP Bridge

Run this standalone FastMCP server alongside your local SwarmUI instance to expose model/LoRA discovery, T2I parameter introspection, and full-control image generation to any MCP client.

## 1. Install dependencies

\`\`\`bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
\`\`\`

## 2. Configure SwarmUI endpoint

\`\`\`bash
export SWARMUI_BASE_URL="http://127.0.0.1:7801"
# Optional if behind an authenticated reverse proxy:
export SWARMUI_API_KEY=""
\`\`\`

## 3. Run the MCP server

\`\`\`bash
python swarmui_mcp_server.py
\`\`\`

## 4. Connect to Inkframe Web Studio

To point the hosted Inkframe studio at your SwarmUI server directly, expose SwarmUI over HTTPS (for example via Cloudflare Tunnel or Tailscale Funnel) and set \`SWARMUI_BASE_URL\` in **Settings > Secrets**.
`,
    },
  ];
}
