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
        placeholder="Find a place"
        aria-label="Find a place"
        className="w-full rounded-xs border border-line bg-[#1d1d1b] py-1.5 pl-2 pr-8 placeholder-dim outline-none focus:border-accent"
      />
      {loading && (
        <div className="absolute right-2.5 top-2.5 size-3 animate-spin rounded-full border border-dim border-t-transparent" />
      )}
      {open && results.length > 0 && (
        <ul className="absolute z-20 -mt-px max-h-72 w-full divide-y divide-line overflow-auto border border-line bg-[#1d1d1b] shadow-md">
          {results.map((r, i) => (
            <li key={i}>
              <button
                type="button"
                className="block w-full cursor-pointer px-2 py-1.5 text-left text-xs hover:bg-raised"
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
