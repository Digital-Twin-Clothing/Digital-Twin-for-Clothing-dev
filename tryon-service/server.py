"""
Standalone FastAPI server for the 3D garment catalog, deformation/collision
engine, ML1 reconstruction wrapper, and static GLB assets.

Run:
  uvicorn server:app --reload --port 8000
"""

import os
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend_tryon.api_router import router as tryon_router

ROOT = Path(__file__).resolve().parent
CATALOG_STATIC = ROOT / "catalog"
FITTED_STATIC = ROOT / "fitted_outputs"
FITTED_STATIC.mkdir(parents=True, exist_ok=True)

_default_origins = "http://localhost:3000,http://127.0.0.1:3000"
_cors_origins = [
    o.strip()
    for o in os.environ.get("TRYON_CORS_ORIGINS", _default_origins).split(",")
    if o.strip()
]

app = FastAPI(title="Digital Twin Clothing — 3D Garment & Try-On Service", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)
app.include_router(tryon_router)
app.mount("/static/catalog", StaticFiles(directory=str(CATALOG_STATIC)), name="static-catalog")
app.mount("/static/fitted_outputs", StaticFiles(directory=str(FITTED_STATIC)), name="static-fitted")


@app.get("/health")
def health():
    return {"status": "ok", "service": "digital-twin-3d-tryon"}
