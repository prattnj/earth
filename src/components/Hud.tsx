import {
  Cartesian3,
  Cartographic,
  Math as CesiumMath,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Viewer,
} from 'cesium'
import { useEffect, useState } from 'react'

interface HudProps {
  viewer: Viewer
}

export default function Hud({ viewer }: HudProps) {
  const [headingDeg, setHeadingDeg] = useState(0)
  const [elevation, setElevation] = useState<number | null>(null)

  // Track camera heading
  useEffect(() => {
    const camera = viewer.camera
    const prevPercentage = camera.percentageChanged
    // oxlint-disable-next-line react/immutability -- intentional Cesium API mutation
    camera.percentageChanged = 0.001
    const update = () => setHeadingDeg(CesiumMath.toDegrees(camera.heading))
    update()
    camera.changed.addEventListener(update)
    return () => {
      if (viewer.isDestroyed()) return
      camera.changed.removeEventListener(update)
      camera.percentageChanged = prevPercentage
    }
  }, [viewer])

  // Track terrain elevation under cursor (throttled)
  useEffect(() => {
    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas)
    let last = 0
    handler.setInputAction((movement: ScreenSpaceEventHandler.MotionEvent) => {
      const now = performance.now()
      if (now - last < 100) return
      last = now
      const ray = viewer.camera.getPickRay(movement.endPosition)
      const position = ray && viewer.scene.globe.pick(ray, viewer.scene)
      if (position) {
        setElevation(Cartographic.fromCartesian(position).height)
      } else {
        setElevation(null)
      }
    }, ScreenSpaceEventType.MOUSE_MOVE)
    return () => {
      if (!handler.isDestroyed()) handler.destroy()
    }
  }, [viewer])

  function resetNorth() {
    const camera = viewer.camera
    camera.flyTo({
      destination: Cartesian3.clone(camera.position),
      orientation: { heading: 0, pitch: camera.pitch, roll: 0 },
      duration: 0.8,
    })
  }

  return (
    <>
      {/* Compass rose */}
      <button
        type="button"
        onClick={resetNorth}
        title="Reset north"
        className="absolute right-4 top-4 z-10 size-14 cursor-pointer rounded-full border border-zinc-600/60 bg-zinc-900/70 backdrop-blur transition-colors hover:bg-zinc-800/80"
      >
        <svg
          viewBox="0 0 56 56"
          className="size-full"
          style={{ transform: `rotate(${-headingDeg}deg)` }}
        >
          {/* tick marks */}
          {[45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line
              key={a}
              x1="28"
              y1="5"
              x2="28"
              y2="9"
              stroke="#71717a"
              strokeWidth="1.5"
              transform={`rotate(${a} 28 28)`}
            />
          ))}
          {/* needle */}
          <polygon points="28,8 24,28 28,24 32,28" fill="#ef4444" />
          <polygon points="28,48 24,28 28,32 32,28" fill="#e4e4e7" />
        </svg>
      </button>

      {/* Elevation readout */}
      <div className="absolute bottom-8 right-4 z-10 rounded-md border border-zinc-600/60 bg-zinc-900/70 px-2.5 py-1 font-mono text-xs text-zinc-200 backdrop-blur">
        {elevation !== null
          ? `${Math.round(elevation * 3.28084).toLocaleString()} ft (${Math.round(elevation).toLocaleString()} m)`
          : '— ft'}
      </div>
    </>
  )
}
