'use client'

import dynamic from 'next/dynamic'

const ModelCanvas = dynamic(() => import('./ModelCanvas'), {
  ssr: false,
  loading: () => (
    <div className="viewer-loading" role="status" aria-label="Loading 3D viewer">
      <span className="loading-ring" />
      <span>Preparing 3D workspace</span>
    </div>
  ),
})

export default function ViewerIsland({ modelUrl }: { modelUrl?: string }) {
  return <ModelCanvas modelUrl={modelUrl} />
}
