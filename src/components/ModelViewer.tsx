import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useLoader, useThree } from '@react-three/fiber'
import { Grid, Html, OrbitControls, PerspectiveCamera } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { AxesHelper, Box3, Box3Helper, DataTexture, RGBAFormat, SRGBColorSpace, TextureLoader, Vector3, type BufferGeometry } from 'three'
import { Box, Grid2X2, Layers2 } from 'lucide-react'

type CameraView = 'iso' | 'front' | 'back' | 'top' | 'side'

interface ModelViewerProps {
  geometry: BufferGeometry | null
  view: CameraView
  resetId: number
  triangleCount?: number
  watertight?: boolean
  textureUrl?: string
  maskUrl?: string
  textureSize?: { length: number; width: number; height: number }
  showDimensionOverlay?: boolean
}

function makeStudioMatcap() {
  const size = 128
  const pixels = new Uint8Array(size * size * 4)
  const light = new Float32Array([-0.42, 0.58, 0.70])
  const lightLength = Math.hypot(...light)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (x / (size - 1)) * 2 - 1
    const ny = 1 - (y / (size - 1)) * 2
    const radius = nx * nx + ny * ny
    const offset = (y * size + x) * 4
    if (radius > 1) { pixels[offset + 3] = 0; continue }
    const nz = Math.sqrt(1 - radius)
    const diffuse = Math.max(0, (nx * light[0] + ny * light[1] + nz * light[2]) / lightLength)
    const specular = Math.pow(Math.max(0, (nx * -0.35 + ny * 0.78 + nz * 0.52)), 20)
    const shade = Math.min(255, 92 + diffuse * 105 + specular * 58)
    pixels[offset] = shade
    pixels[offset + 1] = shade
    pixels[offset + 2] = shade
    pixels[offset + 3] = 255
  }
  const texture = new DataTexture(pixels, size, size, RGBAFormat)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

export default function ModelViewer(props: ModelViewerProps) {
  const [wireframe, setWireframe] = useState(false)
  const [clay, setClay] = useState(false)
  const [showBounds, setShowBounds] = useState(false)
  const [showDimensionOverlay, setShowDimensionOverlay] = useState(false)
  const matcap = useMemo(makeStudioMatcap, [])
  useEffect(() => () => matcap.dispose(), [matcap])
  const watertight = props.watertight

  // Compute bounding box size from geometry for dimension display and camera auto-fit
  const box = useMemo(() => {
    if (!props.geometry) return new Box3()
    props.geometry.computeBoundingBox()
    return props.geometry.boundingBox?.clone() ?? new Box3()
  }, [props.geometry])
  const size = useMemo(() => box.getSize(new Vector3()), [box])

  return (
    <>
      <Canvas shadows gl={{ antialias: true, preserveDrawingBuffer: true }}>
        <color attach="background" args={['#111319']} />
        <ViewerScene
          geometry={props.geometry}
          wireframe={wireframe}
          clay={clay}
          showBounds={showBounds}
          showDimensionOverlay={showDimensionOverlay}
          view={props.view}
          resetId={props.resetId}
          textureUrl={props.textureUrl}
          maskUrl={props.maskUrl}
          textureSize={props.textureSize}
          matcap={matcap}
        />
      </Canvas>
      <div className="viewer-floating-tools" aria-label="Model inspection tools">
        <button className={wireframe ? 'active' : ''} aria-pressed={wireframe} onClick={() => setWireframe((value) => !value)} title="Show triangle wireframe"><Grid2X2 size={14} /><span>Wireframe</span></button>
        <button className={clay ? 'active' : ''} aria-pressed={clay} onClick={() => setClay((value) => !value)} title="Use neutral studio clay material"><Layers2 size={14} /><span>Clay</span></button>
        <button className={showBounds ? 'active' : ''} aria-pressed={showBounds} onClick={() => setShowBounds((value) => !value)} title="Show bounding box dimensions"><Box size={14} /><span>Bounds</span></button>
        <button className={showDimensionOverlay ? 'active' : ''} aria-pressed={showDimensionOverlay} onClick={() => setShowDimensionOverlay((value) => !value)} title="Inspect detailed dimensions & model stats"><Box size={14} /><span>Stats</span></button>
        <div className="viewer-mesh-badge" role="status" title="Click for detailed stats" onClick={() => setShowDimensionOverlay(true)} style={{ cursor: 'pointer' }}>
          <b>{props.triangleCount?.toLocaleString() ?? '—'} polygons</b>
          <span className={watertight ? 'watertight' : ''}>{props.geometry ? (watertight ? 'Watertight' : 'Open mesh') : 'No mesh'}</span>
        </div>
      </div>
      {showBounds && props.geometry && <div className="viewer-bounds-summary">X × Y × Z · mm</div>}
      {showDimensionOverlay && props.geometry && (
        <div className="viewer-dimension-overlay" role="dialog" aria-modal="true">
          <div className="viewer-dimension-content">
            <h3>Model Dimensions & Statistics</h3>
            <div className="viewer-dimension-row">
              <span>Width (X): <b>{size.x.toFixed(2)} mm</b></span>
              <span>Depth (Y): <b>{size.y.toFixed(2)} mm</b></span>
            </div>
            <div className="viewer-dimension-row">
              <span>Height (Z): <b>{size.z.toFixed(2)} mm</b></span>
              <span>Est. Volume: <b>{(size.x * size.y * size.z * 0.75).toFixed(0)} mm³</b></span>
            </div>
            <div className="viewer-dimension-row">
              <span>Triangle Count: <b>{props.triangleCount?.toLocaleString() ?? '—'}</b></span>
              <span>Manifold Status: <b className={watertight ? 'watertight-text' : ''}>{watertight ? 'Watertight (Valid)' : 'Open / Non-manifold'}</b></span>
            </div>
            <button className="viewer-dimension-close" onClick={() => setShowDimensionOverlay(false)} aria-label="Close dimension overlay">Close</button>
          </div>
        </div>
      )}
    </>
  )
}

function BoundsOverlay({ geometry }: { geometry: BufferGeometry }) {
  const { box, helper, size } = useMemo(() => {
    geometry.computeBoundingBox()
    const box = geometry.boundingBox?.clone() ?? new Box3()
    const helper = new Box3Helper(box, '#aeb8ff')
    return { box, helper, size: box.getSize(new Vector3()) }
  }, [geometry])
  useEffect(() => () => { helper.geometry.dispose(); (helper.material as import('three').Material).dispose() }, [helper])
  const midX = (box.min.x + box.max.x) / 2
  const midY = (box.min.y + box.max.y) / 2
  const midZ = (box.min.z + box.max.z) / 2
  return <>
    <primitive object={helper} />
    <Html position={[midX, box.min.y - size.y * 0.08, box.min.z]} center distanceFactor={230}>
      <span className="bounds-axis-label">X {size.x.toFixed(1)} mm</span>
    </Html>
    <Html position={[box.min.x - size.x * 0.08, midY, box.min.z]} center distanceFactor={230}>
      <span className="bounds-axis-label">Y {size.y.toFixed(1)} mm</span>
    </Html>
    <Html position={[box.max.x, box.max.y, midZ]} center distanceFactor={230}>
      <span className="bounds-axis-label">Z {size.z.toFixed(1)} mm</span>
    </Html>
  </>
}

function ImageTextureOverlay({ textureUrl, maskUrl, size }: {
  textureUrl: string; maskUrl: string; size: { length: number; width: number; height: number }
}) {
  const [texture, mask] = useLoader(TextureLoader, [textureUrl, maskUrl])
  texture.colorSpace = SRGBColorSpace
  return (
    <mesh position={[0, 0, size.height / 2 + 0.02]} renderOrder={2}>
      <planeGeometry args={[size.length, size.width]} />
      <meshBasicMaterial map={texture} alphaMap={mask} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  )
}

function CameraPreset({ view, resetId }: { view: CameraView; resetId: number }) {
  const { camera } = useThree()
  useEffect(() => {
    const positions: Record<CameraView, [number, number, number]> = {
      iso: [190, -220, 180],
      front: [0, -280, 0],
      back: [0, 280, 0],
      top: [0, 0, 300],
      side: [280, 0, 0],
    }
    camera.position.set(...positions[view])
    camera.up.set(0, 0, 1)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
  }, [camera, resetId, view])
  return null
}

function ViewerScene({ geometry, wireframe, clay, showBounds, view, resetId, showDimensionOverlay, textureUrl, maskUrl, textureSize, matcap }: ModelViewerProps & { wireframe: boolean; clay: boolean; showBounds: boolean; matcap: DataTexture }) {
  const controls = useRef<OrbitControlsImpl>(null)
  const axes = useMemo(() => new AxesHelper(80), [])
  useEffect(() => () => {
    axes.dispose()
  }, [axes])
  useEffect(() => {
    if (controls.current && geometry) {
      const box = new Box3().setFromObject(geometry)
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      const maxDim = Math.max(size.x, size.y, size.z)
      controls.current.target.set(center.x, center.y, center.z)
      // Set distance based on bounding box size for optimal viewing
      controls.current.minDistance = Math.max(35, maxDim * 1.5)
      controls.current.maxDistance = Math.min(1200, maxDim * 8)
      controls.current.update()
    }
  }, [controls.current, geometry, resetId, view])

  return (
    <>
      <PerspectiveCamera makeDefault position={[190, -220, 180]} fov={42} near={0.1} far={3000} />
      <CameraPreset view={view} resetId={resetId} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[120, -100, 220]} intensity={3.1} />
      <directionalLight position={[-120, 90, 100]} intensity={1.2} />
      {geometry && (
        <>
          <mesh geometry={geometry} castShadow receiveShadow>
            {clay
              ? <meshMatcapMaterial matcap={matcap} color="#e2e0da" flatShading />
              : <meshStandardMaterial color="#5969e8" roughness={0.48} metalness={0.08} flatShading />}
          </mesh>
          {wireframe && <mesh geometry={geometry} renderOrder={2}>
            <meshBasicMaterial color="#171923" wireframe transparent opacity={0.78} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>}
          {showBounds && <BoundsOverlay geometry={geometry} />}
        </>
      )}
      {geometry && !wireframe && !clay && textureUrl && maskUrl && textureSize && (
        <ImageTextureOverlay textureUrl={textureUrl} maskUrl={maskUrl} size={textureSize} />
      )}
      <Grid
        args={[600, 600]}
        cellSize={10}
        cellThickness={0.45}
        cellColor="#343744"
        sectionSize={50}
        sectionThickness={0.8}
        sectionColor="#45495a"
        infiniteGrid
        fadeDistance={700}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <primitive object={axes} />
      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} minDistance={35} maxDistance={1200} />
    </>
  )
}