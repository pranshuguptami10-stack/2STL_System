"""FastAPI entry point for mesh health and format conversion."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse

from processor import check_manifoldness, export_mesh, load_glb, repair_mesh

app = FastAPI(
    title="Image2Print Mesh Worker",
    version="0.1.0",
    description="Validate and export uploaded GLB meshes.",
)

MAX_UPLOAD_BYTES = 50 * 1024 * 1024
EXPORT_MEDIA_TYPES = {"obj": "text/plain; charset=utf-8", "stl": "model/stl"}


@app.get("/health", tags=["operations"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "mesh-worker"}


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
