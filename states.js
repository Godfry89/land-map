// Everything that differs between states: photos, property lines and posting rules.
// To add a state, add an entry here and teach stateAt() where it is.

// Where the Vermont and New Hampshire border (the Connecticut River) sits, every
// 0.05 degrees of latitude from 42.735. Taken from Vermont's parcel data. Close
// enough to choose a map or a rule, not to say which state a spot is legally in.
const RIVER = [-72.4628, -72.5169, -72.5472, -72.5525, -72.5265, -72.463, -72.4613, -72.4345, -72.4403, -72.4424, -72.4363, -72.4078, -72.4087, -72.4122, -72.3962, -72.3813, -72.3837, -72.3589, -72.3294, -72.3058, -72.2619, -72.2054, -72.1824, -72.1723, -72.1169, -72.1117, -72.0759, -72.0423, -72.0395, -72.0613, -72.0499, -72.0601, -71.9853, -71.7999, -71.6792, -71.6055, -71.5728, -71.5374, -71.5608, -71.5959, -71.6261, -71.5795, -71.5549, -71.5162, -71.5163, -71.5415];
export function stateAt(lat, lon) {
  if (lat < 42.69 || lat > 45.31 || lon < -73.45 || lon > (lat > 43.57 ? -70.97 : -70.55)) return null;
  const i = Math.min(RIVER.length - 1, Math.max(0, (lat - 42.735) / 0.05)), a = Math.floor(i), b = Math.min(a + 1, RIVER.length - 1);
  if (lon > RIVER[a] + (RIVER[b] - RIVER[a]) * (i - a)) return 'NH';
  return lat < 45.02 ? 'VT' : null;
}

export const STATES = {
  VT: {
    name: 'Vermont',
    parcels: [{
      url: 'https://services1.arcgis.com/BkFxaEFNwHqX3tAw/ArcGIS/rest/services/FS_VCGI_OPENDATA_Cadastral_VTPARCELS_poly_standardized_parcels_SP_v1/FeatureServer/0',
      fields: { OWNER1: 'Owner', OWNER2: 'Second owner', E911ADDR: 'Address', DESCPROP: 'Description', ACRESGL: 'Acres on tax list', SPAN: 'SPAN', TNAME: 'Town', GLYEAR: 'Tax list year' }
    }],
    find: { id: 'SPAN', address: 'E911ADDR', town: 'TNAME' }, idName: 'SPAN',
    signs: { feet: 400, corners: true, recording: true, rule: 'Vermont asks for a sign at each corner and no more than 400 feet between signs.', law: 'https://legislature.vermont.gov/statutes/section/10/119/05201' }
  },
  NH: {
    name: 'New Hampshire',
    // Towns with far too few parcels in the state's data (44 and 16 when checked in December 2026).
    // Small lots are missing there, so a big outline can carry one small lot's address.
    incomplete: ['LANCASTER', 'WILMOT'],
    parcels: [
      { url: 'https://nhgeodata.unh.edu/hosting/rest/services/Hosted/CAD_ParcelMosaic/FeatureServer/1', fields: { streetaddress: 'Address', town: 'Town', displayid: 'Parcel number' } },
      // Some towns have only loose lines instead of whole parcels.
      { url: 'https://nhgeodata.unh.edu/hosting/rest/services/Hosted/CAD_ParcelMosaic/FeatureServer/2', fields: {} }
    ],
    find: { id: 'displayid', address: 'streetaddress', town: 'town' }, idName: 'parcel number',
    signs: { feet: 300, gates: true, rule: 'New Hampshire asks for signs no more than 100 yards (300 feet) apart on all sides, and at gates, bars and commonly used entrances. Letters must be at least 2 inches tall, and each sign needs the name and address of the owner or lessee.', law: 'https://www.gc.nh.gov/rsa/html/LXII/635/635-4.htm' }
  }
};

const usgs = s => (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/${s}/MapServer/tile/${z}/${y}/${x}`;
const vermont = s => (z, x, y) => `https://maps.vcgi.vermont.gov/arcgis/rest/services/EGC_services/${s}/ImageServer/tile/${z}/${y}/${x}`;
const EDGE = 20037508.342789244;
const newHampshire = s => (z, x, y) => {
  const w = 2 * EDGE / 2 ** z, west = x * w - EDGE, north = EDGE - y * w;
  return `https://nhgeodata.unh.edu/image/rest/services/ImageServices/${s}/ImageServer/exportImage?bbox=${west},${north - w},${west + w},${north}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image`;
};
// Pick the state's own picture for each map square. Zoomed far out, use the national one.
const best = (vt, nh, us) => (z, x, y) => {
  if (z < 12) return us(z, x, y);
  const n = 2 ** z, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / n))) * 180 / Math.PI, st = stateAt(lat, (x + 0.5) / n * 360 - 180);
  return (st === 'NH' ? nh : st === 'VT' || z > 16 ? vt : us)(z, x, y);
};
// "max" is the closest zoom that is downloaded. "offline" maps start out ticked on the
// Offline maps screen. Saved squares are filed under "id", so never change an id.
export const MAPS = [
  { id: 'vt-aerial', name: 'Aerial photo (VT and NH, sharpest)', max: 18, url: best(vermont('IMG_VCGI_CLR_WM_CACHE'), newHampshire('NH_2021_2022_6in_RGB'), usgs('USGSImageryOnly')), offline: true },
  { id: 'vt-ground', name: 'Bare ground shape (VT and NH; shows old roads, walls, streams)', max: 17, url: best(vermont('IMG_VCGI_LIDARHILLSHD_WM_CACHE_v1'), newHampshire('LiDAR_Bare_Earth_multi_HS_NH_2022'), usgs('USGSShadedReliefOnly')), offline: true },
  { id: 'topo', name: 'Topographic', max: 16, url: usgs('USGSTopo'), offline: true },
  { id: 'aerial', name: 'U.S. aerial photo (other states)', max: 16, url: usgs('USGSImageryOnly') }
];
export const CREDIT = 'Maps: VCGI, NH GRANIT, USGS';
export const START_VIEW = [44.0, -72.0, 7];

// ---------- When the aerial photo was taken ----------
// Vermont's address always shows its newest statewide photo, so the year is also checked with the state (see vermontPhotoYear).
// Flight dates are from the state's own notes for each photo set.
export const VT_PHOTO = 2024;
const VT_FLOWN = { 2024: 'April 16 to June 1, 2024', 2023: 'April 13 to May 7, 2023' };
const CLEAREST = 'https://maps.vcgi.vermont.gov/arcgis/rest/services/EGC_services/IMG_VCGI_CLR_WM_CACHE/ImageServer';
// Returns { short, when, note } for the photo at a spot, or null when the chosen map is not a photo.
export function photoDate(mapId, zoom, state, year = VT_PHOTO) {
  if (mapId !== 'vt-aerial' && mapId !== 'aerial') return null;
  if (mapId === 'aerial' || zoom < 12) return { short: 'mixed years', when: 'Mixed years', note: (mapId === 'vt-aerial' ? 'Zoomed out this far, the app shows the national photo. Zoom in to see the state photo and its date. ' : '') + 'The national photo is pieced together from different years, and this service does not say which year is where.' };
  if (state === 'VT') return { short: VT_FLOWN[year] ? `spring ${year}` : String(year), when: VT_FLOWN[year] || String(year), note: 'Vermont took this photo over several weeks. The exact day for one spot is not given.' };
  if (state === 'NH') return { short: 'spring 2021 or 2022', when: 'Spring 2021 or spring 2022', note: 'New Hampshire took this photo over two springs. Its records do not say which year is where.' };
  return { short: 'unknown', when: 'Not known here', note: 'Photo dates are known for Vermont and New Hampshire only.' };
}
// Ask Vermont which year its photo is at a spot. Returns null if it does not say.
export async function vermontPhotoYear(lat, lon) {
  const r = await fetch(`${CLEAREST}/identify?${new URLSearchParams({ f: 'json', geometryType: 'esriGeometryPoint', geometry: JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }), returnGeometry: 'false', returnCatalogItems: 'true', pixelSize: '0.6' })}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`error ${r.status}`);
  const y = (await r.json()).catalogItems?.features?.[0]?.attributes?.YEAR;
  return y > 2000 && y < 2100 ? y : null;
}
