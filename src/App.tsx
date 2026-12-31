import { Cartesian3, Rectangle, Viewer } from 'cesium'
import { useCallback, useRef, useState } from 'react'
import Globe from './components/Globe'
import Hud from './components/Hud'
import LayerPanel from './components/LayerPanel'
import SearchBar, { type SearchResult } from './components/SearchBar'
import { ionToken } from './config'
import type { BaseLayerId, OverlayId, OverlayState } from './lib/layers'

export default function App() {
  const viewerRef = useRef<Viewer | null>(null)
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [baseLayer, setBaseLayer] = useState<BaseLayerId>('satellite')
  const [overlays, setOverlays] = useState<Record<OverlayId, OverlayState>>({
    ownership: { enabled: false, opacity: 0.6 },
    trails: { enabled: false, opacity: 1 },
    labels: { enabled: true, opacity: 1 },
  })

  const handleViewerReady = useCallback((viewer: Viewer) => {
    viewerRef.current = viewer
    setViewer(viewer)
  }, [])

  const handleOverlayChange = useCallback((id: OverlayId, state: OverlayState) => {
    setOverlays((prev) => ({ ...prev, [id]: state }))
  }, [])

  const handleSearchSelect = useCallback((result: SearchResult) => {
    const viewer = viewerRef.current
    if (!viewer) return
    if (result.boundingBox) {
      const [south, north, west, east] = result.boundingBox
      viewer.camera.flyTo({
        destination: Rectangle.fromDegrees(west, south, east, north),
        duration: 2.5,
      })
    } else {
      viewer.camera.flyTo({
        destination: Cartesian3.fromDegrees(result.lon, result.lat, 15000),
        duration: 2.5,
      })
    }
  }, [])

  return (
    <div className="flex h-full w-full bg-zinc-950 text-zinc-100">
      {/* Left pane */}
      <aside
        className={`relative z-10 flex h-full flex-col border-r border-zinc-800 bg-zinc-900/95 backdrop-blur transition-all duration-200 ${
          panelOpen ? 'w-72' : 'w-0'
        }`}
      >
        {panelOpen && (
          <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
            <header>
              <h1 className="text-lg font-bold tracking-tight text-emerald-400">
                🌍 Earth
              </h1>
              <p className="text-[11px] text-zinc-500">
                Personal Google Earth + onX
              </p>
            </header>
            <SearchBar onSelect={handleSearchSelect} />
            <LayerPanel
              baseLayer={baseLayer}
              onBaseLayerChange={setBaseLayer}
              overlays={overlays}
              onOverlayChange={handleOverlayChange}
            />
            {!ionToken && (
              <p className="mt-auto rounded-lg border border-amber-700/50 bg-amber-900/20 p-2 text-[11px] leading-snug text-amber-400">
                No Cesium Ion token set — using fallback imagery without 3D
                terrain. Set CESIUM_ION_TOKEN to enable world terrain.
              </p>
            )}
          </div>
        )}
        {/* Collapse toggle */}
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          className="absolute -right-6 top-1/2 z-20 flex h-12 w-6 -translate-y-1/2 items-center justify-center rounded-r-md border border-l-0 border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-100"
          title={panelOpen ? 'Hide panel' : 'Show panel'}
        >
          {panelOpen ? '‹' : '›'}
        </button>
      </aside>

      {/* Globe */}
      <main className="relative h-full flex-1">
        <Globe
          baseLayer={baseLayer}
          overlays={overlays}
          onReady={handleViewerReady}
        />
        {viewer && <Hud viewer={viewer} />}
      </main>
    </div>
  )
}
