'use client'

import { Canvas } from '@react-three/fiber'
import { Environment, OrbitControls, Stage, useGLTF } from '@react-three/drei'
import { Suspense } from 'react'
import type { Group } from 'three'

function SceneModel({ modelUrl }: { modelUrl: string }) {
  const { scene } = useGLTF(modelUrl)
  return <primitive object={scene as Group} />
}

function SceneFallback() {
  return (
    <mesh castShadow receiveShadow>
      <dodecahedronGeometry args={[1, 1]} />
      <meshStandardMaterial color="#8b91ff" roughness={0.42} metalness={0.12} />
    </mesh>
  )
}

export default function ModelCanvas({ modelUrl }: { modelUrl?: string }) {
  const activeModelUrl = modelUrl || '/sample.glb'

  return (
    <Canvas
      className="model-canvas"
      camera={{ position: [4.5, 3.2, 5], fov: 42, near: 0.1, far: 100 }}
      dpr={[1, 1.6]}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      shadows
    >
      <color attach="background" args={['#111319']} />
      <ambientLight intensity={0.35} />
      <Environment preset="studio" />
      <Suspense fallback={<SceneFallback />}>
        <Stage key={activeModelUrl} adjustCamera intensity={0.8} shadows="contact">
          <SceneModel modelUrl={activeModelUrl} />
        </Stage>
      </Suspense>
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={2} maxDistance={12} />
    </Canvas>
  )
}

useGLTF.preload('/sample.glb')
