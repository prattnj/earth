import {
  Cartographic,
  Math as CesiumMath,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Viewer,
} from 'cesium'
import { useEffect, useState } from 'react'

interface HudProps {
  viewer: Viewer
  onResetNorth: () => void
  onResetTilt: () => void
}

export default function Hud({ viewer, onResetNorth, onResetTilt }: HudProps) {
  const [headingDeg, setHeadingDeg] = useState(0)
  const [tiltDeg, setTiltDeg] = useState(0)
  const [elevation, setElevation] = useState<number | null>(null)

  // Track camera heading and tilt
  useEffect(() => {
    const camera = viewer.camera
    const prevPercentage = camera.percentageChanged
    // oxlint-disable-next-line react/immutability -- intentional Cesium API mutation
    camera.percentageChanged = 0.001
    const update = () => {
      setHeadingDeg(CesiumMath.toDegrees(camera.heading))
      setTiltDeg(Math.max(0, CesiumMath.toDegrees(camera.pitch) + 90))
    }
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

  const tilt = Math.round(tiltDeg)

  return (
    <>
      <div className="absolute right-3 top-3 z-10 flex w-12 flex-col divide-y divide-line overflow-hidden rounded-xs border border-black bg-panel">
        <button
          type="button"
          onClick={onResetNorth}
          title="Face north"
          className="h-12 cursor-pointer -outline-offset-2 hover:bg-raised"
        >
          <svg
            viewBox="0 0 48 48"
            className="size-full"
            style={{ transform: `rotate(${-headingDeg}deg)` }}
          >
            <text
              x="24"
              y="12"
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              className="fill-ink"
            >
              N
            </text>
            <path d="M24 15l6 13H18z" fill="#d9483b" />
            <path d="M24 41l6-13H18z" className="fill-dim" />
          </svg>
        </button>

        {/* The disc flattens as the view leans toward the horizon */}
        <button
          type="button"
          onClick={onResetTilt}
          title="Look straight down"
          aria-label={`Look straight down (tilt is ${tilt} degrees)`}
          className="flex h-12 cursor-pointer flex-col items-center justify-center gap-0.5 -outline-offset-2 hover:bg-raised"
        >
          <svg viewBox="0 0 24 20" className="h-5 w-6 stroke-ink" fill="none" strokeWidth="1.25">
            <ellipse
              cx="12"
              cy="10"
              rx="9"
              ry={Math.max(9 * Math.cos(CesiumMath.toRadians(tiltDeg)), 1)}
            />
            <path d="M12 8v4M10 10h4" />
          </svg>
          <span className="text-[11px] leading-none tabular-nums">{tilt}°</span>
        </button>
      </div>

      {elevation !== null && (
        <div className="absolute bottom-8 right-3 z-10 rounded-xs border border-black bg-panel px-2 py-1 text-xs tabular-nums">
          {Math.round(elevation * 3.28084).toLocaleString()} ft
          <span className="text-dim"> / {Math.round(elevation).toLocaleString()} m</span>
        </div>
      )}
    </>
  )
}
