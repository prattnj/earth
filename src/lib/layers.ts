import {
  ArcGisMapServerImageryProvider,
  ImageryProvider,
  IonImageryProvider,
  UrlTemplateImageryProvider,
} from 'cesium'
import { ionToken } from '../config'

export type BaseLayerId = 'satellite' | 'topo'
export type OverlayId = 'ownership' | 'trails' | 'labels'

export interface OverlayState {
  enabled: boolean
  opacity: number
}

export const OVERLAY_INFO: Record<OverlayId, { label: string; description: string }> = {
  ownership: {
    label: 'Land Ownership',
    description: 'BLM Surface Management Agency (US federal/state/private)',
  },
  trails: {
    label: 'Trails',
    description: 'Hiking routes from OpenStreetMap (Waymarked Trails)',
  },
  labels: {
    label: 'Map Labels',
    description: 'Place names, roads, and borders',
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
    return ArcGisMapServerImageryProvider.fromUrl(OWNERSHIP_SERVICE_URL, {
      enablePickFeatures: false,
    })
  }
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
