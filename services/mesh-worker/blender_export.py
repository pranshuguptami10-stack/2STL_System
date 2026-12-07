"""Import a GLB and export a self-contained FBX using Blender's bundled add-ons."""

from __future__ import annotations

import sys
from pathlib import Path

import bpy


def main() -> None:
    try:
        separator = sys.argv.index("--")
    except ValueError as exc:
        raise SystemExit("Expected arguments after '--': input.glb output.fbx") from exc

    arguments = sys.argv[separator + 1:]
    if len(arguments) != 2:
        raise SystemExit("Expected exactly two arguments after '--': input.glb output.fbx")

    source_path = Path(arguments[0]).resolve()
    output_path = Path(arguments[1]).resolve()
    if source_path.suffix.lower() != ".glb" or not source_path.is_file():
        raise SystemExit("Input must be an existing .glb file.")
    if output_path.suffix.lower() != ".fbx":
        raise SystemExit("Output path must end in .fbx.")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=str(source_path))

    mesh_objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not mesh_objects:
        raise SystemExit("The GLB contains no mesh objects.")

    # Pack image datablocks so the FBX exporter can embed the imported textures.
    bpy.ops.file.pack_all()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type in {"MESH", "ARMATURE", "EMPTY"}:
            obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objects[0]

    result = bpy.ops.export_scene.fbx(
        filepath=str(output_path),
        use_selection=True,
        object_types={"MESH", "ARMATURE", "EMPTY"},
        path_mode="COPY",
        embed_textures=True,
        use_mesh_modifiers=True,
        mesh_smooth_type="FACE",
        add_leaf_bones=False,
        bake_anim=False,
    )
    if "FINISHED" not in result or not output_path.is_file() or output_path.stat().st_size == 0:
        raise SystemExit("Blender failed to create a non-empty FBX file.")


if __name__ == "__main__":
    main()
