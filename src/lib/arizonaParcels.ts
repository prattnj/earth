import type { CountySource } from './parcels'

export interface ArizonaCounty {
  name: string
  /** [west, south, east, north] in degrees, from the extent of the county's parcels */
  bounds: [number, number, number, number]
  /** The county's own service. Counties without a public one use the state copy. */
  source?: CountySource
  /** Older copy of the county's parcels published by the state */
  stateCopy: CountySource
}

// The Arizona Department of Water Resources publishes every county's parcels in
// one format, but its copies are infrequent (most were from 2023 when added).
function stateCopy(layer: number, recordUrl?: string): CountySource {
  return {
    url: `https://azwatermaps.azwater.gov/arcgis/rest/services/General/Parcels/MapServer/${layer}`,
    fields: {
      parcelId: 'APN',
      owner: 'OWNER_NAME',
      address: 'SITE_ADDRESS',
      acres: 'ACRES_US',
    },
    recordUrl: recordUrl ? () => recordUrl : undefined,
    note: 'State copy, may be out of date',
  }
}

export const ARIZONA_COUNTIES: ArizonaCounty[] = [
  {
    name: 'Apache',
    bounds: [-109.93, 33.737, -109.004, 35.715],
    stateCopy: stateCopy(0),
  },
  {
    name: 'Cochise',
    bounds: [-110.462, 31.32, -109.031, 32.44],
    stateCopy: stateCopy(1),
    source: {
      url: 'https://services6.arcgis.com/Yxem0VOcqSy8T6TE/arcgis/rest/services/Cad_Parcel_TaxInfo/FeatureServer/0',
      fields: {
        parcelId: 'apn',
        owner: ['owner_name1', 'owner_name2'],
        address: 'situs_address',
        acres: 'acres',
        marketValue: 'fcv',
        propertyType: 'accttype',
      },
    },
  },
  {
    name: 'Coconino',
    bounds: [-113.344, 34.298, -110.744, 37.011],
    stateCopy: stateCopy(2),
    source: {
      url: 'https://services1.arcgis.com/Rlvx5g8pKeK13apH/arcgis/rest/services/Coconino_County_Parcels_Public_View/FeatureServer/0',
      fields: { parcelId: 'APN', owner: 'OWNERNAME', address: 'SITUS' },
    },
  },
  {
    name: 'Gila',
    bounds: [-111.663, 32.982, -110.54, 34.433],
    stateCopy: stateCopy(3),
    source: {
      url: 'https://services1.arcgis.com/PEZ16KoOWXoETFQ5/arcgis/rest/services/Parcels_View3/FeatureServer/0',
      fields: { parcelId: 'APN', owner: 'Owner_Name', acres: 'Acres' },
      recordUrl: () => 'https://gilacountyaz-asrweb.tylerhost.net/assessor/web/',
    },
  },
  {
    name: 'Graham',
    bounds: [-110.452, 32.416, -109.195, 33.225],
    stateCopy: stateCopy(4),
    source: {
      url: 'https://services.arcgis.com/rr5PkYU3R3HXxyDH/arcgis/rest/services/Graham_County_Parcels_New/FeatureServer/7',
      fields: {
        parcelId: 'Parcel_No',
        owner: ['NAME1', 'NAME2'],
        address: ['STREETNO', 'PREDIRECTION', 'STREETNAME', 'STREETTYPE', 'POSTDIRECTION', 'UNITNAME'],
        acres: 'GIS_Acre',
        propertyType: 'ACCTTYPE',
      },
    },
  },
  {
    name: 'Greenlee',
    bounds: [-109.512, 32.429, -109.021, 33.781],
    stateCopy: stateCopy(5),
  },
  {
    name: 'LaPaz',
    bounds: [-114.761, 33.018, -113.299, 34.323],
    stateCopy: stateCopy(6, 'http://publicrecords.lapazassessor.com/assessor/web/'),
  },
  {
    name: 'Maricopa',
    bounds: [-113.367, 32.68, -111.081, 34.052],
    stateCopy: stateCopy(7),
    source: {
      url: 'https://gis.maricopa.gov/arcgis/rest/services/IndividualService/Parcel/MapServer/1',
      fields: {
        parcelId: 'APN',
        owner: 'OwnerName',
        address: 'PropertyFullStreetAddress',
        acres: 'LotSize_Acre',
        marketValue: 'FullCashValue',
        yearBuilt: 'ConstructionYear',
      },
      recordUrl: (id) => `https://mcassessor.maricopa.gov/mcs/?q=${id}`,
    },
  },
  {
    name: 'Mohave',
    bounds: [-114.791, 34.184, -112.478, 37.03],
    stateCopy: stateCopy(8),
    source: {
      url: 'https://mcgis.mohave.gov/arcgis/rest/services/PSAP/TaxParcels/MapServer/3',
      fields: {
        parcelId: 'Parcel_ID',
        owner: 'Owner',
        address: 'Site_Address',
        acres: 'Acres',
      },
      recordUrl: () => 'https://eaglerss.mohave.gov/web/',
    },
  },
  {
    name: 'Navajo',
    bounds: [-110.754, 34.098, -109.831, 35.434],
    stateCopy: stateCopy(9),
    source: {
      url: 'https://services.arcgis.com/cghC2lEIpJ2TRrs5/arcgis/rest/services/Parcels/FeatureServer/0',
      fields: {
        parcelId: 'APN',
        owner: 'Owner',
        address: 'SitusAddress',
        acres: 'Acreage',
        propertyType: 'AccountType',
      },
      recordUrl: (id) =>
        `https://apps.navajocountyaz.gov/navajowebpayments/parcelreport?taxid=${id}`,
    },
  },
  {
    name: 'Pima',
    bounds: [-113.346, 31.406, -110.446, 32.527],
    stateCopy: stateCopy(10),
    source: {
      url: 'https://gisdata.pima.gov/arcgis1/rest/services/GISOpenData/LandRecords/MapServer/12',
      fields: {
        parcelId: 'PARCEL',
        // The first mailing line is the owner; there is no separate owner field
        owner: 'MAIL1',
        address: 'ADDRESS_OL',
        acres: 'GISACRES',
        marketValue: 'FCV',
      },
      recordUrl: (id) => `https://gis.pima.gov/D.HTM?P=${id}`,
    },
  },
  {
    name: 'Pinal',
    bounds: [-112.217, 32.496, -110.443, 33.467],
    stateCopy: stateCopy(11),
    source: {
      url: 'https://gis.pinal.gov/mapping/rest/services/TaxParcels/MapServer/3',
      fields: {
        parcelId: 'PARCELID',
        owner: ['OWNERNME1', 'OWNERNME2'],
        address: 'SITEADDRESS',
        acres: 'GROSSAC',
        marketValue: 'CNTASSDVAL',
        yearBuilt: 'RESYRBLT',
        propertyType: 'CLASSDSCRP',
      },
      recordUrl: () => 'https://app1.pinal.gov/search/parcel-search.aspx',
    },
  },
  {
    name: 'SantaCruz',
    bounds: [-111.368, 31.332, -110.451, 31.732],
    stateCopy: stateCopy(12),
    source: {
      url: 'https://services1.arcgis.com/ZrefO5k0ipEAOFhn/arcgis/rest/services/Parcels_Tile/FeatureServer/0',
      fields: {
        parcelId: 'APN',
        owner: ['OWNERNAME1', 'OWNERNAME2'],
        address: 'SITEADDR',
        acres: 'Acreage',
        marketValue: 'FCV',
      },
    },
  },
  {
    name: 'Yavapai',
    bounds: [-113.377, 33.867, -111.46, 35.552],
    stateCopy: stateCopy(13),
  },
  {
    name: 'Yuma',
    bounds: [-114.854, 32.006, -113.298, 33.485],
    stateCopy: stateCopy(14),
  },
]
