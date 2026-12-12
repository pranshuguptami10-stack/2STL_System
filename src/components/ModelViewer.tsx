import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useLoader, useThree } from '@react-three/fiber'
import { Grid, Html, OrbitControls, PerspectiveCamera } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { AxesHelper, Box3, Box3Helper, DataTexture, DoubleSide, RGBAFormat, SRGBColorSpace, TextureLoader, Vector3, type BufferGeometry } from 'three'
import { Box, Grid2X2, Layers2, ShieldAlert } from 'lucide-react'
import {
  createDiagnosticOverlayGeometry,
  validateMesh,
  type MeshValidation,
} from '../features/modeling/geometry'

type CameraView = 'iso' | 'front' | 'back' | 'top' | 'side'

interface ModelViewerProps {
  geometry: BufferGeometry | null
  view: CameraView
  resetId: number
  triangleCount?: number
  watertight?: boolean
  validation?: MeshValidation
  textureUrl?: string
  maskUrl?: string
  textureSize?: { length: number; width: number; height: number }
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

function DiagnosticOverlay({ geometry, validation }: {
  geometry: BufferGeometry
  validation: MeshValidation
}) {
  const overlayGeometry = useMemo(() => createDiagnosticOverlayGeometry(
    geometry,
    validation.faceIssues?.map(({ faceIndex }) => faceIndex) ?? [],
  ), [geometry, validation])
  useEffect(() => () => overlayGeometry?.dispose(), [overlayGeometry])
  if (!overlayGeometry) return null
  return (
    <mesh geometry={overlayGeometry} renderOrder={3}>
      <meshBasicMaterial
        color="#ff4c63"
        side={DoubleSide}
        transparent
        opacity={0.72}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-2}
      />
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

function getAttributeVersion(attribute: { version?: number; data?: { version: number } } | null | undefined) {
  return attribute?.version ?? attribute?.data?.version
}

function summarizeValidation(validation: MeshValidation) {
  if (validation.valid) {
    return `Valid · ${validation.connectedShells} shell${validation.connectedShells === 1 ? '' : 's'}`
  }
  const issues = [
    [validation.boundaryEdges, 'boundary edge'],
    [validation.nonManifoldEdges, 'non-manifold edge'],
    [validation.duplicateFaces, 'duplicate face'],
    [validation.degenerateTriangles, 'degenerate face'],
    [validation.inconsistentEdges, 'winding issue'],
    [validation.nonManifoldVertices, 'non-manifold vertex'],
    [validation.selfIntersections, 'intersection'],
    [validation.shellVolumes?.filter(({ orientation }) => orientation === 'inward').length ?? 0, 'inward shell'],
    [validation.shellVolumes?.filter(({ orientation }) => orientation === 'zero').length ?? 0, 'zero-volume shell'],
    [validation.invalidCoordinates ?? 0, 'invalid coordinate'],
    [validation.invalidIndices ?? 0, 'invalid index'],
  ].filter(([count]) => Number(count) > 0)
    .map(([count, label]) => `${count} ${label}${Number(count) === 1 ? '' : 's'}`)
  const summary = issues.slice(0, 2).join(', ')
  const remaining = issues.length - 2
  return `Invalid · ${summary || validation.errors[0] || 'mesh check failed'}${remaining > 0 ? ` +${remaining} more` : ''}`
}

function ViewerScene({ geometry, validation, wireframe, clay, showBounds, showDiagnostics, view, resetId, textureUrl, maskUrl, textureSize, matcap }: ModelViewerProps & { wireframe: boolean; clay: boolean; showBounds: boolean; showDiagnostics: boolean; matcap: DataTexture }) {
  const controls = useRef<OrbitControlsImpl>(null)
  const axes = useMemo(() => new AxesHelper(80), [])
  useEffect(() => () => {
    axes.dispose()
  }, [axes])
  useEffect(() => {
    if (controls.current) {
      controls.current.target.set(0, 0, 0)
      controls.current.update()
    }
  }, [resetId, view])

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
          {showDiagnostics && validation && <DiagnosticOverlay geometry={geometry} validation={validation} />}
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

export default function ModelViewer(props: ModelViewerProps) {
  const [wireframe, setWireframe] = useState(false)
  const [clay, setClay] = useState(false)
  const [showBounds, setShowBounds] = useState(false)
  const [showDiagnostics, setShowDiagnostics] = useState(false)
  const matcap = useMemo(makeStudioMatcap, [])
  useEffect(() => () => matcap.dispose(), [matcap])
  const positionVersion = getAttributeVersion(props.geometry?.getAttribute('position'))
  const indexVersion = getAttributeVersion(props.geometry?.getIndex()) ?? null
  const validation = useMemo(() => {
    if (!props.geometry) return undefined
    if (props.validation?.sourceGeometry === props.geometry &&
      props.validation.sourcePositionVersion === positionVersion &&
      props.validation.sourceIndexVersion === indexVersion) return props.validation
    return validateMesh(props.geometry)
  }, [props.geometry, props.validation, positionVersion, indexVersion])
  const diagnosticFaceCount = validation?.faceIssues?.length ?? 0
  useEffect(() => setShowDiagnostics(false), [props.geometry, validation])
  return (
    <>
      <Canvas shadows gl={{ antialias: true, preserveDrawingBuffer: true }}>
        <color attach="background" args={['#111319']} />
        <ViewerScene {...props} validation={validation} wireframe={wireframe} clay={clay} showBounds={showBounds} showDiagnostics={showDiagnostics} matcap={matcap} />
      </Canvas>
      <div className="viewer-floating-tools" aria-label="Model inspection tools">
        <button className={wireframe ? 'active' : ''} aria-pressed={wireframe} onClick={() => setWireframe((value) => !value)} title="Show triangle wireframe"><Grid2X2 size={14} /><span>Wireframe</span></button>
        <button className={clay ? 'active' : ''} aria-pressed={clay} onClick={() => setClay((value) => !value)} title="Use neutral studio clay material"><Layers2 size={14} /><span>Clay</span></button>
        <button className={showBounds ? 'active' : ''} aria-pressed={showBounds} onClick={() => setShowBounds((value) => !value)} title="Show bounding box dimensions"><Box size={14} /><span>Bounds</span></button>
        <button className={showDiagnostics ? 'active' : ''} aria-pressed={showDiagnostics} disabled={!diagnosticFaceCount} onClick={() => setShowDiagnostics((value) => !value)} title={diagnosticFaceCount ? 'Toggle non-mutating face diagnostic overlay' : 'No current face diagnostics available'}><ShieldAlert size={14} /><span>{showDiagnostics ? 'Clear issues' : 'Highlight issues'}</span></button>
        <div className="viewer-mesh-badge" role="status" title={validation?.errors.join(' ') ?? (props.geometry ? 'Validation data is missing or stale.' : 'No model is loaded.')}>
          <b>{props.triangleCount?.toLocaleString() ?? '—'} polygons</b>
          <span className={validation?.valid ? 'watertight' : ''}>
            {!props.geometry ? 'No mesh' : !validation ? 'Validation unavailable' : summarizeValidation(validation)}
          </span>
        </div>
      </div>
      {showBounds && props.geometry && <div className="viewer-bounds-summary">X × Y × Z · mm</div>}
    </>
  )
}
