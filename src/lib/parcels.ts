import { Rectangle, UrlTemplateImageryProvider } from 'cesium'
import { ARIZONA_COUNTIES, type ArizonaCounty } from './arizonaParcels'

const UGRC_SERVICES =
  'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services'
const UTAH_LAYER = `${UGRC_SERVICES}/UtahStatewideParcels/FeatureServer/0`

/** [west, south, east, north] in degrees */
type Bounds = [number, number, number, number]
const UTAH_BOUNDS: Bounds = [-114.06, 36.99, -109.04, 42.01]
const COVERAGE = Rectangle.fromDegrees(-114.87, 31.3, -109.0, 42.01)
// How long to wait for a county's server before using the state's copy
const COUNTY_TIMEOUT = 10_000

/** Rings of [lon, lat] vertices in degrees. */
export type Rings = [number, number][][]

type Attributes = Record<string, string | number | null>

interface EsriFeature {
  attributes: Attributes
  geometry?: { rings: Rings }
}

interface EsriResponse {
  features?: EsriFeature[]
  exceededTransferLimit?: boolean
  error?: { message?: string }
}

export interface ParcelInfo {
  county: string
  parcelId: string
  owner?: string
  address?: string
  acres?: number
  marketValue?: number
  yearBuilt?: number
  propertyType?: string
  /** Generalized owner category from the state: Private, State, Federal, Tribal */
  ownerType?: string
  /** When the county last supplied this data to the state */
  asOf?: Date
  recordUrl?: string
  recordLabel?: string
  /** Caveat about where the details came from */
  note?: string
  /** Whether there is a source of owner names for this parcel */
  hasOwnerData: boolean
  /** False when loadParcelDetails has more to add */
  complete: boolean
  rings: Rings
}

export interface CountySource {
  url: string
  /** Field names in the county's layer */
  fields: {
    parcelId: string
    /** Several fields are joined together */
    owner?: string | string[]
    address?: string | string[]
    acres?: string
    marketValue?: string
    yearBuilt?: string
    propertyType?: string
  }
  recordUrl?: (parcelId: string) => string
  recordLabel?: string
  note?: string
}

// Utah counties with their own public service that includes owner names, keyed by
// the state's county name. To support another county, add an entry here.
// Arizona's counties are in arizonaParcels.ts.
const UTAH_COUNTY_SOURCES: Record<string, CountySource> = {
  SaltLake: {
    url: 'https://apps.saltlakecounty.gov/arcgis/rest/services/Land/MapServer/1',
    fields: {
      parcelId: 'parcel_id',
      owner: 'own_name',
      address: 'prop_location',
      acres: 'parcel_acres',
      marketValue: 'total_full_mkt',
      yearBuilt: 'year_built',
    },
    recordUrl: (id) =>
      `https://apps.saltlakecounty.gov/assessor/new/valuationInfoExpanded.cfm?parcel_id=${id}`,
  },
  Utah: {
    url: 'https://maps.utahcounty.gov/arcgis/rest/services/Parcels/Parcel_ParcelMap/MapServer/45',
    fields: {
      parcelId: 'PARCELID',
      owner: 'OWNER_NAME',
      address: 'SITE_FULL_ADDRESS',
      acres: 'ACREAGE',
      marketValue: 'MKT_CUR_VALUE',
    },
    recordUrl: (id) =>
      `https://www.utahcounty.gov/LandRecords/SerialVersions.asp?av_serial=${id}`,
    recordLabel: 'Ownership history',
  },
  Davis: {
    url: 'https://gisportal-pro.daviscountyutah.gov/server/rest/services/Operational/Parcels/MapServer/0',
    fields: {
      parcelId: 'ParcelTaxID',
      owner: 'ParcelOwnerName',
      address: 'ParcelFullSitusAddress',
      acres: 'ParcelAcreage',
    },
    recordUrl: () => 'https://www.daviscountyutah.gov/recorder/property-search',
  },
  Weber: {
    url: 'https://maps.webercountyutah.gov/arcgis/rest/services/gis/parcels_geogizmo2/MapServer/0',
    fields: {
      parcelId: 'PARCEL_ID',
      owner: 'NAME_ONE',
      address: 'PROP_STREET',
      acres: 'landgrossacrecount',
      marketValue: 'TOT_MARKET',
      propertyType: 'PROP_DESC',
    },
  },
}

/** State-published assessor data (no owner names), available for other counties. */
function stateAssessorSource(county: string): CountySource {
  return {
    url: `${UGRC_SERVICES}/Parcels_${county}_LIR/FeatureServer/0`,
    fields: {
      parcelId: 'PARCEL_ID',
      address: 'PARCEL_ADD',
      acres: 'PARCEL_ACRES',
      marketValue: 'TOTAL_MKT_VALUE',
      yearBuilt: 'BUILT_YR',
      propertyType: 'PROP_CLASS',
    },
  }
}

export function countyLabel(county: string): string {
  return `${county.replace(/([a-z])([A-Z])/g, '$1 $2')} County`
}

async function query(
  layerUrl: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<EsriResponse> {
  const search = new URLSearchParams({ where: '1=1', f: 'json', ...params })
  const res = await fetch(`${layerUrl}/query?${search}`, { signal })
  if (!res.ok) throw new Error(`Parcel query failed: ${res.status}`)
  const data = (await res.json()) as EsriResponse
  // ArcGIS reports most errors with HTTP 200 and an error body
  if (data.error) throw new Error(data.error.message ?? 'Parcel query failed')
  return data
}

function queryPoint(layerUrl: string, lon: number, lat: number, signal: AbortSignal) {
  return query(
    layerUrl,
    {
      geometry: `${lon},${lat}`,
      geometryType: 'esriGeometryPoint',
      inSR: '4326',
      outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields: '*',
      returnGeometry: 'true',
    },
    signal,
  )
}

// Slightly generous, since county data can extend past the recorded bounds
function overlaps(a: Bounds, b: Bounds): boolean {
  const pad = 0.02
  return (
    a[0] - pad <= b[2] && a[2] + pad >= b[0] && a[1] - pad <= b[3] && a[3] + pad >= b[1]
  )
}

function text(attrs: Attributes, field?: string): string | undefined {
  const value = field ? attrs[field] : undefined
  return String(value ?? '').replace(/\s+/g, ' ').trim() || undefined
}

function joined(attrs: Attributes, fields: string | string[] | undefined, separator: string) {
  const parts = [fields ?? []].flat().map((field) => text(attrs, field))
  return parts.filter(Boolean).join(separator) || undefined
}

function positive(attrs: Attributes, field?: string): number | undefined {
  const value = Number(field ? attrs[field] : undefined)
  return value > 0 ? value : undefined
}

function normalizeId(id: string | undefined): string {
  return (id ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
}

function readParcel({ attributes: a, geometry }: EsriFeature, source: CountySource) {
  const { fields } = source
  const parcelId = text(a, fields.parcelId)
  return {
    parcelId,
    owner: joined(a, fields.owner, ', '),
    address: joined(a, fields.address, ' '),
    acres: positive(a, fields.acres),
    marketValue: positive(a, fields.marketValue),
    yearBuilt: positive(a, fields.yearBuilt),
    propertyType: text(a, fields.propertyType),
    recordUrl: parcelId && source.recordUrl?.(encodeURIComponent(parcelId)),
    recordLabel: source.recordLabel,
    note: source.note,
    rings: geometry?.rings,
  }
}

/** Find the parcel at a point. Null if there is none. */
export async function findParcel(
  lon: number,
  lat: number,
  signal: AbortSignal,
): Promise<ParcelInfo | null> {
  const point: Bounds = [lon, lat, lon, lat]
  const lookups = ARIZONA_COUNTIES.filter((county) => overlaps(county.bounds, point)).map(
    (county) => findArizonaParcel(county, lon, lat, signal),
  )
  if (overlaps(UTAH_BOUNDS, point)) lookups.push(findUtahParcel(lon, lat, signal))

  const results = await Promise.allSettled(lookups)
  for (const result of results) {
    if (result.status === 'fulfilled' && result.value) return result.value
  }
  // Only report "no parcel" if every source that could have one was reachable
  const failure = results.find((result) => result.status === 'rejected')
  if (failure) throw failure.reason
  return null
}

async function findUtahParcel(
  lon: number,
  lat: number,
  signal: AbortSignal,
): Promise<ParcelInfo | null> {
  const { features } = await queryPoint(UTAH_LAYER, lon, lat, signal)
  const feature = features?.[0]
  if (!feature) return null
  const a = feature.attributes
  const county = text(a, 'County') ?? ''
  const url = text(a, 'CoParcel_URL')
  return {
    county,
    parcelId: text(a, 'PARCEL_ID') ?? '',
    address: text(a, 'PARCEL_ADD'),
    ownerType: text(a, 'OWN_TYPE'),
    asOf: a.ParcelsCur ? new Date(Number(a.ParcelsCur)) : undefined,
    recordUrl: url && /^https?:\/\//i.test(url) ? url : undefined,
    hasOwnerData: county in UTAH_COUNTY_SOURCES,
    complete: false,
    rings: feature.geometry?.rings ?? [],
  }
}

async function findArizonaParcel(
  county: ArizonaCounty,
  lon: number,
  lat: number,
  signal: AbortSignal,
): Promise<ParcelInfo | null> {
  return withStateCopy(county, async (source, timeout) => {
    const { features } = await queryPoint(
      source.url,
      lon,
      lat,
      AbortSignal.any([signal, timeout]),
    )
    const feature = features?.[0]
    if (!feature) return null
    const parcel = readParcel(feature, source)
    return {
      ...parcel,
      county: county.name,
      parcelId: parcel.parcelId ?? '',
      hasOwnerData: true,
      complete: true,
      rings: parcel.rings ?? [],
    }
  })
}

/** Use a county's own service, or the state's copy if it has none or it fails. */
async function withStateCopy<T>(
  county: ArizonaCounty,
  load: (source: CountySource, timeout: AbortSignal) => Promise<T>,
): Promise<T> {
  if (county.source) {
    try {
      return await load(county.source, AbortSignal.timeout(COUNTY_TIMEOUT))
    } catch {
      // Fall through to the state's copy
    }
  }
  return load(county.stateCopy, AbortSignal.timeout(COUNTY_TIMEOUT))
}

/** Add owner and assessor details to a parcel that findParcel left incomplete. */
export async function loadParcelDetails(
  parcel: ParcelInfo,
  lon: number,
  lat: number,
  signal: AbortSignal,
): Promise<ParcelInfo> {
  if (parcel.complete) return parcel
  const source = UTAH_COUNTY_SOURCES[parcel.county] ?? stateAssessorSource(parcel.county)
  const { features = [] } = await queryPoint(source.url, lon, lat, signal)
  // Parcels can overlap (condos), so prefer the one the state returned.
  const match =
    features.find(
      (f) =>
        normalizeId(text(f.attributes, source.fields.parcelId)) ===
        normalizeId(parcel.parcelId),
    ) ?? features[0]
  if (!match) return parcel

  const details = readParcel(match, source)
  return {
    ...parcel,
    ...details,
    parcelId: details.parcelId ?? parcel.parcelId,
    address: details.address ?? parcel.address,
    recordUrl: details.recordUrl ?? parcel.recordUrl,
    complete: true,
    rings: details.rings ?? parcel.rings,
  }
}

// --- Boundary tiles ---

const MERCATOR_EXTENT = 20037508.342789244
const TILE_SIZE = 256
// Boundaries are fetched once per tile at this level and reused for all closer
// levels. Below it, tiles are blank: there are too many parcels to draw.
const DATA_LEVEL = 15
const MAX_LEVEL = 20
const MAX_PAGES = 5
const MAX_CACHED_TILES = 200

interface Ring {
  points: [number, number][]
  minX: number
  minY: number
  maxX: number
  maxY: number
}

function tileBounds(x: number, y: number, level: number) {
  const size = (2 * MERCATOR_EXTENT) / 2 ** level
  const west = -MERCATOR_EXTENT + x * size
  const north = MERCATOR_EXTENT - y * size
  return { west, north, east: west + size, south: north - size, size }
}

function mercatorToLon(x: number): number {
  return (x / MERCATOR_EXTENT) * 180
}

function mercatorToLat(y: number): number {
  const radians = 2 * Math.atan(Math.exp((y / MERCATOR_EXTENT) * Math.PI)) - Math.PI / 2
  return (radians * 180) / Math.PI
}

async function fetchRings(x: number, y: number): Promise<Ring[]> {
  const b = tileBounds(x, y, DATA_LEVEL)
  const degrees: Bounds = [
    mercatorToLon(b.west),
    mercatorToLat(b.south),
    mercatorToLon(b.east),
    mercatorToLat(b.north),
  ]
  const requests = ARIZONA_COUNTIES.filter((county) => overlaps(county.bounds, degrees)).map(
    (county) =>
      withStateCopy(county, (source, timeout) => fetchLayerRings(source.url, b, timeout)),
  )
  if (overlaps(UTAH_BOUNDS, degrees)) requests.push(fetchLayerRings(UTAH_LAYER, b))
  return (await Promise.all(requests)).flat()
}

async function fetchLayerRings(
  layerUrl: string,
  b: ReturnType<typeof tileBounds>,
  signal?: AbortSignal,
): Promise<Ring[]> {
  const rings: Ring[] = []
  let offset = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await query(layerUrl, {
      geometry: `${b.west},${b.south},${b.east},${b.north}`,
      geometryType: 'esriGeometryEnvelope',
      inSR: '3857',
      outSR: '3857',
      spatialRel: 'esriSpatialRelIntersects',
      outFields: 'OBJECTID',
      orderByFields: 'OBJECTID',
      geometryPrecision: '1',
      maxAllowableOffset: '0.3',
      resultOffset: String(offset),
    }, signal)
    const features = data.features ?? []
    for (const feature of features) {
      for (const points of feature.geometry?.rings ?? []) {
        const ring = { points, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
        for (const [px, py] of points) {
          ring.minX = Math.min(ring.minX, px)
          ring.minY = Math.min(ring.minY, py)
          ring.maxX = Math.max(ring.maxX, px)
          ring.maxY = Math.max(ring.maxY, py)
        }
        rings.push(ring)
      }
    }
    offset += features.length
    if (!data.exceededTransferLimit || features.length === 0) break
  }
  return rings
}

function blankTile(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = TILE_SIZE
  canvas.height = TILE_SIZE
  return canvas
}

function drawTile(rings: Ring[], x: number, y: number, level: number): HTMLCanvasElement {
  const canvas = blankTile()
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const b = tileBounds(x, y, level)
  const scale = TILE_SIZE / b.size
  const margin = 4 / scale
  ctx.beginPath()
  for (const ring of rings) {
    if (
      ring.maxX < b.west - margin ||
      ring.minX > b.east + margin ||
      ring.maxY < b.south - margin ||
      ring.minY > b.north + margin
    ) {
      continue
    }
    ring.points.forEach(([px, py], i) => {
      const cx = (px - b.west) * scale
      const cy = (b.north - py) * scale
      if (i === 0) ctx.moveTo(cx, cy)
      else ctx.lineTo(cx, cy)
    })
  }
  ctx.lineJoin = 'round'
  // Dark halo keeps lines readable on both satellite and light topo maps
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)'
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.strokeStyle = '#fbbf24'
  ctx.lineWidth = 1.25
  ctx.stroke()
  return canvas
}

/** Draws parcel boundaries as imagery tiles so they drape over terrain. */
export class ParcelBoundaryProvider extends UrlTemplateImageryProvider {
  private readonly cache = new Map<string, Promise<Ring[]>>()

  constructor() {
    super({
      url: UTAH_LAYER, // unused: requestImage draws the tiles
      maximumLevel: MAX_LEVEL,
      tileWidth: TILE_SIZE,
      tileHeight: TILE_SIZE,
      rectangle: COVERAGE,
      enablePickFeatures: false,
      credit: 'Parcels: Utah Geospatial Resource Center, Arizona counties, ADWR',
    })
  }

  override async requestImage(x: number, y: number, level: number) {
    if (level < DATA_LEVEL) return blankTile()
    const shift = 2 ** (level - DATA_LEVEL)
    const rings = await this.getRings(Math.floor(x / shift), Math.floor(y / shift))
    return drawTile(rings, x, y, level)
  }

  private getRings(x: number, y: number): Promise<Ring[]> {
    const key = `${x}/${y}`
    let rings = this.cache.get(key)
    if (!rings) {
      rings = fetchRings(x, y)
      rings.catch(() => this.cache.delete(key))
    } else {
      this.cache.delete(key)
    }
    // Re-inserting keeps the map ordered from least to most recently used
    this.cache.set(key, rings)
    if (this.cache.size > MAX_CACHED_TILES) {
      this.cache.delete(this.cache.keys().next().value!)
    }
    return rings
  }
}
