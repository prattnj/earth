import {
  Cartesian3,
  Cartographic,
  Color,
  CustomDataSource,
  Math as CesiumMath,
  PerspectiveFrustum,
  PolygonHierarchy,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Viewer,
} from 'cesium'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  countyLabel,
  findParcel,
  loadParcelDetails,
  type ParcelInfo,
  type Rings,
} from '../lib/parcels'

// Boundary tiles appear once a screen pixel covers about this much ground
const MAX_METERS_PER_PIXEL = 4.7

type Selection =
  | { status: 'searching' | 'none' | 'error' }
  | { status: 'found'; parcel: ParcelInfo; details: 'loading' | 'done' | 'error' }

/** Mount while the parcels layer is on: click a parcel to see its details. */
export default function ParcelInspector({ viewer }: { viewer: Viewer }) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [zoomedIn, setZoomedIn] = useState(false)
  const highlightRef = useRef<CustomDataSource | null>(null)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const update = () => setZoomedIn(isZoomedIn(viewer))
    update()
    viewer.camera.changed.addEventListener(update)
    viewer.camera.moveEnd.addEventListener(update)
    return () => {
      if (viewer.isDestroyed()) return
      viewer.camera.changed.removeEventListener(update)
      viewer.camera.moveEnd.removeEventListener(update)
    }
  }, [viewer])

  useEffect(() => {
    const highlight = new CustomDataSource('selected-parcel')
    const added = viewer.dataSources.add(highlight)
    highlightRef.current = highlight

    async function inspect(lon: number, lat: number) {
      requestRef.current?.abort()
      const controller = new AbortController()
      requestRef.current = controller
      const { signal } = controller
      highlight.entities.removeAll()
      setSelection({ status: 'searching' })

      let parcel: ParcelInfo | null
      try {
        parcel = await findParcel(lon, lat, signal)
      } catch {
        if (!signal.aborted) setSelection({ status: 'error' })
        return
      }
      if (signal.aborted) return
      if (!parcel) {
        setSelection({ status: 'none' })
        return
      }
      showHighlight(viewer, highlight, parcel.rings)
      setSelection({ status: 'found', parcel, details: parcel.complete ? 'done' : 'loading' })
      if (parcel.complete) return

      try {
        const detailed = await loadParcelDetails(parcel, lon, lat, signal)
        if (signal.aborted) return
        if (detailed.rings !== parcel.rings) showHighlight(viewer, highlight, detailed.rings)
        setSelection({ status: 'found', parcel: detailed, details: 'done' })
      } catch {
        if (!signal.aborted) setSelection({ status: 'found', parcel, details: 'error' })
      }
    }

    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas)
    handler.setInputAction((click: ScreenSpaceEventHandler.PositionedEvent) => {
      if (!isZoomedIn(viewer)) return
      const ray = viewer.camera.getPickRay(click.position)
      const position = ray && viewer.scene.globe.pick(ray, viewer.scene)
      if (!position) return
      const { longitude, latitude } = Cartographic.fromCartesian(position)
      void inspect(CesiumMath.toDegrees(longitude), CesiumMath.toDegrees(latitude))
    }, ScreenSpaceEventType.LEFT_CLICK)

    return () => {
      requestRef.current?.abort()
      highlightRef.current = null
      if (!handler.isDestroyed()) handler.destroy()
      // Adding is asynchronous, so removing earlier would leave it behind
      void added.then(() => {
        if (!viewer.isDestroyed()) viewer.dataSources.remove(highlight, true)
      })
    }
  }, [viewer])

  function close() {
    requestRef.current?.abort()
    highlightRef.current?.entities.removeAll()
    viewer.scene.requestRender()
    setSelection(null)
  }

  return (
    <>
      {!zoomedIn && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-xs border border-black bg-panel px-2.5 py-1.5">
          Zoom in to see parcels (Utah and Arizona)
        </div>
      )}
      {selection && (
        <section
          aria-label="Parcel details"
          aria-live="polite"
          className="absolute right-3 top-32 z-10 w-72 rounded-xs border border-black bg-panel p-3 shadow-md"
        >
          <button
            type="button"
            onClick={close}
            aria-label="Close parcel details"
            className="absolute right-1.5 top-1.5 cursor-pointer p-1.5 text-dim hover:text-ink"
          >
            <svg viewBox="0 0 10 10" className="size-2.5" stroke="currentColor" strokeWidth="1.5">
              <path d="M1 1l8 8M9 1L1 9" />
            </svg>
          </button>
          {selection.status === 'searching' && <p>Finding parcel…</p>}
          {selection.status === 'none' && <p className="pr-5">No parcel record here.</p>}
          {selection.status === 'error' && (
            <p className="pr-5">Couldn’t reach the parcel service. Click to try again.</p>
          )}
          {selection.status === 'found' && (
            <ParcelDetails parcel={selection.parcel} details={selection.details} />
          )}
        </section>
      )}
    </>
  )
}

function ParcelDetails({
  parcel,
  details,
}: {
  parcel: ParcelInfo
  details: 'loading' | 'done' | 'error'
}) {
  let owner = parcel.owner
  if (!owner) {
    if (!parcel.hasOwnerData) owner = 'Owner not available here; see county records'
    else if (details === 'loading') owner = 'Looking up owner…'
    else if (details === 'error') owner = 'Owner lookup failed'
    else owner = 'Owner not listed'
  }

  return (
    <>
      <p className={`pr-6 ${parcel.owner ? 'text-[15px] font-semibold leading-snug' : 'text-dim'}`}>
        {owner}
      </p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t border-line pt-2">
        <Row label="Address">{parcel.address}</Row>
        <Row label="County">{countyLabel(parcel.county)}</Row>
        <Row label="Parcel ID">{parcel.parcelId}</Row>
        <Row label="Acres">
          {parcel.acres?.toLocaleString(undefined, { maximumFractionDigits: 2 })}
        </Row>
        <Row label="Market value">
          {parcel.marketValue && `$${Math.round(parcel.marketValue).toLocaleString()}`}
        </Row>
        <Row label="Year built">{parcel.yearBuilt}</Row>
        <Row label="Type">{parcel.propertyType}</Row>
        <Row label="Land category">{parcel.ownerType}</Row>
        <Row label="State data from">
          {parcel.asOf?.toLocaleDateString(undefined, { year: 'numeric', month: 'short' })}
        </Row>
        <Row label="Source">{parcel.note}</Row>
      </dl>
      {parcel.recordUrl && (
        <a
          href={parcel.recordUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-block text-accent underline underline-offset-2 hover:text-ink"
        >
          {parcel.recordLabel ?? 'County records'}
        </a>
      )}
    </>
  )
}

function Row({ label, children }: { label: string; children?: ReactNode }) {
  if (!children) return null
  return (
    <>
      <dt className="text-dim">{label}</dt>
      <dd className="break-words">{children}</dd>
    </>
  )
}

function isZoomedIn(viewer: Viewer): boolean {
  const position = viewer.camera.positionCartographic
  const ground = viewer.scene.globe.getHeight(position) ?? 0
  const { fovy } = viewer.camera.frustum as PerspectiveFrustum
  const viewHeight = 2 * (position.height - ground) * Math.tan((fovy ?? 1) / 2)
  return viewHeight / viewer.canvas.clientHeight < MAX_METERS_PER_PIXEL
}

function showHighlight(viewer: Viewer, source: CustomDataSource, rings: Rings) {
  source.entities.removeAll()
  keepRendering(viewer, 3000)
  for (const ring of rings) {
    const positions = Cartesian3.fromDegreesArray(ring.flat())
    source.entities.add({
      polyline: { positions, width: 4, clampToGround: true, material: Color.CYAN },
    })
  }
  // Esri outer rings are clockwise and holes counterclockwise
  const outer = rings.filter((r) => signedArea(r) <= 0)
  const holes = rings.filter((r) => signedArea(r) > 0)
  for (const ring of outer) {
    source.entities.add({
      polygon: {
        hierarchy: new PolygonHierarchy(
          Cartesian3.fromDegreesArray(ring.flat()),
          // With several outer rings, holes can't be matched to one cheaply
          outer.length === 1
            ? holes.map((h) => new PolygonHierarchy(Cartesian3.fromDegreesArray(h.flat())))
            : [],
        ),
        material: Color.CYAN.withAlpha(0.2),
      },
    })
  }
}

/**
 * The viewer only renders on request, but clamped shapes are built in the
 * background over several frames and don't request one when they're finished.
 */
function keepRendering(viewer: Viewer, duration: number) {
  const end = performance.now() + duration
  const timer = setInterval(() => {
    if (viewer.isDestroyed() || performance.now() > end) clearInterval(timer)
    else viewer.scene.requestRender()
  }, 100)
}

function signedArea(ring: [number, number][]): number {
  let sum = 0
  for (let i = 0; i < ring.length - 1; i++) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  }
  return sum / 2
}
