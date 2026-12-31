import { useEffect, useRef, useState } from 'react'

export interface SearchResult {
  displayName: string
  lat: number
  lon: number
  boundingBox?: [number, number, number, number] // south, north, west, east
}

interface NominatimItem {
  display_name: string
  lat: string
  lon: string
  boundingbox?: [string, string, string, string]
}

interface SearchBarProps {
  onSelect: (result: SearchResult) => void
}

export default function SearchBar({ onSelect }: SearchBarProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const debounceRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    window.clearTimeout(debounceRef.current)
    if (query.trim().length < 3) return
    debounceRef.current = window.setTimeout(() => void search(query), 400)
    return () => window.clearTimeout(debounceRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  function handleQueryChange(value: string) {
    setQuery(value)
    if (value.trim().length < 3) {
      abortRef.current?.abort()
      setResults([])
      setOpen(false)
      setLoading(false)
    }
  }

  async function search(q: string) {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok) throw new Error(`Search failed: ${res.status}`)
      const data = (await res.json()) as NominatimItem[]
      setResults(
        data.map((item) => ({
          displayName: item.display_name,
          lat: parseFloat(item.lat),
          lon: parseFloat(item.lon),
          boundingBox: item.boundingbox
            ? (item.boundingbox.map(parseFloat) as [number, number, number, number])
            : undefined,
        })),
      )
      setOpen(true)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setResults([])
        setOpen(false)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative">
      <input
        type="text"
        value={query}
        onChange={(e) => handleQueryChange(e.target.value)}
        onFocus={() => results.length > 0 && setOpen(true)}
        placeholder="Search places…"
        className="w-full rounded-lg border border-zinc-700 bg-zinc-800/90 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500"
      />
      {loading && (
        <div className="absolute right-3 top-2.5 size-4 animate-spin rounded-full border-2 border-zinc-600 border-t-emerald-400" />
      )}
      {open && results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
          {results.map((r, i) => (
            <li key={i}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-700"
                onClick={() => {
                  onSelect(r)
                  setOpen(false)
                }}
              >
                {r.displayName}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
