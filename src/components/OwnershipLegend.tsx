import { useEffect, useState } from 'react'
import { OWNERSHIP_SERVICE_URL } from '../lib/layers'

interface LegendEntry {
  name: string
  imageSrc: string
}

interface LegendLayer {
  layerName: string
  legend: { imageData: string; contentType: string; label: string }[]
}

let cache: LegendEntry[] | null = null

export default function OwnershipLegend() {
  const [entries, setEntries] = useState<LegendEntry[]>(cache ?? [])
  const [error, setError] = useState(false)

  useEffect(() => {
    if (cache) return
    let cancelled = false
    fetch(`${OWNERSHIP_SERVICE_URL}/legend?f=json`)
      .then((res) => res.json())
      .then((data: { layers: LegendLayer[] }) => {
        if (cancelled) return
        // Each category is listed twice: first a label layer with a blank
        // swatch, then the feature layer with the real color. Keep the last.
        const byName = new Map<string, LegendEntry>()
        for (const layer of data.layers) {
          const item = layer.legend?.[0]
          if (!item?.imageData) continue
          // Skip the parent group layer
          if (layer.layerName === 'Surface Management Agency') continue
          byName.set(layer.layerName, {
            name: layer.layerName,
            imageSrc: `data:${item.contentType};base64,${item.imageData}`,
          })
        }
        const result = [...byName.values()]
        cache = result
        setEntries(result)
      })
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return <p className="mt-2">Legend unavailable.</p>
  }
  if (entries.length === 0) {
    return <p className="mt-2">Loading legend…</p>
  }
  return (
    <ul className="mt-2 space-y-1">
      {entries.map((e) => (
        <li key={e.name} className="flex items-center gap-2">
          <img
            src={e.imageSrc}
            alt=""
            className="h-3 w-4 shrink-0 border border-black object-cover"
          />
          <span className="leading-tight text-ink">{e.name}</span>
        </li>
      ))}
    </ul>
  )
}
