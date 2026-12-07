import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useLoader, useThree } from '@react-three/fiber'
import { Grid, OrbitControls, PerspectiveCamera } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { AxesHelper, SRGBColorSpace, TextureLoader, type BufferGeometry } from 'three'

type CameraView = 'iso' | 'front' | 'back' | 'top' | 'side'

interface ModelViewerProps {
  geometry: BufferGeometry | null
  wireframe: boolean
  view: CameraView
  resetId: number
  textureUrl?: string
  maskUrl?: string
  textureSize?: { length: number; width: number; height: number }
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

function ViewerScene({ geometry, wireframe, view, resetId, textureUrl, maskUrl, textureSize }: ModelViewerProps) {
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
        <mesh geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color="#5969e8" roughness={0.48} metalness={0.08} wireframe={wireframe} flatShading />
        </mesh>
      )}
      {geometry && !wireframe && textureUrl && maskUrl && textureSize && (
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
  return (
    <Canvas shadows gl={{ antialias: true, preserveDrawingBuffer: true }}>
      <color attach="background" args={['#111319']} />
      <ViewerScene {...props} />
    </Canvas>
  )
}
