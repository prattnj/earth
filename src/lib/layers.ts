import {
  ArcGisMapServerImageryProvider,
  ImageryProvider,
  IonImageryProvider,
  Rectangle,
  UrlTemplateImageryProvider,
} from 'cesium'
import { ionToken } from '../config'
import { ParcelBoundaryProvider } from './parcels'

export type BaseLayerId = 'satellite' | 'topo'
export type OverlayId = 'ownership' | 'trails' | 'parcels' | 'labels'

export interface OverlayState {
  enabled: boolean
  opacity: number
}

export const OVERLAY_INFO: Record<OverlayId, { label: string; description?: string }> = {
  ownership: {
    label: 'Land ownership',
    description: 'From the BLM. Uncolored land is mostly private.',
  },
  trails: {
    label: 'Trails',
    description: 'From Waymarked Trails',
  },
  parcels: {
    label: 'Parcels',
    description: 'Utah and Arizona only. Click one for details.',
  },
  labels: {
    label: 'Labels',
  },
}

export const BASE_LAYER_INFO: Record<BaseLayerId, { label: string }> = {
  satellite: { label: 'Satellite' },
  topo: { label: 'Topographic' },
}

export async function createBaseProvider(id: BaseLayerId): Promise<ImageryProvider> {
  if (id === 'satellite') {
    if (ionToken) {
      // Cesium Ion world imagery
      return IonImageryProvider.fromAssetId(2)
    }
    return ArcGisMapServerImageryProvider.fromUrl(
      'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
      { enablePickFeatures: false },
    )
  }
  return ArcGisMapServerImageryProvider.fromUrl(
    'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer',
    { enablePickFeatures: false },
  )
}

export const OWNERSHIP_SERVICE_URL =
  'https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_Cached_without_PriUnk/MapServer'

export async function createOverlayProvider(id: OverlayId): Promise<ImageryProvider> {
  if (id === 'ownership') {
    // The service advertises levels 0-23 but only has tiles through 14, and
    // ArcGisMapServerImageryProvider ignores maximumLevel for tiled services.
    return new UrlTemplateImageryProvider({
      url: `${OWNERSHIP_SERVICE_URL}/tile/{z}/{y}/{x}`,
      maximumLevel: 14,
      rectangle: Rectangle.fromDegrees(-173.29, 12.69, -67.76, 78.83),
      credit: 'Bureau of Land Management',
    })
  }
  if (id === 'parcels') return new ParcelBoundaryProvider()
  if (id === 'labels') {
    return ArcGisMapServerImageryProvider.fromUrl(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer',
      { enablePickFeatures: false },
    )
  }
  return new UrlTemplateImageryProvider({
    url: 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png',
    maximumLevel: 18,
    credit: '© Waymarked Trails (CC-BY-SA) | © OpenStreetMap contributors',
  })
}
