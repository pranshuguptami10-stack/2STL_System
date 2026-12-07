import { OrbitControls, Center } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useMemo } from 'react'
import { MeshStandardMaterial, Vector3, type BufferGeometry } from 'three'

export function ModelViewer({ geometry }: { geometry: BufferGeometry | null }) {
  const prepared = useMemo(() => {
    if (!geometry) return null
    const copy = geometry.clone()
    copy.computeBoundingBox()
    const size = copy.boundingBox!.getSize(new Vector3())
    return { geometry: copy, size }
  }, [geometry])
  const material = useMemo(() => new MeshStandardMaterial({ color: '#216bb4', roughness: 0.48, metalness: 0.04 }), [])
  return <div className="viewer">
    {!geometry && <div className="viewer-empty"><span className="cube">◇</span><strong>Your model preview</strong><span>Prepare a silhouette, approve it, then create a model.</span></div>}
    {prepared && <Canvas camera={{ position: [150, 130, 170], fov: 38 }}>
      <color attach="background" args={['#f8fafc']} />
      <ambientLight intensity={1.4} /><directionalLight position={[80, 100, 80]} intensity={2.2} />
      <Center><mesh geometry={prepared.geometry} material={material} /></Center>
      <gridHelper args={[Math.max(...prepared.size.toArray()) * 1.4, 14, '#cbd5e1', '#e6ebf0']} position={[0, -prepared.size.y / 2 - 0.1, 0]} />
      <OrbitControls makeDefault enableDamping />
    </Canvas>}
    {prepared && <span className="viewer-hint">Drag to rotate · Scroll to zoom</span>}
  </div>
}
