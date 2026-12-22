// The easiest file to customize: pin types, statuses and map sources.
// Types can also be added inside the app (More > Pin and area types).
export const TYPES = [
  // id, name, icon, color, kinds it is offered for, whether it gets "last checked"
  { id: 'camp', name: 'Camping site', icon: '⛺', color: '#2e7d32', kinds: ['point', 'area'] },
  { id: 'stand', name: 'My hunting stand', icon: '🪜', color: '#6d4c41', kinds: ['point'], check: true },
  { id: 'camera', name: 'Trail camera', icon: '📷', color: '#37474f', kinds: ['point'], check: true },
  { id: 'sign', name: 'Posted sign', icon: '🪧', color: '#f9a825', kinds: ['point'], check: true },
  { id: 'animal', name: 'Animal activity', icon: '🦌', color: '#8d6e63', kinds: ['point', 'area'] },
  { id: 'crossing', name: 'Water crossing', icon: '🌉', color: '#0277bd', kinds: ['point'] },
  { id: 'water', name: 'Stream or wetland', icon: '💧', color: '#0288d1', kinds: ['point', 'line', 'area'] },
  { id: 'season', name: 'Seasonal condition', icon: '🍂', color: '#ef6c00', kinds: ['point', 'area'] },
  { id: 'foodplot', name: 'Food plot', icon: '🌽', color: '#c0ca33', kinds: ['point', 'area'] },
  { id: 'trees', name: 'Planted trees', icon: '🌳', color: '#1b5e20', kinds: ['point', 'area'], species: true },
  { id: 'pasture', name: 'Pasture', icon: '🐄', color: '#7cb342', kinds: ['area'] },
  { id: 'otherstand', name: "Someone else's stand", icon: '❗', color: '#c62828', kinds: ['point'], check: true },
  { id: 'otherstuff', name: "Other people's stuff", icon: '🚩', color: '#d32f2f', kinds: ['point'], check: true },
  { id: 'corner', name: 'Survey corner', icon: '📐', color: '#ad1457', kinds: ['point'] },
  { id: 'boundary', name: 'Survey boundary', icon: '⬛', color: '#d500f9', kinds: ['area', 'line'] },
  { id: 'fence', name: 'Fence', icon: '🚧', color: '#ff6d00', kinds: ['line'], check: true },
  { id: 'gate', name: 'Gate', icon: '🚪', color: '#e65100', kinds: ['point'], check: true },
  { id: 'path', name: 'Trail or road', icon: '🥾', color: '#795548', kinds: ['line'] },
  { id: 'other', name: 'Other', icon: '📍', color: '#5e35b1', kinds: ['point', 'line', 'area'] }
];
// What the Draw button offers. Each one starts a line or an area of that type.
export const DRAW = [
  { type: 'fence', kind: 'line', text: 'Fence line' },
  { type: 'path', kind: 'line', text: 'Trail or road' },
  { type: 'water', kind: 'line', text: 'Stream' },
  { type: 'pasture', kind: 'area', text: 'Pasture' },
  { type: 'foodplot', kind: 'area', text: 'Food plot' },
  { type: 'trees', kind: 'area', text: 'Tree planting' }
];
export const SPECIES = ['Black locust', 'Apple', 'Pear', 'Peach', 'Pecan', 'Walnut', 'Chestnut', 'Oak', 'Redwood'];
export const STATUSES = ['Planned', 'In place', 'Needs work', 'Missing', 'Removed'];

const usgs = s => (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/${s}/MapServer/tile/${z}/${y}/${x}`;
const vermont = s => (z, x, y) => `https://maps.vcgi.vermont.gov/arcgis/rest/services/EGC_services/${s}/ImageServer/tile/${z}/${y}/${x}`;
// All are government maps. "max" is the closest zoom that is downloaded.
// "offline" maps are ticked to start with on the Offline maps screen.
export const MAPS = [
  { id: 'vt-aerial', name: 'Vermont aerial photo (sharpest)', max: 18, url: vermont('IMG_VCGI_CLR_WM_CACHE'), offline: true },
  { id: 'vt-ground', name: 'Bare ground shape (shows old roads, walls, streams)', max: 17, url: vermont('IMG_VCGI_LIDARHILLSHD_WM_CACHE_v1'), offline: true },
  { id: 'topo', name: 'Topographic', max: 16, url: usgs('USGSTopo'), offline: true },
  { id: 'aerial', name: 'U.S. aerial photo (outside Vermont)', max: 16, url: usgs('USGSImageryOnly') }
];
export const CREDIT = 'Maps: VCGI, USGS';
export const START_VIEW = [44.0, -72.7, 8];

// Vermont's statewide parcel layer. "fields" limits what is saved to the phone.
export const PARCELS = {
  url: 'https://services1.arcgis.com/BkFxaEFNwHqX3tAw/ArcGIS/rest/services/FS_VCGI_OPENDATA_Cadastral_VTPARCELS_poly_standardized_parcels_SP_v1/FeatureServer/0',
  fields: { OWNER1: 'Owner', OWNER2: 'Second owner', E911ADDR: 'Address', DESCPROP: 'Description', ACRESGL: 'Acres on tax list', SPAN: 'SPAN', TNAME: 'Town', GLYEAR: 'Tax list year' },
  label: 'Owner'
};
