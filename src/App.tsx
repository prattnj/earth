import { Cartesian3, Rectangle, Viewer } from 'cesium'
import { useCallback, useRef, useState } from 'react'
import Globe from './components/Globe'
import Hud from './components/Hud'
import LayerPanel from './components/LayerPanel'
import ParcelInspector from './components/ParcelInspector'
import SearchBar, { type SearchResult } from './components/SearchBar'
import { ionToken } from './config'
import type { CameraControls } from './lib/cameraControls'
import type { BaseLayerId, OverlayId, OverlayState } from './lib/layers'

export default function App() {
  const viewerRef = useRef<Viewer | null>(null)
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [controls, setControls] = useState<CameraControls | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [baseLayer, setBaseLayer] = useState<BaseLayerId>('satellite')
  const [overlays, setOverlays] = useState<Record<OverlayId, OverlayState>>({
    ownership: { enabled: false, opacity: 0.6 },
    trails: { enabled: false, opacity: 1 },
    parcels: { enabled: false, opacity: 1 },
    labels: { enabled: true, opacity: 1 },
  })

  const handleViewerReady = useCallback((viewer: Viewer, controls: CameraControls) => {
    viewerRef.current = viewer
    setViewer(viewer)
    setControls(controls)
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
    <div className="flex h-full w-full text-[13px] text-ink">
      {panelOpen && (
        <aside className="z-10 flex h-full w-64 shrink-0 flex-col overflow-y-auto border-r border-black bg-panel">
          <header className="flex items-center justify-between py-2 pl-3 pr-2">
            <h1 className="text-[15px] font-semibold">Earth</h1>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="cursor-pointer px-1 text-xs text-dim hover:text-ink"
            >
              Hide
            </button>
          </header>
          <div className="px-3 pb-3">
            <SearchBar onSelect={handleSearchSelect} />
          </div>
          <LayerPanel
            baseLayer={baseLayer}
            onBaseLayerChange={setBaseLayer}
            overlays={overlays}
            onOverlayChange={handleOverlayChange}
          />
          {!ionToken && (
            <p className="mt-auto border-t border-line px-3 py-2 text-xs text-dim">
              3D terrain is off because CESIUM_ION_TOKEN isn’t set.
            </p>
          )}
        </aside>
      )}

      {/* Globe */}
      <main className="relative h-full min-w-0 flex-1">
        <Globe
          baseLayer={baseLayer}
          overlays={overlays}
          onReady={handleViewerReady}
        />
        {!panelOpen && (
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            className="absolute left-3 top-3 z-10 cursor-pointer rounded-xs border border-black bg-panel px-2.5 py-1.5 hover:bg-raised"
          >
            Layers
          </button>
        )}
        {viewer && controls && (
          <Hud
            viewer={viewer}
            onResetNorth={controls.resetNorth}
            onResetTilt={controls.resetTilt}
          />
        )}
        {viewer && overlays.parcels.enabled && <ParcelInspector viewer={viewer} />}
      </main>
    </div>
  )
}
