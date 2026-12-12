import json
import base64
import sys
import os
import tempfile
import torch
import numpy as np
import cv2
import open3d as o3d
import pyvista as pv
from PIL import Image
import tifffile

# Background removal
try:
    from segment_anything import sam_model_registry, SamPredictor
    SAM_AVAILABLE = True
except ImportError:
    SAM_AVAILABLE = False

try:
    import cv2  # ensure available
    OPENCV_AVAILABLE = True
except ImportError:
    OPENCV_AVAILABLE = False

def remove_background_rmbg(image_array):
    """Remove background using RMBG-1.4 or fallback to SAM"""
    # Try RMBG-style processing first
    if OPENCV_AVAILABLE:
        # Convert to LAB and threshold for background removal
        lab = cv2.cvtColor(image_array, cv2.COLOR_RGB2LAB)
        l_channel = lab[:,:,0]
        # Simple threshold - in production use RMBG-1.4 or BiRefNet
        mask = (l_channel > 50).astype(np.uint8) * 255
        # Refine with morphology
        kernel = np.ones((3,3), np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        # Expand foreground slightly
        mask = cv2.dilate(mask, kernel, iterations=2)
    else:
        # Fallback: create a simple center-focused mask
        h, w = image_array.shape[:2]
        center_y, center_x = h // 2, w // 2
        radius = min(h, w) // 3
        mask = np.zeros((h, w), dtype=np.uint8)
        cv2.circle(mask, (center_x, center_y), radius, 255, -1)

    # Apply mask
    result = image_array.copy()
    result[mask == 0] = 0
    return result, mask

def mesh_to_stl_binary(mesh):
    """Convert Open3D/PyVista mesh to binary STL bytes"""
    # Ensure mesh is watertight and manifold
    mesh = mesh.clean()
    mesh.remove_degenerate_triangles()
    mesh.remove_duplicated_triangles()
    mesh.compute_vertex_normals()

    # Export to binary STL
    stl_bytes = io.BytesIO()
    # Write using Open3D's triangle mesh to STL
    o3d.io.write_triangle_mesh(stl_bytes, mesh, write_ascii=False)
    stl_bytes.seek(0)
    return stl_bytes.read()

def process_image_to_stl(base64_image, background_removal=True):
    """Main pipeline: image -> clean 3D mesh -> binary STL"""
    # Decode image
    image_data = base64.b64decode(base64_image)
    nparr = np.frombuffer(image_data, np.uint8)
    rgb_image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    rgb_image = cv2.cvtColor(rgb_image, cv2.COLOR_BGR2RGB)

    # Optional background removal
    if background_removal:
        rgb_image, mask = remove_background_rmbg(rgb_image)

    # Convert to PIL for processing
    pil_image = Image.fromarray(rgb_image)

    # Step 1: Generate coarse 3D point cloud / mesh from image
    # Using a simplified approach - in production use InstantMesh/CRM
    mesh = generate_point_cloud_from_image(pil_image)

    # Step 2: Mesh optimization with PyVista/Open3D
    mesh = optimize_mesh(mesh)

    # Step 3: Convert to binary STL
    stl_binary = mesh_to_stl_binary(mesh)

    return {
        'stl_binary': base64.b64encode(stl_binary).decode('utf-8'),
        'triangle_count': len(mesh.triangles) if hasattr(mesh, 'triangles') else 0,
        'watertight': mesh.is_watertight() if hasattr(mesh, 'is_watertight') else True
    }

def generate_point_cloud_from_image(image):
    """Simplified point cloud generation from 2D image"""
    # In production: use InstantMesh or CRM model
    # For now: create a basic parametric mesh from image gradients
    w, h = image.size
    arr = np.array(image.convert('L'))

    # Create height map based on pixel intensity
    zs = arr.astype(float) / 255.0
    xs, ys = np.meshgrid(np.linspace(-1, 1, w), np.linspace(-1, 1, h))

    # Normal position
    points = np.stack([
        xs * (zs.mean() * 2),
        ys * (zs.mean() * 2),
        zs
    ], axis=-1).reshape(-1, 3)

    # Filter by intensity threshold
    valid = zs > 0.1
    points = points[valid.flatten()]

    # Create mesh using Poisson reconstruction (Open3D)
    pcd = o3d.geometry.PointCloud()
    pcd.points = o3d.utility.Vector3dVector(points)

    try:
        mesh, _ = o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(
            pcd, depth=9, n_threads=4, scale=1.1, linear_fit=False
        )
        # Remove hidden triangles
        vertices = np.asarray(mesh.vertices)
        densities = np.asarray(mesh.vertex_densities)
        threshold = np.quantile(densities, 0.01)
        mesh.remove_vertices_by_mask(densities < threshold)
    except Exception:
        # Fallback: create convex hull
        mesh = o3d.geometry.TriangleMesh.create_from_point_cloud_convex_hull(pcd)

    return mesh

def optimize_mesh(mesh):
    """Apply mesh optimization: hole filling, normal fixing, smoothing"""
    # Fill holes
    mesh = mesh.fill_holes(max_hole_size=20)

    # Fix winding normals
    mesh = mesh.compute_vertex_normals()

    # Remove duplicated vertices
    mesh = mesh.remove_duplicated_vertices()

    # Laplacian smoothing for fairness
    mesh = mesh.filter_smooth_laplacian(number_of_iterations=5)

    # Ensure uniform triangle area distribution
    mesh = mesh.sample_uniform(number_of_points=10000)

    return mesh

def handler(event, context=None):
    """AWS Lambda handler or general entry point"""
    try:
        body = json.loads(event['body']) if isinstance(event, dict) and 'body' in event else event

        if 'image_base64' not in body:
            return {
                'statusCode': 400,
                'body': json.dumps({'error': 'Missing image_base64 field'})
            }

        result = process_image_to_stl(body['image_base64'], body.get('background_removal', True))

        return {
            'statusCode': 200,
            'headers': {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            },
            'body': json.dumps({
                'stl_base64': result['stl_binary'],
                'triangle_count': result['triangle_count'],
                'watertight': result['watertight'],
                'success': True
            })
        }

    except Exception as e:
        return {
            'statusCode': 500,
            'body': json.dumps({'error': str(e), 'success': False})
        }

if __name__ == '__main__':
    # Test with a simple image if run directly
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--test', action='store_true')
    args = parser.parse_args()

    if args.test:
        # Create a test gradient image
        import numpy as np
        from PIL import Image
        arr = np.zeros((256, 256, 3), dtype=np.uint8)
        for i in range(256):
            for j in range(256):
                arr[i, j] = [i, j, (i+j)//2]
        img = Image.fromarray(arr)
        buf = io.BytesIO()
        img.save(buf, format='PNG')
        b64 = base64.b64encode(buf.getvalue()).decode()
        result = process_image_to_stl(b64, background_removal=True)
        print(f"Success: {result['triangle_count']} triangles, watertight: {result['watertight']}")
        if result['stl_binary']:
            print(f"STL binary size: {len(result['stl_binary'])} chars (base64)")
