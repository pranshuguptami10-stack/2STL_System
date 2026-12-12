"""FastAPI entry point for mesh health and format conversion."""

from __future__ import annotations

import subprocess
import logging
import time
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, Literal

from fastapi import FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import StreamingResponse
from starlette.middleware.base import RequestResponseEndpoint

from processor import check_manifoldness, export_fbx, export_mesh, load_glb, process_for_printing, repair_mesh
from observability import configure_json_logging

configure_json_logging()
request_logger = logging.getLogger("mesh_worker.requests")

app = FastAPI(
    title="Image2Print Mesh Worker",
    version="0.1.0",
    description="Validate and export uploaded GLB meshes.",
)


@app.middleware("http")
async def log_request_result(request: Request, call_next: RequestResponseEndpoint) -> Response:
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        request_logger.exception(
            "http.request.failed",
            extra={"event": "http.request.failed", "method": request.method, "path": request.url.path},
        )
        raise
    request_logger.info(
        "http.request.completed",
        extra={
            "event": "http.request.completed",
            "method": request.method,
            "path": request.url.path,
            "status_code": response.status_code,
            "duration_ms": round((time.perf_counter() - started) * 1000, 2),
        },
    )
    return response

MAX_UPLOAD_BYTES = 50 * 1024 * 1024
EXPORT_MEDIA_TYPES = {"obj": "text/plain; charset=utf-8", "stl": "model/stl"}


@app.get("/health", tags=["operations"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "mesh-worker"}


@app.post("/inspect", tags=["mesh"])
async def inspect_uploaded_glb(
    file: Annotated[UploadFile, File(description="A GLB mesh to repair and inspect for printing")],
) -> dict[str, object]:
    """Return normalized dimensions and printability warnings for a GLB."""
    filename = file.filename or ""
    if Path(filename).suffix.lower() != ".glb":
        raise HTTPException(status_code=415, detail="Upload a .glb file.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="GLB uploads are limited to 50 MiB.")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded GLB is empty.")

    try:
        result = process_for_printing(load_glb(data))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {
        "dimensionsMm": result.dimensions_mm,
        "printabilityWarnings": result.printability_warnings,
        "polygonCount": len(result.mesh.faces),
        "watertight": check_manifoldness(result.mesh),
    }


@app.post("/export/fbx", tags=["mesh"])
async def export_uploaded_glb_as_fbx(
    file: Annotated[UploadFile, File(description="A GLB file to convert to FBX")],
) -> StreamingResponse:
    """Convert an uploaded GLB to an FBX with embedded textures via Blender."""
    filename = file.filename or ""
    if Path(filename).suffix.lower() != ".glb":
        raise HTTPException(status_code=415, detail="Upload a .glb file.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="GLB uploads are limited to 50 MiB.")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded GLB is empty.")

    try:
        with TemporaryDirectory(prefix="image2print-blender-") as temp_dir:
            input_path = Path(temp_dir) / "input.glb"
            output_path = Path(temp_dir) / "output.fbx"
            input_path.write_bytes(data)
            fbx_path = export_fbx(input_path, output_path)
            output = fbx_path.read_bytes()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail="Blender is not installed or is not available on PATH.") from exc
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(status_code=504, detail="Blender conversion timed out.") from exc
    except (RuntimeError, ValueError, OSError) as exc:
        raise HTTPException(status_code=422, detail=f"FBX conversion failed: {exc}") from exc

    return StreamingResponse(
        BytesIO(output),
        media_type="application/octet-stream",
        headers={"Content-Disposition": 'attachment; filename="model.fbx"'},
    )


@app.post("/export/{file_format}", tags=["mesh"])
async def export_uploaded_glb(
    file_format: Literal["obj", "stl"],
    file: Annotated[UploadFile, File(description="A GLB file to repair and export")],
) -> StreamingResponse:
    """Repair an uploaded GLB and return it as OBJ or STL."""
    filename = file.filename or ""
    if Path(filename).suffix.lower() != ".glb":
        raise HTTPException(status_code=415, detail="Upload a .glb file.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="GLB uploads are limited to 50 MiB.")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded GLB is empty.")

    try:
        mesh = repair_mesh(load_glb(data))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if not check_manifoldness(mesh):
        raise HTTPException(
            status_code=422,
            detail="The mesh is not watertight after hole repair and cannot be exported.",
        )

    try:
        output = export_mesh(mesh, file_format)
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=422, detail=f"Mesh export failed: {exc}") from exc

    return StreamingResponse(
        BytesIO(output),
        media_type=EXPORT_MEDIA_TYPES[file_format],
        headers={"Content-Disposition": f'attachment; filename="model.{file_format}"'},
    )
