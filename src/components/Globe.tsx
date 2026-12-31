import {
  CameraEventType,
  Cartesian3,
  Ion,
  ImageryLayer,
  KeyboardEventModifier,
  Math as CesiumMath,
  Terrain,
  Viewer,
} from 'cesium'
import { useEffect, useRef } from 'react'
import { ionToken } from '../config'
import {
  createBaseProvider,
  createOverlayProvider,
  type BaseLayerId,
  type OverlayId,
  type OverlayState,
} from '../lib/layers'

interface GlobeProps {
  baseLayer: BaseLayerId
  overlays: Record<OverlayId, OverlayState>
  onReady: (viewer: Viewer) => void
}

// Overlay stacking order (bottom to top)
const OVERLAY_ORDER: OverlayId[] = ['ownership', 'trails', 'labels']

export default function Globe({ baseLayer, overlays, onReady }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<Viewer | null>(null)
  const baseLayerRef = useRef<ImageryLayer | null>(null)
  const overlayLayersRef = useRef<Partial<Record<OverlayId, ImageryLayer>>>({})

  // Viewer lifecycle
  useEffect(() => {
    if (!containerRef.current) return
    if (ionToken) Ion.defaultAccessToken = ionToken

    const viewer = new Viewer(containerRef.current, {
      animation: false,
      baseLayerPicker: false,
      baseLayer: false,
      fullscreenButton: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      navigationHelpButton: false,
      sceneModePicker: false,
      selectionIndicator: false,
      timeline: false,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      ...(ionToken ? { terrain: Terrain.fromWorldTerrain() } : {}),
    })

    viewer.scene.globe.enableLighting = false
    viewer.scene.screenSpaceCameraController.enableCollisionDetection = true


    // Google Earth-style controls:
    //   left drag = pan, wheel = zoom,
    //   shift/ctrl + left drag (or right/middle drag) = orbit (rotate + tilt)
    //   around the point under the cursor
    const controller = viewer.scene.screenSpaceCameraController
    controller.zoomEventTypes = [CameraEventType.WHEEL, CameraEventType.PINCH]
    controller.minimumZoomDistance = 80
    controller.tiltEventTypes = [
      CameraEventType.RIGHT_DRAG,
      CameraEventType.MIDDLE_DRAG,
      CameraEventType.PINCH,
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.SHIFT },
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.CTRL },
    ]

    // Keep the ground at the bottom: allow yaw (heading) and pitch only,
    // cancel any camera roll the orbit interaction introduces. Also keep the
    // camera a minimum height above the terrain so tilting toward the ground
    // stops instead of clipping through it (Google Earth behavior).
    const MIN_HEIGHT_ABOVE_TERRAIN = 80
    viewer.scene.preUpdate.addEventListener(() => {
      const camera = viewer.camera
      if (Math.abs(camera.roll) > 1e-6) {
        camera.setView({
          orientation: { heading: camera.heading, pitch: camera.pitch, roll: 0 },
        })
      }
      const carto = camera.positionCartographic
      const terrainHeight = viewer.scene.globe.getHeight(carto) ?? 0
      const minHeight = terrainHeight + MIN_HEIGHT_ABOVE_TERRAIN
      if (carto.height < minHeight) {
        camera.setView({
          destination: Cartesian3.fromRadians(carto.longitude, carto.latitude, minHeight),
          orientation: { heading: camera.heading, pitch: camera.pitch, roll: 0 },
        })
      }
    })

    // Default view ~100 miles across (~90 km altitude), centered on the
    // user's location when available (fallback: north-central Utah).
    const VIEW_HEIGHT = 90_000
    viewer.camera.setView({
      destination: Cartesian3.fromDegrees(-111.7, 40.5, VIEW_HEIGHT),
      orientation: { heading: 0, pitch: -CesiumMath.PI_OVER_TWO, roll: 0 },
    })
    navigator.geolocation?.getCurrentPosition(
      (pos) => {
        if (viewer.isDestroyed()) return
        viewer.camera.setView({
          destination: Cartesian3.fromDegrees(
            pos.coords.longitude,
            pos.coords.latitude,
            VIEW_HEIGHT,
          ),
          orientation: { heading: 0, pitch: -CesiumMath.PI_OVER_TWO, roll: 0 },
        })
        viewer.scene.requestRender()
      },
      () => {},
      { timeout: 5000 },
    )

    viewerRef.current = viewer
    onReady(viewer)

    return () => {
      viewerRef.current = null
      baseLayerRef.current = null
      overlayLayersRef.current = {}
      viewer.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Base layer
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    let cancelled = false
    createBaseProvider(baseLayer).then((provider) => {
      if (cancelled || viewer.isDestroyed()) return
      if (baseLayerRef.current) {
        viewer.imageryLayers.remove(baseLayerRef.current, true)
      }
      const layer = viewer.imageryLayers.addImageryProvider(provider, 0)
      baseLayerRef.current = layer
      viewer.scene.requestRender()
    })
    return () => {
      cancelled = true
    }
  }, [baseLayer])

  // Overlays
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    let cancelled = false

    for (const id of OVERLAY_ORDER) {
      const state = overlays[id]
      const existing = overlayLayersRef.current[id]
      if (state.enabled && !existing) {
        createOverlayProvider(id).then((provider) => {
          if (cancelled || viewer.isDestroyed()) return
          // Re-check: state may have flipped while loading
          if (overlayLayersRef.current[id]) return
          const layer = viewer.imageryLayers.addImageryProvider(provider)
          layer.alpha = state.opacity
          overlayLayersRef.current[id] = layer
          sortOverlays(viewer)
          viewer.scene.requestRender()
        })
      } else if (!state.enabled && existing) {
        viewer.imageryLayers.remove(existing, true)
        delete overlayLayersRef.current[id]
        viewer.scene.requestRender()
      } else if (existing && existing.alpha !== state.opacity) {
        existing.alpha = state.opacity
        viewer.scene.requestRender()
      }
    }
    return () => {
      cancelled = true
    }
  }, [overlays])

  function sortOverlays(viewer: Viewer) {
    for (const id of OVERLAY_ORDER) {
      const layer = overlayLayersRef.current[id]
      if (layer) viewer.imageryLayers.raiseToTop(layer)
    }
  }

  return <div ref={containerRef} className="h-full w-full" />
}
