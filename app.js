import * as geo from './geo.js';
import * as db from './db.js';
import { SEASONS, seasonStatus } from './seasons.js';
import { TREES, SLOPES, FACING, WETNESS, REASONS, visits, resting, readyNow, zonesAt } from './forage.js';
import { PROBLEMS, isStand, sugarYear, tapsOf, tapsIn, tapTotal, openProblems } from './sugar.js';
import { shareable, forSharing, sharePackage, mergePlace, validPlace, nextTime, readBackup } from './share.js';
import { LAYERS, COLORS, WORDS, MAX_CELLS, cellAt, cellsIn, fetchLand } from './land.js';
import { toGPX, toKML, readFile, fetchParcels } from './files.js';
import { GROUPS, TYPES, DRAW, SPECIES, STATUSES } from './config.js';
import { OUTLINES } from './outlines.js';
import { TOWNS, PLACES } from './towns.js';
import * as streets from './streets.js';
import { parseSearch, matches, searchState, parseSpot, propertyAt, around } from './search.js';
import { STATES, stateAt, MAPS, CREDIT, START_VIEW, VT_PHOTO, photoDate, vermontPhotoYear } from './states.js';

const $ = id => document.getElementById(id);
// Build page elements. Text always goes in as text, never as HTML.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return e;
}
const btn = (text, onclick, cls = '') => h('button', { type: 'button', className: 'b ' + cls, onclick: guard(onclick) }, text);
const field = (label, input) => h('label', { className: 'f' }, label, input);
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const day = iso => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
const when = iso => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
let toastTimer;
function toast(text, ms = 3500) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, ms);
}
function guard(fn) {
  return async (...a) => {
    try { return await fn(...a); } catch (e) {
      console.error(e);
      toast(e.name === 'QuotaExceededError' ? 'The phone is out of storage. This was NOT saved.' : e.message || 'Something went wrong.', 7000);
    }
  };
}

// ---------- State ----------
const S = { map: MAPS[0].id, names: true, labelOff: [], labelOne: {}, parcels: true, owners: false, ownerField: 'Owner', hidden: [], types: [], parcelUrl: '', view: null, lastBackup: null, lastCopy: null, nagLater: null, orangeDay: '', recorded: '', state: '', draft: null, merged: null, landOn: [], landCells: {}, townsOn: true, streetsOn: true, streetCells: {}, photoYear: VT_PHOTO };
let features = new Map(), parcelSets = [], fix = null, follow = false, target = null, heading = null;
const saveS = k => db.put('settings', S[k], k);
const types = () => [...TYPES, ...S.types];
const typeOf = id => types().find(t => t.id === id) || TYPES.find(t => t.id === 'other');
const groupOf = t => GROUPS.some(g => g.id === t.group) ? t.group : 'land';
const typeName = id => typeOf(id).name;
const title = f => f.name || (f.species ? f.species : typeName(f.type));
const center = f => f.kind === 'point' ? f.coords[0] : f.kind === 'line' ? f.coords[Math.floor(f.coords.length / 2)]
  : f.coords.reduce((s, p) => [s[0] + p[0] / f.coords.length, s[1] + p[1] / f.coords.length], [0, 0]);
const size = f => f.kind === 'area' ? geo.fmtArea(geo.area(f.coords)) : f.kind === 'line' ? geo.fmtDist(geo.pathLength(f.coords)) : '';
const live = () => [...features.values()].filter(f => !f.deleted);
const lastCheck = f => f.checks?.length ? f.checks[f.checks.length - 1] : null;

// ---------- Map ----------
const map = L.map('map', { zoomControl: false, maxZoom: 20, minZoom: 4, tapHold: true }).setView(START_VIEW.slice(0, 2), START_VIEW[2]);
map.attributionControl.setPrefix(false);
L.control.scale({ metric: false, position: 'bottomleft' }).addTo(map);
map.createPane('parcels').style.zIndex = 350;
map.createPane('land').style.zIndex = 340;
map.createPane('streets').style.zIndex = 345;
map.createPane('roadnames').style.zIndex = 355;
map.getPane('roadnames').style.pointerEvents = 'none';
map.createPane('shade').style.zIndex = 360;
const landCanvas = L.canvas({ pane: 'land', padding: 0.3 }), landLayer = L.layerGroup().addTo(map);
const parcelCanvas = L.canvas({ pane: 'parcels', padding: 0.3 });
const parcelLayer = L.layerGroup().addTo(map), ownerLayer = L.layerGroup().addTo(map);
const shapeLayer = L.layerGroup().addTo(map), pinLayer = L.layerGroup().addTo(map), meLayer = L.layerGroup().addTo(map), drawLayer = L.layerGroup().addTo(map), signLayer = L.layerGroup().addTo(map), shadeLayer = L.layerGroup().addTo(map), foundLayer = L.layerGroup().addTo(map);

const tileKey = (id, z, x, y) => `${id}/${z}/${x}/${y}`;
// Use the downloaded copy of each map square if there is one, or the internet if not.
const StoredTiles = L.GridLayer.extend({
  createTile(c, done) {
    const img = document.createElement('img'), src = this.options.src;
    img.alt = '';
    db.get('tiles', tileKey(src.id, c.z, c.x, c.y)).catch(() => null).then(buf => {
      const url = buf ? URL.createObjectURL(new Blob([buf])) : src.url(c.z, c.x, c.y);
      img.onload = () => { if (buf) URL.revokeObjectURL(url); done(null, img); };
      img.onerror = () => { img.removeAttribute('src'); done(new Error('missing map square'), img); };
      img.src = url;
    });
    return img;
  }
});
let base;
function drawBase() {
  base?.remove();
  const src = MAPS.find(m => m.id === S.map) || MAPS[0];
  base = new StoredTiles({ src, maxNativeZoom: src.max, maxZoom: 20 }).addTo(map);
  drawCredit();
}
// The corner of the map says who made the map and, for a photo, when it was taken.
const photoHere = () => { const c = map.getCenter(); return photoDate(S.map, map.getZoom(), stateAt(c.lat, c.lng), S.photoYear); };
let credit = '';
function drawCredit() {
  const p = photoHere(), next = (p ? `<button type="button" id="photodate">Photo: ${p.short}</button> · ` : '') + CREDIT;
  if (next === credit) return;
  if (credit) map.attributionControl.removeAttribution(credit);
  map.attributionControl.addAttribution(credit = next);
}
map.on('moveend', drawCredit);
document.addEventListener('click', e => { if (e.target.id === 'photodate' && !drawing && !picking) guard(photoSheet)(); });
async function checkPhotoYear() {
  const c = map.getCenter(); if (stateAt(c.lat, c.lng) !== 'VT' || navigator.onLine === false) return;
  const y = await vermontPhotoYear(c.lat, c.lng).catch(e => { console.error('photo year', e); });
  if (y && y !== S.photoYear) { S.photoYear = y; await saveS('photoYear'); drawCredit(); }
}
async function photoSheet() {
  const show = () => { const p = photoHere(); if (!p) return sheet('Photo date', h('p', {}, 'The map you have on now is not a photo. Choose an aerial photo at the bottom of Filter.'));
    sheet('Photo date', h('p', {}, 'Taken: ', h('strong', {}, p.when)), h('p', { className: 'dim' }, p.note),
      S.photoYear !== VT_PHOTO && h('p', { className: 'warn' }, 'Vermont has replaced its photo since this app was updated. Any map you saved before that still shows the older photo.'),
      h('p', { className: 'dim' }, 'This is for the middle of the map. New trails, cuts, buildings and beaver ponds since then will not show.')); };
  show(); const was = S.photoYear; await checkPhotoYear(); if (S.photoYear !== was && $('photodate') && !$('sheet').hidden) show();
}
// Single-state view: cover everything outside the chosen state. Pins stay visible.
function drawShade() {
  shadeLayer.clearLayers();
  if (OUTLINES[S.state]) L.polygon([[[-85, -400], [-85, 400], [85, 400], [85, -400]], ...OUTLINES[S.state]], { pane: 'shade', stroke: true, color: '#1f3a2a', weight: 2, fillColor: '#e9ece1', fillOpacity: 0.93, interactive: false }).addTo(shadeLayer);
}
async function chooseState(st) {
  S.state = st; await saveS('state'); drawShade(); drawOwners(); drawTowns(); drawStreets();
  const c = map.getCenter();
  if (st && stateAt(c.lat, c.lng) !== st) { setFollow(false); map.fitBounds(L.latLngBounds(OUTLINES[st].flat())); }
}
function pinIcon(f) {
  const t = typeOf(f.type);
  const el = h('div', { className: 'pin' + (['Planned', 'Missing', 'Removed'].includes(f.status) ? ' off' : '') + (resting(f, today()) ? ' rest' : '') + (f.type === 'sapproblem' && f.fixed ? ' done' : '') }, h('span', {}, t.icon));
  el.style.background = t.color;
  return L.divIcon({ className: '', html: el, iconSize: [34, 34], iconAnchor: [17, 41], tooltipAnchor: [14, -24] });
}
// Name labels: `names` is the main switch, `labelOff` lists types with labels off,
// and `labelOne` holds single places set differently from their type.
const ownLabel = f => S.labelOne[f.id] ?? !S.labelOff.includes(f.type);
const saveLabels = async () => { await saveS('labelOff'); await saveS('labelOne'); await saveS('names'); drawFeatures(); };
async function labelTypes(ids, on) {
  S.labelOff = on ? S.labelOff.filter(i => !ids.includes(i)) : [...new Set([...S.labelOff, ...ids])];
  // Off means off for every place of the type. Turning it on keeps names that were hidden one at a time.
  for (const f of live()) if (ids.includes(f.type) && S.labelOne[f.id] !== false) delete S.labelOne[f.id];
  await saveLabels();
}
async function labelPlace(f, on) {
  if (on === !S.labelOff.includes(f.type)) delete S.labelOne[f.id]; else S.labelOne[f.id] = on;
  if (on && !S.names) { S.names = true; toast('Name labels are turned back on'); }
  await saveLabels();
}
function labelsSheet() {
  const again = async run => { const y = $('sheet').scrollTop; await run(); labelsSheet(); $('sheet').scrollTop = y; };
  const places = live(), one = places.filter(f => f.id in S.labelOne);
  sheet('Name labels', h('p', { className: 'dim' }, 'Turns names on or off. The pins, lines and areas stay on the map.'),
    check('Show names on my places', S.names, v => again(async () => { S.names = v; await saveLabels(); })),
    S.names ? GROUPS.map(g => {
      const used = types().filter(t => groupOf(t) === g.id && places.some(f => f.type === t.id)), ids = used.map(t => t.id), off = ids.filter(i => S.labelOff.includes(i)).length;
      if (!used.length) return null;
      const all = check(`All ${g.name}`, !off, v => again(() => labelTypes(ids, v)), g.icon); all.firstChild.indeterminate = off > 0 && off < ids.length;
      return [h('h3', {}, g.name), all, h('div', { className: 'dent' }, used.map(t => check(t.name, !S.labelOff.includes(t.id), v => again(() => labelTypes([t.id], v)), t.icon)))];
    }) : h('p', { className: 'dim' }, 'All names are off. Your choices come back when you turn this on.'),
    S.names && one.length > 0 && [h('h3', {}, 'Set one at a time'), one.map(f => check(title(f), ownLabel(f), v => again(() => labelPlace(f, v)), typeOf(f.type).icon))],
    h('p', { className: 'dim' }, 'To change just one place, tap it on the map and use "Show its name on the map".'), h('div', { className: 'row' }, btn('Back to Filter', layersSheet)));
}
function drawFeatures() {
  shapeLayer.clearLayers(); pinLayer.clearLayers();
  for (const f of live()) {
    if (S.hidden.includes(f.type) || f.id === drawing?.edit?.id) continue;
    const t = typeOf(f.type);
    const l = f.kind === 'point' ? L.marker(f.coords[0], { icon: pinIcon(f), title: title(f) }).addTo(pinLayer)
      : f.kind === 'line' ? L.polyline(f.coords, { color: t.color, weight: 5 }).addTo(shapeLayer)
        : L.polygon(f.coords, { color: t.color, weight: f.type === 'boundary' ? 4 : 3, fillOpacity: f.type === 'boundary' ? 0 : 0.25 }).addTo(shapeLayer);
    if (S.names && ownLabel(f)) l.bindTooltip(document.createTextNode(title(f)).textContent.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])),
      { permanent: true, className: 'nm', direction: f.kind === 'point' ? 'right' : 'center' });
    const tap = e => {
      if (picking) return;
      // While drawing, tapping a pin joins the line to that pin.
      if (drawing) { if (f.kind === 'point') addVertex([...f.coords[0]]); return; }
      L.DomEvent.stop(e); showFeature(f.id);
    };
    l.on('click', tap);
    // A wide invisible line on top makes thin lines easy to tap with a finger.
    if (f.kind === 'line') L.polyline(f.coords, { weight: 28, opacity: 0 }).on('click', tap).addTo(shapeLayer);
  }
}
function drawParcels() {
  parcelLayer.clearLayers();
  if (S.parcels) for (const set of parcelSets) for (const p of set.items)
    L.polyline(p.rings.map(r => p.kind === 'area' ? [...r, r[0]] : r), { renderer: parcelCanvas, color: '#ffd600', weight: 2, interactive: false }).addTo(parcelLayer);
  drawOwners();
}
function drawOwners() {
  ownerLayer.clearLayers();
  if (!S.parcels || !S.owners || !S.ownerField || map.getZoom() < 15) return;
  const v = map.getBounds(); let n = 0;
  for (const set of parcelSets) for (const p of set.items) {
    const name = p.props[S.ownerField] || (S.ownerField === 'Owner' && p.props.Address) || (S.ownerField === 'name' && p.name);
    if (!name || p.kind !== 'area') continue;
    const c = L.latLngBounds(p.rings[0]).getCenter();
    if (!v.contains(c) || (S.state && stateAt(c.lat, c.lng) !== S.state) || ++n > 120) continue;
    L.tooltip({ permanent: true, direction: 'center', className: 'own', pane: 'tooltipPane' }).setLatLng(c).setContent(h('span', {}, String(name))).addTo(ownerLayer);
  }
}
map.on('moveend', guard(() => { drawOwners(); const c = map.getCenter(); S.view = [c.lat, c.lng, map.getZoom()]; return saveS('view'); }));
map.on('dragstart', () => setFollow(false));
map.on('click', e => {
  const p = [e.latlng.lat, e.latlng.lng];
  if (drawing) return addVertex(p);
  if (picking) return;
  if (S.state && stateAt(...p) !== S.state) return;
  if (S.parcels) for (const set of parcelSets) for (const q of set.items)
    if (q.kind === 'area' && geo.inRings(p, q.rings)) return showParcel(q, set, p);
  if (S.landOn.length && landAt(p)) sheet('What the maps say here', landParts(p));
});
map.on('moveend', guard(() => drawLand()));
map.on('contextmenu', e => { if (!drawing && !picking) editFeature({ kind: 'point', coords: [[e.latlng.lat, e.latlng.lng]], how: 'placed on the map' }); });

// ---------- Location ----------
let lastFixAt = 0, onFix = null;
function startGPS() {
  if (!navigator.geolocation) return void ($('status').textContent = 'This device has no location service');
  navigator.geolocation.watchPosition(p => {
    const first = !fix;
    fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed };
    lastFixAt = Date.now();
    onFix?.(fix); drawMe(); showStatus(); updateNav();
    if (first && !S.view) { map.setView([fix.lat, fix.lon], 16); setFollow(true); }
    else if (follow) map.panTo([fix.lat, fix.lon]);
  }, e => {
    fix = null; lastFixAt = 0; drawMe(); updateNav();
    $('status').textContent = e.code === 1 ? 'Location is blocked. Allow it for this app in your phone settings.' : 'No GPS signal yet';
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
}
const stale = () => !fix || Date.now() - lastFixAt > 20000;
function showStatus() {
  if (!fix) return;
  $('status').textContent = (stale() ? `Old position, ${Math.round((Date.now() - lastFixAt) / 1000)} seconds ago` : `Accurate to about ${Math.round(fix.acc / geo.FT)} ft`) + (navigator.onLine ? '' : ' · offline');
}
setInterval(() => { if (stale()) { showStatus(); updateNav(); } }, 5000);
function drawMe() {
  meLayer.clearLayers();
  if (!fix) return;
  const p = [fix.lat, fix.lon];
  L.circle(p, { radius: fix.acc, color: '#1565c0', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(meLayer);
  L.circleMarker(p, { radius: 8, color: '#fff', weight: 3, fillColor: '#1565c0', fillOpacity: 1, interactive: false }).addTo(meLayer);
  if (target) L.polyline([p, target.pos], { color: '#d50000', weight: 3, dashArray: '8 8', interactive: false }).addTo(meLayer);
}
function setFollow(on) { follow = on; $('locate').classList.toggle('on', on); }
$('locate').onclick = () => {
  if (!fix) return toast('No location yet. Step into the open and wait a moment.');
  map.setView([fix.lat, fix.lon], Math.max(map.getZoom(), 16)); setFollow(true);
};
let wake;
async function stayAwake(on) {
  try { if (on) wake ||= await navigator.wakeLock?.request('screen'); else if (!target && !onFix) { await wake?.release(); wake = null; } } catch { wake = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wake = null; if (target || onFix) stayAwake(true); } });

// ---------- Take me back ----------
addEventListener('deviceorientationabsolute', e => {
  if (e.alpha == null) return;
  heading = (360 - e.alpha + (screen.orientation?.angle || 0)) % 360;
  if (target) updateNav();
});
function navigateTo(f) {
  target = { pos: center(f), name: title(f), acc: f.acc }; closeSheet(); stayAwake(true); drawMe(); updateNav();
  if (fix) map.fitBounds([[fix.lat, fix.lon], target.pos], { padding: [60, 120], maxZoom: 18 });
}
function updateNav() {
  if (!target === $('nag').hidden) showNag();
  $('nav').hidden = !target;
  if (!target) return;
  const stop = btn('Stop', () => { target = null; stayAwake(false); drawMe(); updateNav(); });
  if (stale()) return $('nav').replaceChildren(h('div', { className: 'arrow' }, '…'), h('div', {}, `Waiting for GPS to guide you to ${target.name}`), stop);
  const me = [fix.lat, fix.lon], d = geo.distance(me, target.pos), b = geo.bearing(me, target.pos);
  const dir = fix.speed > 0.7 && Number.isFinite(fix.heading) ? fix.heading : heading;
  const near = d < Math.max(fix.acc, target.acc || 0);
  const arrow = h('div', { className: 'arrow' }, near ? '◎' : '⬆');
  if (!near) arrow.style.transform = `rotate(${b - (dir ?? 0)}deg)`;
  $('nav').replaceChildren(arrow, h('div', {}, h('strong', {}, `${geo.fmtDist(d)} ${geo.compass(b)}`), h('br'), target.name,
    h('div', { className: 'dim' }, near ? 'You are within GPS accuracy. Look around you.' : dir == null ? 'No compass: arrow assumes the top of the phone points north' : 'Arrow is relative to the way the phone points')), stop);
}

// ---------- Sheets ----------
let onClose = null, typed = false;
// Forms call this, so that a stray Back or ✕ asks once before losing what was typed.
const keepTyping = () => { $('sheet').oninput = () => { typed = true; }; };
function leaveSheet() {
  if (typed) { typed = false; return toast('Not saved yet. Press again to close without saving.', 4000); }
  closeSheet();
}
function sheet(name, ...kids) {
  onClose?.(); onClose = null; typed = false; $('sheet').oninput = null;
  $('sheet').replaceChildren(h('header', {}, h('h2', {}, name), h('button', { className: 'x', ariaLabel: 'Close', onclick: leaveSheet }, '✕')), ...kids.flat(Infinity).filter(Boolean));
  $('sheet').hidden = false; $('sheet').scrollTop = 0;
}
function closeSheet() { onClose?.(); onClose = null; typed = false; $('sheet').hidden = true; }
function confirmSheet(name, text, yes, run, back) {
  sheet(name, h('p', {}, text), h('div', { className: 'row' }, btn('Cancel', back || closeSheet), btn(yes, run, 'bad')));
}
// The phone's Back button closes the open sheet instead of leaving the app.
history.replaceState({ root: 1 }, ''); history.pushState({}, '');
addEventListener('popstate', () => {
  if (!$('sheet').hidden) leaveSheet(); else if (drawing) { if (drawing.past.length && drawing.pts.length > 1) toast('Save or close your drawing first'); else leaveDraw(); } else if (picking) stopPick(); else return history.back();
  history.pushState({}, '');
});

// ---------- Adding pins ----------
let picking = null;
function pinSheet() {
  sheet('Add a pin',
    h('p', { className: 'dim' }, 'You can also press and hold anywhere on the map.'),
    h('div', { className: 'row' }, btn('Where I am standing', () => averageSheet(r => editFeature({ kind: 'point', ...r })), 'go')),
    h('div', { className: 'row' }, btn('Pick a spot on the map', () => pick('Move the map until the cross is on the spot', p => editFeature({ kind: 'point', coords: [p], how: 'placed on the map' })))));
}
function pick(text, done) {
  signLayer.clearLayers(); foundLayer.clearLayers(); closeSheet(); picking = done; setFollow(false); $('cross').hidden = false; $('draw').hidden = false;
  $('draw').replaceChildren(h('p', {}, text), h('div', { className: 'row' }, btn('Cancel', stopPick), btn('Use this spot', () => { const c = map.getCenter(), f = picking; stopPick(); f([c.lat, c.lng]); }, 'go')));
}
function stopPick() { picking = null; $('cross').hidden = true; $('draw').hidden = true; }
function averageSheet(done) {
  const fixes = [], bar = h('progress', { max: 30, value: 0 }), text = h('p', {}, 'Waiting for GPS…');
  const use = btn('Use it now', () => {
    const r = geo.averageFixes(fixes); if (!r) return;
    done({ coords: [r.pos], acc: r.acc, how: `average of ${r.used} GPS readings` });
  }, 'go');
  use.disabled = true;
  sheet('Stand still', h('p', {}, 'Hold the phone still over the spot. 30 seconds is good; longer helps under trees.'), bar, text, h('div', { className: 'row' }, btn('Cancel', closeSheet), use));
  const started = Date.now();
  onFix = f => {
    fixes.push(f); const r = geo.averageFixes(fixes);
    use.disabled = false; bar.value = (Date.now() - started) / 1000;
    text.textContent = `${fixes.length} readings · accurate to about ${Math.round(r.acc / geo.FT)} ft`;
  };
  if (!stale()) onFix(fix);
  stayAwake(true);
  onClose = () => { onFix = null; stayAwake(false); };
}

// ---------- Create and edit ----------
// Save a place, with any new photos, in one step: either all of it is saved or none of it.
async function store(f, photos = []) {
  const v = { ...f, updated: nextTime(features.get(f.id)?.updated) };
  await db.save({ features: [v], photos });
  features.set(v.id, v); drawFeatures(); showNag(); others?.postMessage('changed');
}
// The app may be open twice, such as in Chrome and from its icon. Pick up what the other one saved.
const others = 'BroadcastChannel' in window ? new BroadcastChannel('land-map') : null;
async function reloadPlaces() {
  if (!document.body.dataset.ready) return;
  const fresh = (await db.all('features')).filter(validPlace);
  if (fresh.length === features.size && fresh.every(f => features.get(f.id)?.updated === f.updated)) return;
  features = new Map(fresh.map(f => [f.id, f])); drawFeatures(); showNag();
}
if (others) others.onmessage = guard(reloadPlaces);
document.addEventListener('visibilitychange', guard(() => { if (document.visibilityState === 'visible') return reloadPlaces(); }));
// A foraging spot is any foraging type except an avoid zone.
const isSpot = t => groupOf(t) === 'foraging' && t.id !== 'avoid';
const dayOf = d => day(d + 'T12:00'); // midday, so the time zone cannot shift the date
function editFeature(d) {
  const old = d.id ? d : null, f = { type: '', name: '', notes: '', species: '', status: '', ...d };
  const name = h('input', { value: f.name, maxLength: 120, placeholder: 'Optional' }), notes = h('textarea', { value: f.notes });
  const species = h('input', { value: f.species, placeholder: 'For example, black locust', list: 'sp' });
  const status = h('select', {}, h('option', { value: '' }, 'Not set'), STATUSES.map(s => h('option', { value: s }, s))); status.value = f.status;
  const sp = h('div', {}, field('Kind of tree', species), h('datalist', { id: 'sp' }, SPECIES.map(s => h('option', { value: s }))));
  // Foraging spots start out private. Once the person touches the box, their choice stands.
  const priv = h('input', { type: 'checkbox', checked: !!f.private, onchange: () => touched = true }); let touched = !!old;
  const pickOne = (list, v) => { const e = h('select', {}, h('option', { value: '' }, 'Not set'), list.map(s => h('option', { value: s }, s))); e.value = v || ''; return e; };
  const hab = f.habitat || {}, trees = new Set(hab.trees), reason = pickOne(REASONS, f.reason), problem = pickOne(PROBLEMS, f.problem), slope = pickOne(SLOPES, hab.slope), facing = pickOne(FACING, hab.facing), wet = pickOne(WETNESS, hab.wet);
  const chip = t => { const e = h('button', { type: 'button', className: trees.has(t) ? 'on' : '', ariaPressed: String(trees.has(t)), onclick: () => { trees.has(t) ? trees.delete(t) : trees.add(t); e.className = trees.has(t) ? 'on' : ''; e.ariaPressed = String(trees.has(t)); } }, t); return e; };
  const habBox = h('div', {}, h('h3', {}, 'Habitat (optional)'), h('p', { className: 'dim' }, 'Trees nearby'), h('div', { className: 'chips' }, TREES.map(chip)), field('Slope', slope), field('Slope faces', facing), field('Wetness', wet));
  const why = field('Why avoid it', reason), wrong = field('What is wrong', problem), stat = field('Status', status);
  const grid = h('div', { className: 'types' });
  const paint = () => {
    const fits = types().filter(t => t.kinds.includes(f.kind) || t.id === f.type);
    grid.replaceChildren(...GROUPS.flatMap(g => {
      const l = fits.filter(t => groupOf(t) === g.id);
      return l.length ? [h('h3', {}, g.name), ...l.map(t =>
        h('button', { type: 'button', className: t.id === f.type ? 'on' : '', onclick: () => { f.type = t.id; if (!touched) priv.checked = isSpot(t); paint(); } }, h('i', {}, t.icon), t.name))] : [];
    }));
    const t = typeOf(f.type), spot = !!f.type && isSpot(t); sp.hidden = !t.species; habBox.hidden = !spot; why.hidden = f.type !== 'avoid'; wrong.hidden = f.type !== 'sapproblem'; stat.hidden = spot || ['avoid', 'sapproblem', 'maple', 'redmaple'].includes(f.type);
  };
  paint();
  sheet(old ? 'Edit' : f.kind === 'point' ? 'New pin' : f.kind === 'line' ? 'Save this line' : 'Save this area',
    size(f) && h('p', {}, h('strong', {}, size(f))), f.acc ? h('p', { className: 'dim' }, `Accurate to about ${Math.round(f.acc / geo.FT)} ft`) : null,
    grid, field('Name', name), sp, why, wrong, stat, habBox, field('Notes', notes), h('label', { className: 'c' }, priv, h('span', {}, '🔒 Private spot: leave out of files I share')),
    h('div', { className: 'row' }, btn('Cancel', closeSheet), btn('Save', async () => {
      if (!f.type) return toast('Choose a type first');
      const latest = old ? features.get(f.id) : null;
      const v = { ...f, ...latest, type: f.type, id: f.id || uid(), created: f.created || now(), checks: latest?.checks || f.checks || [],
        name: name.value.trim(), notes: notes.value.trim(), species: typeOf(f.type).species ? species.value.trim() : '', status: status.value, private: priv.checked };
      if (isSpot(typeOf(v.type))) v.habitat = { trees: TREES.filter(t => trees.has(t)), slope: slope.value, facing: facing.value, wet: wet.value };
      if (v.type === 'avoid') v.reason = reason.value;
      if (v.type === 'sapproblem') v.problem = problem.value;
      if (latest && latest.type !== v.type) v.idBy = null; // a different plant needs identifying again
      await store(v);
      if (!old && v.kind !== 'point') await clearDraft();
      if (S.hidden.includes(v.type)) { S.hidden = S.hidden.filter(t => t !== v.type); await saveS('hidden'); drawFeatures(); }
      toast('Saved'); showFeature(v.id);
    }, 'go')));
  keepTyping();
}
// ---------- Foraging spots ----------
const habitatText = f => { const x = f.habitat || {}; return [x.trees?.length && `Near ${x.trees.join(', ').toLowerCase()}`, x.slope, x.facing && `faces ${x.facing.toLowerCase()}`, x.wet].filter(Boolean).join(' · '); };
const idText = f => f.idBy ? `Identified by: ${f.idBy.how} (${day(f.idBy.at)})` : '❓ Unconfirmed: nobody has recorded how this was identified';
function identifySheet(f) {
  const how = h('input', { maxLength: 200, value: f.idBy?.how || '', placeholder: 'For example, field guide and spore print, or a person who knows it' });
  const save = async v => { await store({ ...features.get(f.id), idBy: v }); showFeature(f.id); };
  sheet('How was it identified?', field('Who or what identified it', how), h('p', { className: 'warn' }, 'This is only your own record. Into the Woods does not check it, and it never says whether anything is safe to eat.'),
    h('div', { className: 'row' }, btn('Cancel', () => showFeature(f.id)), btn('Save', () => { if (!how.value.trim()) throw new Error('Write how it was identified, or press Cancel.'); return save({ at: now(), how: how.value.trim() }); }, 'go')),
    f.idBy && h('div', { className: 'row' }, btn('Change back to unconfirmed', () => save(null))));
  keepTyping();
}
function harvestSheet(f) {
  const date = h('input', { type: 'date', value: today(), max: today() }), amount = h('input', { maxLength: 80, placeholder: 'For example, 2 quarts' }), note = h('textarea'), pics = h('input', { type: 'file', accept: 'image/*', multiple: true });
  sheet('Log a harvest', h('p', {}, title(f)), field('Date', date), field('Amount', amount), field('Notes', note), field('Photos (optional)', pics),
    h('div', { className: 'row' }, btn('Cancel', () => showFeature(f.id)), btn('Save harvest', async () => {
      if (!date.value || date.value > today()) throw new Error('Choose a date that is not in the future.');
      const e = { id: uid(), date: date.value, amount: amount.value.trim(), note: note.value.trim() }, shots = [];
      for (const x of pics.files) shots.push(await shrink(x));
      const v = features.get(f.id); await store({ ...v, log: [...(v.log || []), e] }, shots.map(x => ({ id: uid(), featureId: f.id, logId: e.id, at: now(), ...x }))); toast('Harvest saved'); showFeature(f.id);
    }, 'go')));
  keepTyping();
}
function removeVisit(f, e) {
  confirmSheet('Remove this harvest?', `${dayOf(e.date)} and any photos added with it will be removed.`, 'Remove', async () => {
    const gone = (await db.photosOf(f.id)).filter(p => p.logId === e.id).map(p => ({ id: p.id, featureId: f.id, at: now(), deleted: true }));
    const v = features.get(f.id); await store({ ...v, log: v.log.map(x => x.id === e.id ? { id: x.id, date: x.date, removed: true } : x) }, gone); showFeature(f.id);
  }, () => showFeature(f.id));
}
function spotParts(f, photos) {
  const until = h('input', { type: 'date', value: f.restUntil || '', ariaLabel: 'Do not pick again until' }), l = visits(f), zones = zonesAt(center(f), live());
  const rest = async v => { await store({ ...features.get(f.id), restUntil: v }); toast(v ? 'Rest date saved' : 'Rest date cleared'); showFeature(f.id); };
  return [zones.length > 0 && h('p', { className: 'box' }, h('strong', {}, '🚫 Inside an avoid zone: '), zones.map(z => z.reason || title(z)).join(', ')),
    resting(f, today()) && h('p', { className: 'box' }, h('strong', {}, `Resting. Do not pick until ${dayOf(f.restUntil)}.`)),
    h('p', { className: f.idBy ? '' : 'warn' }, idText(f)), habitatText(f) && h('p', {}, habitatText(f)),
    h('div', { className: 'row' }, btn('Log a harvest', () => harvestSheet(f), 'go'), btn(f.idBy ? 'Change identification' : 'Record identification', () => identifySheet(f))),
    h('h3', {}, 'Harvest log'), l.length ? l.map(e => { const n = photos.filter(p => p.logId === e.id).length; return h('div', { className: 'item' }, h('span', {}, [dayOf(e.date), e.amount].filter(Boolean).join(': '), (e.note || n > 0) && h('small', {}, [e.note, n > 0 && `${n} photo${n === 1 ? '' : 's'}`].filter(Boolean).join(' · '))), btn('Remove', () => removeVisit(f, e), 'bad')); }) : h('p', { className: 'dim' }, 'Nothing logged yet.'),
    h('h3', {}, 'Let it rest'), field('Do not pick again until', until), h('div', { className: 'row' }, btn('Save rest date', () => { if (!until.value) throw new Error('Choose a date first.'); return rest(until.value); }), f.restUntil && btn('Clear', () => rest('')))];
}
function readySheet() {
  const l = readyNow(live().filter(f => isSpot(typeOf(f.type))), today());
  sheet('Ready about now', h('p', { className: 'dim' }, 'Spots where you logged a harvest within two weeks of today\'s date in a past year. Weather shifts the timing, so treat it as a reason to go look.'),
    l.map(({ f, hits, resting: r }) => h('button', { className: 'item', onclick: guard(() => showFeature(f.id)) }, h('i', {}, typeOf(f.type).icon), h('span', {}, title(f), r && h('small', {}, h('strong', {}, `Resting until ${dayOf(f.restUntil)}`)), h('small', {}, hits.map(e => [dayOf(e.date), e.amount].filter(Boolean).join(': ')).join(' · ')), !f.idBy && h('small', {}, 'Unconfirmed')))),
    !l.length && h('p', {}, 'Nothing yet. Log your harvests, including past years you remember, and spots will show up here at the right time of year.'), h('div', { className: 'row' }, btn('Back to list', listSheet)));
}
// ---------- Sugaring ----------
const tapText = t => [`${t.taps.toLocaleString('en-US')} tap${t.taps === 1 ? '' : 's'}`, t.tapped && `tapped ${dayOf(t.tapped)}`, t.pulled && `pulled ${dayOf(t.pulled)}`].filter(Boolean).join(' · ');
function tapSheet(f, year, back) {
  const has = tapsIn(f, year), last = tapsOf(f).find(t => t.year < year);
  const y = h('input', { type: 'number', inputMode: 'numeric', value: year, min: 1900, max: 2200, onchange: () => { if (+y.value >= 1900 && +y.value <= 2200) tapSheet(f, +y.value, back); } });
  const n = h('input', { type: 'number', inputMode: 'numeric', min: 0, step: 1, value: has?.taps ?? last?.taps ?? '' }), tapped = h('input', { type: 'date', value: has?.tapped || '' }), pulled = h('input', { type: 'date', value: has?.pulled || '' });
  const put = async t => { const v = features.get(f.id); await store({ ...v, taps: [...(v.taps || []).filter(x => x.year !== year), { year, at: now(), ...t }] }); back(); };
  sheet('Taps', h('p', {}, title(f)), field('Sugaring year', y), field('Number of taps', n), !has && last && h('p', { className: 'dim' }, `Filled in from ${last.year}. Change it if it is different.`), field('Date tapped', tapped), field('Date pulled', pulled),
    h('div', { className: 'row' }, btn('Cancel', back), btn('Save taps', async () => {
      if (+y.value !== year) throw new Error('Check the year.');
      const taps = Number(n.value); if (n.value === '' || !Number.isInteger(taps) || taps < 0) throw new Error('Enter the number of taps as a whole number.');
      if (tapped.value && pulled.value && pulled.value < tapped.value) throw new Error('The pulled date is before the tapped date.');
      await put({ taps, tapped: tapped.value, pulled: pulled.value }); toast('Taps saved');
    }, 'go')), has && h('div', { className: 'row' }, btn(`Remove the ${year} record`, () => put({ removed: true }), 'bad')));
  keepTyping();
}
function standParts(f) {
  const l = tapsOf(f), y = sugarYear(today()), back = () => showFeature(f.id);
  return [h('h3', {}, 'Taps'), h('div', { className: 'row' }, btn(tapsIn(f, y) ? `Change ${y} taps` : `Add ${y} taps`, () => tapSheet(f, y, back), 'go')),
    l.map(t => h('button', { className: 'item', onclick: guard(() => tapSheet(f, t.year, back)) }, h('span', {}, String(t.year), h('small', {}, tapText(t)))))];
}
function problemParts(f) {
  const fix = async v => { await store({ ...features.get(f.id), fixed: v }); toast(v ? 'Marked fixed' : 'Open again'); showFeature(f.id); };
  return [h('p', { className: 'box' }, h('strong', {}, f.fixed ? `✓ Fixed ${day(f.fixed)}` : 'Not fixed yet')), h('div', { className: 'row' }, f.fixed ? btn('Not fixed after all', () => fix(null)) : btn('Mark fixed', () => fix(now()), 'go'))];
}
function sugarSheet(year = sugarYear(today())) {
  const all = live(), t = tapTotal(all, year), me = !stale() && [fix.lat, fix.lon], away = f => me ? geo.distance(me, center(f)) : 0;
  const bad = openProblems(all).sort((a, b) => away(a) - away(b)), lines = all.filter(f => f.type === 'tubing');
  const row = (f, text) => h('button', { className: 'item', onclick: guard(() => showFeature(f.id)) }, h('i', {}, typeOf(f.type).icon), h('span', {}, title(f), h('small', {}, text)));
  sheet('Sugaring', h('div', { className: 'row' }, btn(`‹ ${year - 1}`, () => sugarSheet(year - 1)), btn(`${year + 1} ›`, () => sugarSheet(year + 1))),
    h('p', {}, h('strong', {}, `${t.total.toLocaleString('en-US')} taps in ${year}`), ` · ${t.counted} of ${t.stands.length} stand${t.stands.length === 1 ? '' : 's'} counted`),
    lines.length > 0 && h('p', {}, `${geo.fmtDist(lines.reduce((n, f) => n + geo.pathLength(f.coords), 0))} of tubing on the map`),
    h('h3', {}, `Line problems to fix (${bad.length})`), bad.length ? bad.map(f => row(f, [f.problem, me && geo.fmtDist(away(f)) + ' away', `found ${day(f.created)}`].filter(Boolean).join(' · '))) : h('p', { className: 'dim' }, 'None open. Add one with Pin, then Line problem.'),
    h('h3', {}, 'Stands'), t.stands.length ? t.stands.map(f => row(f, tapsIn(f, year) ? tapText(tapsIn(f, year)) : `No count for ${year}`)) : h('p', { className: 'dim' }, 'None yet. Draw a maple stand, or pin a single tree.'),
    t.stands.length > 1 && h('p', { className: 'dim' }, 'If you pin a tree that is inside a stand, count its taps in only one of them.'), h('div', { className: 'row' }, btn('Back to list', listSheet)));
}
// ---------- Hunting seasons ----------
// The state being used: the one chosen in Filter, else where the phone is, else where the map is.
const here = () => S.state || (stale() ? stateAt(map.getCenter().lat, map.getCenter().lng) : stateAt(fix.lat, fix.lon)) || '';
function seasonsSheet() {
  const mine = here(), order = Object.keys(SEASONS).filter(k => !S.state || k === S.state).sort((a, b) => (b === mine) - (a === mine));
  const rows = (l, text) => l.map(r => h('div', { className: 'item' }, h('span', {}, r.name, h('small', {}, text(r)), r.note && h('small', {}, r.note))));
  sheet('Hunting seasons', h('p', { className: 'box' }, h('strong', {}, '🦺 Wear bright orange in the woods whenever any hunting is open, '), 'even if you are only foraging. Put it on your dog too.'),
    order.map(k => {
      const s = SEASONS[k], x = seasonStatus(k, today());
      return [h('h3', {}, s.name), x.when === 'old' ? h('p', { className: 'warn' }, `These dates ended ${dayOf(s.to)} and are out of date, so they are not shown. Use the state's page below.`)
        : x.when === 'early' ? h('p', { className: 'warn' }, `This list starts ${dayOf(s.from)}. Some seasons are open before then. Use the state's page below.`)
          : [h('p', {}, h('strong', {}, 'Open today')), x.open.length ? rows(x.open, r => `Until ${dayOf(r.to)}`) : h('p', {}, 'Nothing on this list. Other hunting may still be open.'),
            x.next.length > 0 && h('details', {}, h('summary', {}, 'Coming up'), rows(x.next, r => `${dayOf(r.from)} to ${dayOf(r.to)}`))],
      h('p', { className: 'dim' }, `Covers ${dayOf(s.from)} to ${dayOf(s.to)}. Copied ${dayOf(s.checked)} from the ${s.source}. ${s.missing} Dates can differ by area and can change. `, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, 'Open the state\'s page'))];
    }), h('p', { className: 'warn' }, 'This is a safety reminder, not a rule book. Do not use it to decide whether you may hunt.'));
}
// Once a day, when a deer, bear or turkey season is open where the phone is.
async function orangeReminder() {
  const st = here(); if (!st || S.orangeDay === today()) return;
  const r = seasonStatus(st, today()).open.filter(x => x.main); if (!r.length) return;
  S.orangeDay = today(); await saveS('orangeDay'); toast(`🦺 Wear orange in the woods. Open now in ${SEASONS[st].name}: ${r.map(x => x.name).join('; ')}.`, 9000);
}

async function showFeature(id) {
  const f = features.get(id); if (!f || f.deleted) return closeSheet();
  const t = typeOf(f.type), c = center(f), photos = (await db.photosOf(id)).filter(p => !p.deleted).sort((a, b) => b.at.localeCompare(a.at)), urls = [];
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: guard(async () => {
    const n = file.files.length, shots = [];
    for (const x of file.files) shots.push({ id: uid(), featureId: id, at: now(), ...await shrink(x) });
    await store(features.get(id), shots); toast(n > 1 ? 'Photos saved' : 'Photo saved'); showFeature(id);
  }) });
  const info = [f.private && '🔒 Private', t.name, f.species, f.status].filter(Boolean).join(' · ');
  sheet(`${t.icon} ${title(f)}`, h('p', {}, info), size(f) && h('p', {}, h('strong', {}, size(f)), f.kind === 'area' ? ` · ${geo.fmtDist(geo.pathLength(f.coords, true))} around` : ''),
    f.reason && h('p', {}, f.reason), f.type === 'sapproblem' && f.problem && h('p', {}, f.problem), f.notes && h('p', {}, f.notes),
    h('p', { className: 'dim' }, `${c[0].toFixed(6)}, ${c[1].toFixed(6)}`, f.acc ? ` · accurate to about ${Math.round(f.acc / geo.FT)} ft` : '', f.how ? ` · ${f.how}` : '', h('br'), `Added ${when(f.created)}`),
    h('div', { className: 'row' }, btn('Take me there', () => navigateTo(f), 'go'), btn('Show on map', () => { closeSheet(); setFollow(false); f.kind === 'point' ? map.setView(c, Math.max(17, map.getZoom())) : map.fitBounds(f.coords, { padding: [30, 60] }); })),
    h('div', { className: 'row' }, btn('Edit details', () => editFeature(f)), btn(f.kind === 'point' ? 'Move' : 'Edit shape', () => f.kind === 'point' ? movePin(f) : startDraw(f)), btn('Delete', () =>
      confirmSheet('Delete this?', `"${title(f)}", its history and its ${photos.length} photo(s) will be removed from this device.`, 'Delete', async () => {
        const gone = { id, deleted: true, updated: nextTime(features.get(id)?.updated) };
        await db.save({ features: [gone] }); features.set(id, gone); others?.postMessage('changed'); if (target) { target = null; updateNav(); drawMe(); } drawFeatures(); closeSheet(); toast('Deleted');
      }, () => showFeature(id)), 'bad')),
    check('Show its name on the map', S.names && ownLabel(f), v => labelPlace(f, v)),
    isSpot(t) && spotParts(f, photos), isStand(f) && standParts(f), f.type === 'sapproblem' && problemParts(f),
    h('h3', {}, 'Photos'), file, h('div', { className: 'row' }, btn('Add photo', () => file.click())),
    h('div', { className: 'photos' }, photos.map(p => {
      const u = URL.createObjectURL(new Blob([p.data], { type: 'image/jpeg' })); urls.push(u);
      const img = h('img', { src: u, alt: `Photo from ${when(p.at)}`, onclick: () => img.classList.toggle('big') });
      return h('figure', {}, img, h('figcaption', {}, p.logId && `Harvest ${dayOf(f.log?.find(e => e.id === p.logId)?.date || today())}. `, p.taken && Math.abs(new Date(p.at) - new Date(p.taken)) > 3600000 ? `File dated ${when(p.taken)}, added ${day(p.at)}` : when(p.at), ' ', btn('Remove', () =>
        confirmSheet('Remove this photo?', 'It will be removed from this app.', 'Remove', async () => { await store(features.get(id), [{ id: p.id, featureId: id, at: now(), deleted: true }]); showFeature(id); }, () => showFeature(id)), 'bad')));
    })),
    (t.check || f.checks?.length > 0) && [h('h3', {}, 'Check history'), checkForm(f), f.checks?.length ? h('table', {}, [...f.checks].reverse().map(k => h('tr', {}, h('td', {}, when(k.at)), h('td', {}, [k.status, k.note].filter(Boolean).join(': ') || 'Checked', k.away ? h('div', { className: 'dim' }, `Logged ${geo.fmtDist(k.away)} from the pin`) : '')))) : h('p', { className: 'dim' }, 'Never checked')]);
  onClose = () => urls.forEach(u => URL.revokeObjectURL(u));
}
function checkForm(f) {
  const status = h('select', { ariaLabel: 'Status' }, STATUSES.map(s => h('option', { value: s }, s))); status.value = f.status && f.status !== 'Planned' ? f.status : 'In place';
  const note = h('input', { placeholder: 'Note (optional)', ariaLabel: 'Note' });
  return h('div', {}, status, note, h('div', { className: 'row' }, btn('Log a check now', async () => {
    const v = features.get(f.id), k = { at: now(), status: status.value, note: note.value.trim() };
    if (!stale()) k.away = geo.distance([fix.lat, fix.lon], center(v));
    await store({ ...v, status: k.status, checks: [...(v.checks || []), k] }); toast('Check saved'); showFeature(f.id);
  })));
}
async function shrink(file) {
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error('This photo type could not be read. Try a JPEG.'); }
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  if (!blob) throw new Error('This photo could not be saved.');
  return { data: await blob.arrayBuffer(), taken: new Date(file.lastModified).toISOString() };
}
function movePin(f) {
  const save = async r => { const v = { ...features.get(f.id), acc: undefined, ...r }; await store(v); toast('Moved'); showFeature(f.id); };
  sheet('Move this pin', h('div', { className: 'row' }, btn('To where I am standing', () => averageSheet(guard(save)), 'go')),
    h('div', { className: 'row' }, btn('To a spot on the map', () => { map.setView(f.coords[0], Math.max(17, map.getZoom())); pick('Move the map until the cross is on the new spot', guard(p => save({ coords: [p], how: 'placed on the map' }))); })));
}

// ---------- Measuring and drawing ----------
let drawing = null;
function drawSheet() {
  const start = (d, t) => btn(t, () => startDraw(null, d));
  const d = S.draft;
  sheet('Draw or measure', d && h('div', { className: 'box' }, h('strong', {}, 'You have an unfinished drawing'), h('div', {}, `${d.want.text || (d.edit ? title(features.get(d.edit) || { type: 'other' }) : d.area ? 'Area' : 'Line')}, ${d.pts.length} points`), h('div', { className: 'row' }, btn('Continue', continueDraft, 'go'), btn('Throw away', async () => { await clearDraft(); drawSheet(); }, 'bad'))),
    h('h3', {}, 'Draw and save'), h('div', { className: 'types' }, DRAW.map(d =>
    h('button', { type: 'button', onclick: guard(() => startDraw(null, d)) }, h('i', {}, typeOf(d.type).icon), d.text))),
    h('div', { className: 'row' }, start({ kind: 'line' }, 'Other line'), start({ kind: 'area' }, 'Other area')),
    h('h3', {}, 'Just measure'), h('div', { className: 'row' }, start({ kind: 'line', measure: true }, 'Distance'), start({ kind: 'area', measure: true }, 'Area')),
    h('p', { className: 'dim' }, 'To change something already drawn, tap it on the map and choose Edit shape.'));
}
function startDraw(edit, want = {}) {
  signLayer.clearLayers(); foundLayer.clearLayers(); closeSheet(); setFollow(false);
  drawing = { pts: edit ? edit.coords.map(p => [...p]) : [], area: (edit || want).kind === 'area', edit, want, past: [] };
  if (edit) map.fitBounds(edit.coords, { padding: [40, 160] });
  drawFeatures(); paintDraw();
}
// The drawing is kept as it is made, so a closed app or a stray tap does not lose it.
async function saveDraft() {
  const d = drawing; if (d && d.past.length && d.pts.length > 1) { S.draft = { pts: d.pts, area: d.area, edit: d.edit?.id || '', want: d.want }; await saveS('draft'); }
}
async function clearDraft() { if (S.draft) { S.draft = null; await saveS('draft'); } }
function continueDraft() {
  const d = S.draft, edit = d.edit ? features.get(d.edit) : null;
  if (d.edit && (!edit || edit.deleted)) return clearDraft();
  startDraw(edit, { ...d.want, kind: d.area ? 'area' : 'line' });
  drawing.pts = d.pts.map(p => [...p]); drawing.past = [edit ? edit.coords.map(p => [...p]) : []];
  map.fitBounds(drawing.pts, { padding: [40, 160] }); paintDraw();
}
async function leaveDraw() {
  const d = drawing; stopDraw();
  if (d.want.measure) return clearDraft();
  if (S.draft && d.past.length && d.pts.length > 1) toast('Not saved yet. To finish it, tap Draw, then Continue.', 5000);
}
function stopDraw() { drawing = null; drawLayer.clearLayers(); $('draw').hidden = true; drawFeatures(); }
// Remember the shape before each change, so Undo steps back through all of them.
const remember = () => drawing.past.push(drawing.pts.map(p => [...p]));
function addVertex(p) { remember(); drawing.pts.push(p); paintDraw(); }
function measureText() {
  const { pts, area } = drawing;
  if (area) return pts.length < 3 ? 'Tap at least 3 corners' : geo.selfCrosses(pts) ? 'The outline crosses itself. Drag a corner to fix it.' : `${geo.fmtArea(geo.area(pts))} · ${geo.fmtDist(geo.pathLength(pts, true))} around`;
  return pts.length < 2 ? (pts.length ? 'Tap the next point' : 'Tap the map where it starts') : geo.fmtDist(geo.pathLength(pts));
}
function paintDraw() {
  const d = drawing, text = h('strong', {}, measureText()); guard(saveDraft)();
  drawLayer.clearLayers();
  const shape = (d.area ? L.polygon : L.polyline)(d.pts, { color: '#d50000', weight: 3, fillOpacity: 0.15, interactive: false }).addTo(drawLayer);
  d.pts.forEach((p, i) => {
    const m = L.marker(p, { draggable: true, icon: L.divIcon({ className: 'vx', iconSize: [20, 20] }) }).addTo(drawLayer);
    m.on('dragstart', remember);
    m.on('drag', () => { const q = m.getLatLng(); d.pts[i] = [q.lat, q.lng]; shape.setLatLngs(d.pts); text.textContent = measureText(); });
    m.on('dragend', paintDraw);
  });
  // The small dots halfway along each side add a new corner when dragged.
  if (d.pts.length > 1) d.pts.forEach((p, i) => {
    if (i === d.pts.length - 1 && (!d.area || d.pts.length < 3)) return;
    const q = d.pts[(i + 1) % d.pts.length];
    const m = L.marker([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], { draggable: true, zIndexOffset: -500, icon: L.divIcon({ className: 'mid', iconSize: [14, 14] }) }).addTo(drawLayer);
    m.on('dragstart', () => { remember(); d.pts.splice(i + 1, 0, [0, 0]); });
    m.on('drag', () => { const c = m.getLatLng(); d.pts[i + 1] = [c.lat, c.lng]; shape.setLatLngs(d.pts); text.textContent = measureText(); });
    m.on('dragend', paintDraw);
  });
  const bad = d.area ? d.pts.length < 3 || geo.selfCrosses(d.pts) : d.pts.length < 2;
  const save = btn('Save', async () => {
    const pts = d.pts, kind = d.area ? 'area' : 'line', edit = d.edit;
    if (edit) { await store({ ...features.get(edit.id), coords: pts, kind }); stopDraw(); await clearDraft(); toast('Shape saved'); return showFeature(edit.id); }
    stopDraw(); editFeature({ kind, type: d.want.type || '', coords: pts });
  }, 'go'); save.disabled = bad;
  $('draw').hidden = false;
  $('draw').replaceChildren(...[h('div', { className: 'dim' }, d.edit ? title(d.edit) : d.want.text || (d.want.measure ? 'Measuring' : 'Drawing')), h('div', {}, text),
    d.pts.length > 1 && h('div', { className: 'dim' }, 'Drag a dot to adjust. Drag a small dot to add a bend.'),
    h('div', { className: 'row' },
      btn('Add my spot', () => stale() ? toast('No current GPS position') : addVertex([fix.lat, fix.lon])),
      btn('Undo', () => { if (d.past.length) d.pts = d.past.pop(); paintDraw(); })),
    h('div', { className: 'row' }, btn('Close', leaveDraw), save)].filter(Boolean));
}

// ---------- List ----------
let listSort = 'near', listText = '';
function listSheet() {
  const box = h('div'), q = h('input', { type: 'search', placeholder: 'Search names, notes, trees', value: listText, ariaLabel: 'Search', oninput: () => { listText = q.value; paint(); } });
  const sort = h('select', { ariaLabel: 'Sort', onchange: () => { listSort = sort.value; paint(); } }, h('option', { value: 'near' }, 'Nearest first'), h('option', { value: 'new' }, 'Newest first'), h('option', { value: 'check' }, 'Longest since checked')); sort.value = listSort;
  const paint = () => {
    const me = fix && [fix.lat, fix.lon], s = listText.toLowerCase();
    let l = live().filter(f => !S.hidden.includes(f.type) && [title(f), f.notes, habitatText(f), f.reason, f.problem, f.species, f.status, typeName(f.type)].join(' ').toLowerCase().includes(s));
    if (listSort === 'check') l = l.filter(f => typeOf(f.type).check).sort((a, b) => (lastCheck(a)?.at || '').localeCompare(lastCheck(b)?.at || ''));
    else if (listSort === 'near' && me) l.sort((a, b) => geo.distance(me, center(a)) - geo.distance(me, center(b)));
    else l.sort((a, b) => b.created.localeCompare(a.created));
    box.replaceChildren(...l.map(f => h('button', { className: 'item', onclick: guard(() => showFeature(f.id)) }, h('i', {}, typeOf(f.type).icon), h('span', {}, title(f),
      h('small', {}, [f.private && '🔒', resting(f, today()) && `resting until ${dayOf(f.restUntil)}`, isSpot(typeOf(f.type)) && !f.idBy && 'unconfirmed', isStand(f) && tapsOf(f)[0] && `${tapsOf(f)[0].taps} taps in ${tapsOf(f)[0].year}`, f.type === 'sapproblem' && [f.problem, f.fixed ? 'fixed' : 'not fixed'].filter(Boolean).join(', '), size(f), me && geo.fmtDist(geo.distance(me, center(f))) + ' away', f.status, typeOf(f.type).check && (lastCheck(f) ? `checked ${day(lastCheck(f).at)}` : 'never checked')].filter(Boolean).join(' · '))))));
    if (!l.length) box.append(h('p', { className: 'dim' }, live().length ? 'Nothing matches. Types turned off in Filter are not listed.' : 'Nothing saved yet.'));
  };
  paint(); sheet('My places', live().some(f => isSpot(typeOf(f.type))) && h('div', { className: 'row' }, btn('🧺 Ready about now', readySheet)), live().some(f => typeOf(f.type).group === 'sugaring') && h('div', { className: 'row' }, btn('🍁 Taps and line problems', () => sugarSheet())), q, sort, box);
}

// ---------- Filter ----------
const check = (label, on, change, icon) => h('label', { className: 'c' }, h('input', { type: 'checkbox', checked: on, onchange: guard(e => change(e.target.checked)) }), h('span', {}, icon ? icon + ' ' : '', label));
const openGroups = new Set();
function layersSheet() {
  const counts = {}; for (const f of live()) counts[f.type] = (counts[f.type] || 0) + 1;
  const setAll = async hidden => { const y = $('sheet').scrollTop; S.hidden = hidden; await saveS('hidden'); drawFeatures(); layersSheet(); $('sheet').scrollTop = y; };
  const ids = g => types().filter(t => groupOf(t) === g).map(t => t.id);
  const groupBlock = g => {
    const mine = ids(g.id), off = mine.filter(i => S.hidden.includes(i)).length, open = openGroups.has(g.id), n = mine.reduce((a, i) => a + (counts[i] || 0), 0);
    const all = check(`${g.name} (${n})`, !off, v => setAll(v ? S.hidden.filter(i => !mine.includes(i)) : [...new Set([...S.hidden, ...mine])]), g.icon);
    all.firstChild.indeterminate = off > 0 && off < mine.length;
    return h('div', { className: 'group' }, h('div', { className: 'ghead' }, all,
      btn('Only', () => setAll(types().map(t => t.id).filter(i => !mine.includes(i) && !ids('land').includes(i))), 'sm'),
      h('button', { type: 'button', className: 'b sm', ariaLabel: `${open ? 'Close' : 'Open'} ${g.name}`, ariaExpanded: String(open), onclick: () => { open ? openGroups.delete(g.id) : openGroups.add(g.id); setAll(S.hidden); } }, open ? '▴' : '▾')),
      open && h('div', { className: 'gbody' }, types().filter(t => mine.includes(t.id)).map(t => check(`${t.name} (${counts[t.id] || 0})`, !S.hidden.includes(t.id), v => setAll(v ? S.hidden.filter(x => x !== t.id) : [...S.hidden, t.id]), t.icon))));
  };
  const fields = new Set(); for (const s of parcelSets) for (const p of s.items.slice(0, 50)) Object.keys(p.props).forEach(k => fields.add(k));
  const own = h('select', { onchange: guard(async () => { S.ownerField = own.value; await saveS('ownerField'); drawOwners(); }) }, h('option', { value: '' }, 'Choose…'), [...fields].sort().map(k => h('option', { value: k }, k))); own.value = S.ownerField;
  sheet('Filter',
    check('Show names on my places', S.names, async v => { S.names = v; await saveLabels(); }), h('div', { className: 'row' }, btn('Choose which names show', labelsSheet)), streetParts(),
    h('h3', {}, 'Pins and areas'), h('div', { className: 'row' }, btn('Show all', () => setAll([])), btn('Hide all', () => setAll(types().map(t => t.id)))),
    GROUPS.map(groupBlock), h('p', { className: 'dim' }, '"Only" shows that group plus Land and access, so your boundary, signs and hazards stay on the map.'),
    h('h3', {}, 'Land layers'), h('div', { className: 'row' }, btn(`Wetlands, floods and soil${S.landOn.length ? ` (${S.landOn.length} on)` : ''}`, landSheet)),
    h('h3', {}, 'Property lines'),
    parcelSets.length ? [check('Show property lines', S.parcels, async v => { S.parcels = v; await saveS('parcels'); drawParcels(); }),
      fields.size ? [check('Show a label on each property when zoomed in', S.owners, async v => { S.owners = v; await saveS('owners'); drawOwners(); }), field('Label to show (often the owner)', own)] : null]
      : [h('p', { className: 'dim' }, 'None added yet.'), h('div', { className: 'row' }, btn('Add property lines', parcelsSheet))],
    h('h3', {}, 'State to show'), [['', 'Vermont and New Hampshire'], ...Object.entries(STATES).map(([k, v]) => [k, v.name + ' only'])].map(([k, t]) => h('label', { className: 'c' }, h('input', { type: 'radio', name: 'st', checked: S.state === k, onchange: guard(() => chooseState(k)) }), h('span', {}, t))),
    h('h3', {}, 'Map'), MAPS.map(m => h('label', { className: 'c' }, h('input', { type: 'radio', name: 'm', checked: S.map === m.id, onchange: guard(async () => { S.map = m.id; await saveS('map'); drawBase(); }) }), h('span', {}, m.name))),
    photoHere() && h('div', { className: 'row' }, btn('When was this photo taken?', photoSheet)));
}

// ---------- Property lines ----------
const box = () => { const b = map.getBounds(); return { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() }; };
function parcelsSheet() {
  const url = h('input', { type: 'url', value: Object.values(STATES).some(t => t.parcels[0].url === S.parcelUrl) ? '' : S.parcelUrl, placeholder: 'https://…/MapServer/0' }), msg = h('p', { className: 'dim' });
  const file = h('input', { type: 'file', hidden: true, onchange: guard(async () => { const x = file.files[0], items = readFile(await x.text()).filter(i => i.kind !== 'point'); if (!items.length) throw new Error('That file has no lines or outlines.'); await addSet(x.name, items, true); }) });
  const addSet = async (name, items, show) => {
    const s = { id: uid(), name, at: now(), items }; await db.put('parcels', s); parcelSets.push(s); S.parcels = true; await saveS('parcels'); drawParcels();
    if (show) map.fitBounds(L.latLngBounds(items.flatMap(i => i.rings.flat())), { maxZoom: 16 });
    toast(`${items.length} property outlines saved for offline use`); parcelsSheet();
  };
  const busy = async (button, run) => {
    if (map.getZoom() < 12) throw new Error('Zoom in first, so the map shows only your property and the neighbors.');
    button.disabled = true; msg.textContent = 'Downloading…';
    try { await run(); } finally { button.disabled = false; msg.textContent = ''; }
  };
  const progress = n => msg.textContent = `${n} properties so far…`;
  // Near a border the view can touch both states, so ask each one it might be in.
  const get = btn('Download lines for the map in view', () => busy(get, async () => {
    const b = box(), at = i => i / 6;
    const here = new Set([0, 1, 2, 3, 4, 5, 6].flatMap(i => [0, 1, 2, 3, 4, 5, 6].map(j => stateAt(b.south + (b.north - b.south) * at(i), b.west + (b.east - b.west) * at(j)))));
    const near = Object.keys(STATES).filter(k => here.has(k) && (!S.state || S.state === k)).map(k => STATES[k]);
    if (!near.length && S.state) throw new Error(`This view is outside ${STATES[S.state].name}. Move the map, or choose both states in Filter.`);
    if (!near.length) throw new Error('Only Vermont and New Hampshire are built in. For another state, use a map server address or a file below.');
    let added = 0, failed = [], partial = false;
    for (const st of near) try {
      const items = [];
      for (const p of st.parcels) { const r = await fetchParcels(p.url, b, p.fields, progress); items.push(...r.items); partial ||= !r.complete; }
      if (items.length) { await addSet(`${st.name} tax maps`, items); added++; }
    } catch (e) { console.error(e); failed.push(st.name); }
    if (failed.length) throw new Error(`Could not get ${failed.join(' or ')} property lines. Check your signal, or try again later.`);
    if (!added) throw new Error('There are no property lines in this view.');
    if (parcelSets.slice(-added).some(s => s.items.some(gappy))) toast(GAPPY, 12000);
    if (partial) toast('Only part of this area was sent. Zoom in and download again to fill the gaps.', 8000);
  }), 'go');
  const other = btn('Download from this address', () => busy(other, async () => {
    const r = await fetchParcels(url.value, box(), null, progress).catch(e => { throw e instanceof TypeError ? new Error('Could not reach that server. Check your signal and the address. Some servers block apps like this one.') : e; });
    if (!r.items.length) throw new Error('That server has no property outlines in this view.');
    S.parcelUrl = url.value.trim(); await saveS('parcelUrl'); await addSet(new URL(url.value).hostname, r.items);
    if (!r.complete) toast('Only part of this area was sent. Zoom in and download again to fill the gaps.', 8000);
  }));
  sheet('Property lines', h('p', {}, 'Tax map lines are approximate. They are for planning, not legal use, and can be off by many feet. A line is not permission to hunt: ask the landowner.'),
    h('h3', {}, 'Vermont and New Hampshire'), h('div', { className: 'row' }, get), msg, h('p', { className: 'dim' }, 'Vermont includes owner names. New Hampshire gives only the address and parcel number.'),
    h('h3', {}, 'From a file'), file, h('div', { className: 'row' }, btn('Open a KML, GPX or GeoJSON file', () => file.click())),
    h('h3', {}, 'Another state or county'), field('Parcel layer address', url), h('div', { className: 'row' }, other),
    parcelSets.length > 0 && h('h3', {}, 'Saved'), parcelSets.map(s => h('div', { className: 'item' }, h('span', {}, s.name, h('small', {}, `${s.items.length} outlines · ${day(s.at)}`)), btn('Remove', async () => { await db.del('parcels', s.id); parcelSets = parcelSets.filter(x => x !== s); drawParcels(); parcelsSheet(); }, 'bad'))));
}
const gappy = p => Object.values(STATES).some(s => s.incomplete?.includes(String(p.props.Town || '').toUpperCase()));
const GAPPY = "The state's parcel data for this town is incomplete. Many lots are missing, so an outline may cover several properties and show the wrong address.";
function showParcel(p, set, at) {
  const rows = Object.entries(p.props).filter(([, v]) => v !== null && String(v).trim() !== '');
  sheet(p.name || p.props[S.ownerField] || p.props.Address || 'Property', h('p', {}, h('strong', {}, geo.fmtArea(geo.area(p.rings[0]))), p.rings.length > 1 ? ' (largest outline only)' : ' measured from the outline'),
    h('p', { className: 'dim' }, `From ${set.name}, saved ${day(set.at)}. Approximate, not a survey.`), gappy(p) && h('p', { className: 'warn' }, GAPPY), at && landParts(at),
    h('div', { className: 'row' }, btn('Copy outline to my places', () => editFeature({ kind: 'area', type: 'boundary', coords: p.rings[0], notes: 'Copied from tax map property lines, not a survey' }))),
    rows.length > 0 && h('table', {}, rows.map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, String(v))))));
}

// ---------- Find a property ----------
let findText = '';
const foundRow = p => h('button', { className: 'item', onclick: guard(() => showFound(p)) }, h('i', {}, '🏠'), h('span', {}, p.props.Address || p.name || 'No address listed', h('small', {}, [p.props.Town, p.props.SPAN || p.props['Parcel number'], p.rings && geo.fmtArea(geo.area(p.rings[0]))].filter(Boolean).join(' · '))));
function findSheet() {
  const q = h('input', { type: 'search', value: findText, placeholder: '12 Main St, Barton or 44.34, -72.75', enterKeyHint: 'search', ariaLabel: 'Address, coordinates, SPAN or parcel number', onkeydown: e => { if (e.key === 'Enter') { q.blur(); go.click(); } } });
  const st = h('select', {}, h('option', { value: '' }, 'Vermont and New Hampshire'), Object.entries(STATES).map(([k, v]) => h('option', { value: k }, v.name))); st.value = S.state;
  const out = h('div');
  const row = foundRow;
  const go = btn('Search', async () => {
    findText = q.value; const spot = parseSpot(q.value); if (spot) return showSpot(spot);
    const w = parseSearch(q.value), pickSt = w.span ? 'VT' : w.state || st.value;
    if (!w.span && !w.words.length && !/\d/.test(w.id)) throw new Error('Type an address, a SPAN or a parcel number.');
    const saved = parcelSets.flatMap(s => s.items).filter(p => p.kind === 'area' && matches(p, w));
    const seen = new Set(), key = p => `${p.props.Town}|${p.props.SPAN || p.props['Parcel number'] || ''}|${p.props.Address}|${p.rings[0][0]}`;
    const list = ps => ps.filter(p => !seen.has(key(p)) && seen.add(key(p))).map(row);
    out.replaceChildren(...list(saved), h('p', { className: 'dim' }, 'Searching state records…')); go.disabled = true;
    try {
      const states = pickSt ? [pickSt] : Object.keys(STATES);
      const got = await Promise.allSettled(states.map(k => searchState(k, w)));
      out.lastChild.remove();
      let away = false, more = false, bad = [];
      got.forEach((g, i) => {
        if (g.status === 'rejected') { console.error(g.reason); return bad.push(STATES[states[i]].name); }
        away ||= g.value.anyTown && g.value.items.length > 0; more ||= g.value.more; out.append(...list(g.value.items));
      });
      if (away) out.prepend(h('p', { className: 'dim' }, `Nothing matched in ${w.town.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())}, so other towns are shown. Mailing towns can differ from the town the land is in.`));
      if (more) out.append(h('p', { className: 'dim' }, 'There are more matches. Add the town to narrow it down.'));
      if (bad.length) out.append(h('p', { className: 'warn' }, `Could not reach ${bad.join(' or ')} records${seen.size ? '' : ', and nothing saved on this phone matches'}. Searching beyond saved property lines needs signal.`));
      else if (!seen.size) out.append(h('p', {}, 'Nothing found. Try just the number and street name, or the SPAN from a tax bill. Some properties have no address in the state records.'));
    } finally { go.disabled = false; }
  }, 'go');
  sheet('Find a property or a spot', field('Address, coordinates, SPAN or parcel number', q), field('Look in', st), h('div', { className: 'row' }, go), out,
    h('p', { className: 'dim' }, 'SPAN is the property number on a Vermont tax bill. New Hampshire uses a parcel number, which can repeat from town to town. With no signal, only property lines saved on this phone are searched.'),
    h('p', { className: 'dim' }, 'For coordinates, put latitude first: 44.34, -72.75. To copy them from Google Maps, press and hold a spot until the numbers show. Google Plus Codes work too. If the code is short, keep the town after it.'));
  q.focus();
}
async function showFound(p) {
  const b = L.latLngBounds(p.rings[0]), c = b.getCenter(), at = stateAt(c.lat, c.lng);
  if (S.state && at && at !== S.state) { await chooseState(''); toast('Now showing both states'); }
  setFollow(false); foundLayer.clearLayers();
  const line = L.polygon(p.rings, { color: '#00e5ff', weight: 5, fillOpacity: 0.12 }).addTo(foundLayer);
  const set = parcelSets.find(s => s.items.includes(p)) || { name: 'state tax map records', at: now(), found: true };
  line.on('click', e => { if (drawing || picking) return; L.DomEvent.stop(e); showParcel(p, set); });
  closeSheet(); map.fitBounds(b, { maxZoom: 18, padding: [40, 90] });
  $('draw').hidden = false;
  $('draw').replaceChildren(h('strong', {}, p.props.Address || p.name || 'Property'), h('div', { className: 'dim' }, [p.props.Town, geo.fmtArea(geo.area(p.rings[0]))].filter(Boolean).join(' · ')),
    h('div', { className: 'row' }, btn('Details', () => showParcel(p, set)), btn('Take me there', () => { clearFound(); navigateTo({ kind: 'point', coords: [[c.lat, c.lng]], name: p.props.Address || 'Property' }); }), btn('Close', clearFound)));
}
// Go to typed coordinates, mark the spot, and show whose property it is on.
async function showSpot(spot) {
  const at = stateAt(...spot), text = spot.map(v => v.toFixed(6)).join(', ');
  if (S.state && at !== S.state) { await chooseState(''); toast('Now showing both states'); }
  closeSheet(); setFollow(false); foundLayer.clearLayers(); map.setView(spot, 17);
  const mark = L.circleMarker(spot, { radius: 9, color: '#fff', weight: 3, fillColor: '#d50000', fillOpacity: 1, interactive: false }).addTo(foundLayer);
  const bar = (says, more) => { $('draw').hidden = false; $('draw').replaceChildren(h('strong', {}, text), h('div', { className: 'dim' }, says), h('div', { className: 'row' }, more,
    btn('Save as a pin', () => { clearFound(); editFeature({ kind: 'point', coords: [spot], how: 'entered as coordinates' }); }),
    btn('Take me there', () => { clearFound(); navigateTo({ kind: 'point', coords: [spot], name: text }); }), btn('Close', clearFound))); };
  const show = (list, set) => {
    const p = list[0], also = list.length > 1 ? `. ${list.length - 1} more listed at this spot` : '';
    const line = L.polygon(p.rings, { color: '#00e5ff', weight: 5, fillOpacity: 0.12 }).addTo(foundLayer); mark.bringToFront();
    line.on('click', e => { if (drawing || picking) return; L.DomEvent.stop(e); showParcel(p, set); });
    bar([p.props.Address || p.name || 'No address listed', p.props.Town, geo.fmtArea(geo.area(p.rings[0]))].filter(Boolean).join(' · ') + also, btn('Property', () => showParcel(p, set, spot)));
  };
  const beside = (near, says) => {
    for (const p of near) L.polygon(p.rings, { color: '#00e5ff', weight: 2, dashArray: '6 6', fillOpacity: 0, interactive: false }).addTo(foundLayer);
    mark.bringToFront();
    bar(says, btn('Properties close by', () => sheet('Properties close by', h('p', { className: 'dim' }, 'Within about 200 feet of the spot, nearest first.'), near.map(foundRow)), 'go'));
  };
  let close = [];
  for (const set of parcelSets) { const { on, near } = around(spot, set.items); if (on.length) return show(on, set); close = close.length ? close : near; }
  if (!at) return bar('Outside Vermont and New Hampshire, so there are no property records here.');
  bar('Looking up the property…');
  let got, says = 'No property is listed here. It may be a road, water, or a gap in the state records.';
  try { got = await propertyAt(spot, at); } catch (e) { console.error(e); says = 'Could not reach the state property records. That needs signal, unless property lines are saved for this area.'; }
  if (!foundLayer.hasLayer(mark)) return; // closed, or another search started, while waiting
  if (got) close = got.near;
  if (got?.on.length) show(got.on, { name: 'state tax map records', at: now(), found: true });
  else if (close.length) beside(close, 'This exact spot is not on a listed property. It may be on the road. The dotted outlines are properties close by.');
  else bar(says);
}
function clearFound() { foundLayer.clearLayers(); $('draw').hidden = true; }
$('find').onclick = guard(() => { if (drawing?.pts.length) return toast('Save or close your drawing first'); if (drawing) stopDraw(); if (picking) stopPick(); clearFound(); findSheet(); });

// ---------- Survey ----------
function surveySheet() {
  const mode = h('select', {}, h('option', { value: 'calls' }, 'Bearings and distances (from the deed)'), h('option', { value: 'coords' }, 'Latitude and longitude of each corner'));
  const text = h('textarea', { rows: 8 }), start = h('input', { placeholder: '40.123456, -80.123456' }), turn = h('input', { type: 'number', step: 'any', value: 0 });
  const calls = h('div', {}, field('Starting corner (latitude, longitude)', start), h('div', { className: 'row' }, btn('Use where I am standing', () => stale() ? toast('No current GPS position') : start.value = `${fix.lat.toFixed(7)}, ${fix.lon.toFixed(7)}`)),
    field('Turn all bearings by this many degrees (usually 0)', turn), h('p', { className: 'dim' }, 'Deeds may measure from magnetic or grid north, not true north. If the shape looks rotated against the aerial photo, adjust this.'));
  const paint = () => { calls.hidden = mode.value !== 'calls'; text.placeholder = mode.value === 'calls' ? 'One per line:\nN 45°30\'15" E 210.5 ft\nS 44°10\'00" E 330 ft' : 'One corner per line, in order:\n40.123456, -80.123456'; };
  mode.onchange = paint; paint();
  sheet('Survey boundary', field('What does your survey give?', mode), calls, field('Survey lines', text), h('div', { className: 'row' }, btn('Draw it', () => {
    const lines = text.value.split('\n').map(s => s.trim()).filter(Boolean), isCalls = mode.value === 'calls';
    const parsed = lines.map((l, i) => { const v = isCalls ? geo.parseCall(l) : geo.parseCoord(l); if (!v) throw new Error(`Line ${i + 1} could not be read: ${l}`); return v; });
    let pts = parsed, notes = 'Entered from survey', kind = 'area';
    if (isCalls) {
      const s = geo.parseCoord(start.value); if (!s) throw new Error('Enter the starting corner first.');
      if (parsed.length < 2) throw new Error('Enter at least 2 lines.');
      const r = geo.walkCalls(s, parsed, +turn.value || 0); pts = r.pts;
      notes += `. The last point ends ${geo.fmtDist(r.gap)} from the start.`;
      if (!r.closed) { kind = 'line'; toast(`These lines do not close: the end is ${geo.fmtDist(r.gap)} from the start. Check for a typo.`, 9000); }
    }
    if (kind === 'area' && pts.length < 3) throw new Error('Enter at least 3 corners.');
    if (kind === 'area' && geo.selfCrosses(pts)) { toast('The outline crosses itself. Check the order of the corners.', 8000); }
    map.fitBounds(pts, { padding: [40, 80] }); editFeature({ kind, type: 'boundary', name: 'My survey', coords: pts, notes });
  }, 'go')));
}

// ---------- Posted signs. The rules are in states.js. ----------
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const plain = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
function recordingText() {
  if (!S.recorded) return null;
  const end = geo.addDays(S.recorded, 365), left = geo.daysBetween(today(), end);
  return { end, left, text: left < 0 ? `Your posting recording ended on ${plain(end)}. Record it again with the town clerk.` : `Your posting recording is good through ${plain(end)}, ${left} day${left === 1 ? '' : 's'} from now.` };
}
let planToo = false;
function signsSheet(lineId, stateId) {
  const lines = live().filter(f => f.type === 'boundary' && f.kind === 'area'), rec = recordingText();
  const pickLine = h('select', {}, lines.map(f => h('option', { value: f.id }, `${title(f)} (${size(f)})`)));
  if (lines.some(f => f.id === lineId)) pickLine.value = lineId;
  pickLine.onchange = () => signsSheet(pickLine.value);
  const line = features.get(pickLine.value), spot = line ? center(line) : fix ? [fix.lat, fix.lon] : [map.getCenter().lat, map.getCenter().lng];
  const st = stateId || stateAt(...spot) || 'VT', rule = STATES[st].signs;
  const pickState = h('select', { onchange: () => signsSheet(pickLine.value, pickState.value) }, Object.entries(STATES).map(([k, v]) => h('option', { value: k }, v.name))); pickState.value = st;
  const plan = h('input', { type: 'checkbox', checked: planToo, onchange: () => planToo = plan.checked });
  const date = h('input', { type: 'date', value: S.recorded, max: today(), onchange: guard(async () => { S.recorded = date.value; await saveS('recorded'); signsSheet(pickLine.value, st); }) });
  const cal = rec && rec.left > 0 && (() => { const d = geo.addDays(S.recorded, 335), c = x => x.replace(/-/g, ''); return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: 'Record land posting with the town clerk', dates: `${c(d)}/${c(geo.addDays(d, 1))}`, details: `The current recording ends ${plain(rec.end)}.` })}`; })();
  sheet('Posted signs',
    field('State rules to use', pickState), h('p', {}, rule.rule, ' ', h('a', { href: rule.law, target: '_blank', rel: 'noopener' }, 'Read the law')),
    h('h3', {}, 'Spacing check'),
    lines.length ? [field('Boundary to check', pickLine), h('label', { className: 'c' }, plan, h('span', {}, 'Count planned signs too')), h('div', { className: 'row' }, btn('Check my signs', () => runSignCheck(features.get(pickLine.value), rule), 'go'))] : h('p', { className: 'warn' }, 'Add a boundary first: tap your property on the map and choose "Copy outline to my places".'),
    h('p', { className: 'dim' }, 'This is a guide, not proof that you comply. GPS and tax map lines can each be off by many feet.'),
    rule.recording && [h('h3', {}, 'Yearly recording'), h('p', {}, 'In Vermont, posting must be recorded with the town clerk every year and lasts 365 days.'), field('Date last recorded', date),
    rec && h('p', { className: rec.left <= 30 ? 'warn' : '' }, rec.text), cal && h('div', { className: 'row' }, h('a', { className: 'b', href: cal, target: '_blank', rel: 'noopener' }, 'Add a reminder to Google Calendar')),
    h('p', { className: 'dim' }, 'This app can only remind you when you open it, starting 30 days ahead. The calendar reminder works without it.')]);
}
function runSignCheck(f, rule) {
  const signs = live().filter(x => x.type === 'sign' && x.kind === 'point' && (['', 'In place', 'Needs work'].includes(x.status || '') || (planToo && x.status === 'Planned')));
  const spots = signs.map(x => x.coords[0]), r = geo.signCheck(f.coords, spots, { max: rule.feet * geo.FT });
  if (!rule.corners) r.bare = [];
  r.gates = rule.gates ? live().filter(x => x.type === 'gate' && !spots.some(q => geo.distance(q, x.coords[0]) <= 50 * geo.FT)).map(x => x.coords[0]) : [];
  startSignView(f, r, rule);
}
function startSignView(f, r, rule) {
  signLayer.clearLayers(); foundLayer.clearLayers(); closeSheet(); setFollow(false);
  for (const g of r.gaps) L.polyline(g.path, { color: '#ff1744', weight: 8, opacity: 0.75, interactive: false }).addTo(signLayer);
  for (const c of [...r.bare, ...r.gates]) L.circleMarker(c, { radius: 13, color: '#ff1744', weight: 4, fillColor: '#fff', fillOpacity: 0.6, interactive: false }).addTo(signLayer);
  map.fitBounds(f.coords, { paddingTopLeft: [30, 50], paddingBottomRight: [30, 300] });
  const more = r.gaps.reduce((s, g) => s + g.needed, 0), good = !r.gaps.length && !r.bare.length && !r.gates.length;
  $('draw').hidden = false;
  $('draw').replaceChildren(h('strong', {}, good ? 'No gaps found' : 'Signs are missing'),
    h('p', {}, `${r.counted} sign${r.counted === 1 ? '' : 's'} counted along ${geo.fmtDist(r.total)} of line. `, r.gaps.length ? `Red lines: ${r.gaps.length} stretch${r.gaps.length === 1 ? '' : 'es'} over ${rule.feet} ft, the longest ${geo.fmtDist(Math.max(...r.gaps.map(g => g.length)))}, needing at least ${more} more. ` : '', r.bare.length ? `Circles: ${r.bare.length} of ${r.corners.length} corners with no sign within 50 ft. ` : '', r.gates.length ? `Circles: ${r.gates.length} gate(s) with no sign within 50 ft. ` : '', r.off.length ? `${r.off.length} sign(s) more than 75 ft from the line were not counted.` : ''),
    h('p', { className: 'dim' }, rule.gates ? 'A guide only, not proof that you comply. It checks only gates you have pinned, not other entrances.' : 'A guide only, not proof that you comply.'),
    h('div', { className: 'row' }, btn('Close', () => { signLayer.clearLayers(); $('draw').hidden = true; })));
}

// ---------- Offline map download ----------
let stopDownload = false;
async function offlineSheet() {
  const saved = await db.count('tiles'), b = box(), bar = h('progress', { value: 0, max: 1, hidden: true }), msg = h('p', {});
  const picks = MAPS.map(m => ({ m, el: h('input', { type: 'checkbox', checked: !!m.offline, onchange: () => paint() }) }));
  const jobs = () => picks.filter(p => p.el.checked).flatMap(p => geo.tilesFor(b, 8, p.m.max).map(t => ({ m: p.m, t })));
  const go = btn('Download this area', async () => {
    const list = jobs(); let done = 0, bad = 0; stopDownload = false; go.disabled = true; bar.hidden = false; bar.max = list.length;
    await stayAwake(true);
    const work = async () => {
      for (let j; !stopDownload && (j = list.pop());) {
        const k = tileKey(j.m.id, ...j.t);
        try {
          if (!await db.has('tiles', k)) {
            const r = await fetch(j.m.url(...j.t)); if (!r.ok || !/^image/.test(r.headers.get('content-type') || '')) throw new Error('no picture');
            await db.put('tiles', await r.arrayBuffer(), k);
          }
        } catch (e) { if (e.name === 'QuotaExceededError') { stopDownload = true; msg.textContent = 'The phone is out of storage.'; } bad++; }
        bar.value = ++done;
      }
    };
    await Promise.all([1, 2, 3, 4].map(work)); go.disabled = false; stayAwake(false);
    msg.textContent = stopDownload ? 'Stopped.' : bad ? `${bad} of ${done} map squares failed. Press download again to retry only those.` : 'Done. This area now works with no signal.';
    msg.className = bad ? 'warn' : '';
  }, 'go');
  const paint = () => { const n = jobs().length; msg.textContent = n > 4000 ? 'This area is too big. Close this, zoom in, and try again.' : `${n.toLocaleString('en-US')} map squares, roughly ${Math.max(1, Math.round(n * 0.012))} MB (estimate).`; go.disabled = !n || n > 4000; };
  paint();
  sheet('Offline maps', h('p', {}, 'Saves the area now showing on the map. Do this on Wi-Fi before you go.'),
    picks.map(p => h('label', { className: 'c' }, p.el, h('span', {}, p.m.name))), msg, bar, h('div', { className: 'row' }, go),
    h('p', { className: 'dim' }, `${saved.toLocaleString('en-US')} map squares are saved on this device.`),
    saved > 0 && h('div', { className: 'row' }, btn('Remove saved maps', () => confirmSheet('Remove saved maps?', 'Pins, photos and property lines are kept. You will need signal to download maps again.', 'Remove', async () => { await db.clear('tiles'); drawBase(); offlineSheet(); }, offlineSheet), 'bad')));
  onClose = () => { stopDownload = true; };
}

// ---------- Backup ----------
const unb64 = async s => (await fetch('data:application/octet-stream;base64,' + s)).arrayBuffer();
function download(parts, name, type) {
  const u = URL.createObjectURL(new Blob(parts, { type })); const a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
async function backup() {
  const started = now(), parts = await rescue.fullBackup(started);
  const name = `into-the-woods-backup-PRIVATE-${stamp()}`;
  download(parts, name + '.json', 'application/json');
  S.lastBackup = started; await saveS('lastBackup'); showNag();
  // Chrome will not hand a .json file to other apps, so the copy is named .txt. Merging reads either one.
  copySheet(new File(parts, name + '.txt', { type: 'text/plain' }));
}
const copied = async () => { S.lastCopy = now(); await saveS('lastCopy'); showNag(); closeSheet(); toast('Good. Your backup is in two places.'); };
function copySheet(file) {
  const can = file && navigator.canShare?.({ files: [file] });
  sheet('Now get it off this phone', h('p', {}, 'The backup is in your Downloads folder. If the phone is lost, that copy goes with it.'),
    can && h('div', { className: 'row' }, btn('Send a copy to Drive or email', async () => {
      try { await navigator.share({ files: [file], title: 'Into the Woods private backup' }); } catch (e) { if (e.name === 'AbortError') return; throw new Error('The phone would not send it. Use the Files app instead.'); }
      await copied();
    }, 'go')),
    h('p', {}, can ? 'Or do it yourself: open' : 'Open', ' the Files app, then Downloads. Find the newest file starting with into-the-woods-backup-PRIVATE, and copy it to a private Drive folder or your computer.'),
    h('div', { className: 'row' }, btn('I copied it', copied), btn('Later', closeSheet)),
    h('p', { className: 'warn' }, 'This file has everything, including private spots and neighbors\' names. Send it only to yourself. To give places to someone else, use More, then Share places.'));
}
// ---------- Backup reminder: a bar that stays until it is dealt with ----------
// Places merged from a file keep their old dates, so they are counted separately.
const changed = () => Math.max([...features.values()].filter(f => !S.lastBackup || f.updated > S.lastBackup).length, S.merged && (!S.lastBackup || S.merged.at > S.lastBackup) ? S.merged.n : 0);
const DAY = 864e5;
function showNag() {
  const n = changed(), age = S.lastBackup ? (Date.now() - new Date(S.lastBackup)) / DAY : Infinity;
  const due = n > 0 && (n >= 10 || (age >= 7 && (S.lastBackup || live().length >= 3)));
  const stuck = !due && S.lastBackup && (!S.lastCopy || S.lastCopy < S.lastBackup);
  const quiet = S.nagLater && Date.now() < new Date(S.nagLater);
  $('nag').hidden = quiet || !!target || !(due || stuck);
  if ($('nag').hidden) return;
  const later = btn('Later', async () => { S.nagLater = new Date(Date.now() + DAY).toISOString(); await saveS('nagLater'); showNag(); }, 'sm');
  $('nag').replaceChildren(h('div', {}, h('strong', {}, due ? 'Not backed up' : 'Backup is only on this phone'), h('div', { className: 'dim' }, due ? `${n} change${n === 1 ? '' : 's'} ${S.lastBackup ? `since ${day(S.lastBackup)}` : 'and no backup yet'}` : 'Copy it to Drive or a computer')),
    due ? btn('Back up', backup, 'go sm') : btn('Copy it', () => copySheet(null), 'go sm'), later);
}
// ---------- Share places with someone else ----------
function shareSheet() {
  const on = new Set(GROUPS.map(g => g.id)), logs = h('input', { type: 'checkbox' }), pics = h('input', { type: 'checkbox' }), list = h('div');
  const picked = () => live().filter(f => on.has(groupOf(typeOf(f.type)))), out = () => shareable(picked());
  const paint = () => {
    const o = out(), held = picked().length - o.length;
    list.replaceChildren(h('p', {}, h('strong', {}, `${o.length} place${o.length === 1 ? '' : 's'} will be shared.`), held ? ` ${held} private spot${held === 1 ? ' is' : 's are'} left out.` : ''),
      o.length ? h('details', {}, h('summary', {}, 'See exactly which'), o.map(f => h('div', { className: 'item' }, h('i', {}, typeOf(f.type).icon), h('span', {}, title(f), f.notes && h('small', {}, f.notes))))) : '');
  };
  const some = () => { const o = out(); if (!o.length) throw new Error('There is nothing to share.'); return o; };
  // Other apps have no place for these, so they go in the notes.
  const flat = () => forSharing(some()).map(f => ({ ...f, notes: [f.notes, f.type === 'avoid' && `Avoid: do not forage. ${f.reason || ''}`.trim(), f.type === 'sapproblem' && `Line problem${f.problem ? `: ${f.problem}` : ''}. ${f.fixed ? 'Fixed.' : 'Not fixed.'}`, isSpot(typeOf(f.type)) && 'Identification unconfirmed. Check it yourself.', f.restUntil > today() && `Resting until ${f.restUntil}.`].filter(Boolean).join(' ') }));
  const name = `into-the-woods-to-share-${stamp()}`;
  const send = async (parts, ext, type) => {
    const file = new File(parts, `${name}.${ext === 'json' ? 'txt' : ext}`, { type: ext === 'json' ? 'text/plain' : type });
    if (navigator.canShare?.({ files: [file] })) try { return await navigator.share({ files: [file], title: 'Into the Woods places' }); } catch (e) { if (e.name === 'AbortError') return; }
    download(parts, `${name}.${ext}`, type); toast('Saved to Downloads. Send that file from there.', 6000);
  };
  paint();
  sheet('Share places', h('p', {}, 'Makes a file for someone else. Places marked private are always left out, along with their photos, visits and tap counts. Property lines and neighbors\' names are left out too.'),
    GROUPS.map(g => check(g.name, true, v => { v ? on.add(g.id) : on.delete(g.id); paint(); }, g.icon)), list,
    h('h3', {}, 'For someone using Into the Woods'), h('label', { className: 'c' }, pics, h('span', {}, 'Include photos')), h('label', { className: 'c' }, logs, h('span', {}, 'Include check history, harvest visits and tap counts')),
    h('div', { className: 'row' }, btn('Share an Into the Woods file', async () => {
      some(); const { photos, ...rest } = sharePackage(picked(), pics.checked ? await db.all('photos') : [], S.types, { logs: logs.checked, photos: pics.checked });
      const parts = await rescue.writeFile(rest, photos.length, i => photos[i]);
      await send(parts, 'json', 'application/json');
    }, 'go')),
    h('h3', {}, 'For onX, Google Earth and other apps'), h('p', { className: 'dim' }, 'Without photos, check history, harvest visits or tap counts.'),
    h('div', { className: 'row' }, btn('Share GPX', () => send([toGPX(flat(), typeName)], 'gpx', 'application/gpx+xml')), btn('Share KML', () => send([toKML(flat(), typeName)], 'kml', 'application/vnd.google-earth.kml+xml'))),
    h('p', { className: 'dim' }, 'A shared file cannot be taken back. Marking a place private later does not remove it from files already sent.'));
}
// Merge: for each item, the most recently changed copy wins. Check logs are combined.
async function restore(file) {
  const { head: j, photos } = await readBackup(file);
  const good = j.features.filter(validPlace), bad = j.features.length - good.length;
  if (bad && !good.length) throw new Error('This backup is damaged. Nothing was changed.');
  // Places, property lines and types go in together, so a failure here changes nothing.
  const next = new Map(); let n = 0;
  for (const f of good) {
    const mine = next.get(f.id) || features.get(f.id), v = mergePlace(mine, f);
    if (v !== mine && (!mine || f.updated > mine.updated)) n++;
    next.set(f.id, v);
  }
  const newTypes = [...S.types, ...(j.types || []).filter(t => t?.id && t.name && !types().some(x => x.id === t.id))], lines = (j.parcels || []).filter(s => s?.id && Array.isArray(s.items) && !parcelSets.some(x => x.id === s.id));
  const recorded = /^\d{4}-\d\d-\d\d$/.test(j.recorded || '') && j.recorded > S.recorded ? j.recorded : S.recorded, merged = n ? { at: now(), n } : S.merged;
  await db.save({ features: [...next.values()], parcels: lines, settings: [['types', newTypes], ['recorded', recorded], ['merged', merged]] });
  S.types = newTypes; S.recorded = recorded; S.merged = merged; parcelSets.push(...lines); for (const [k, v] of next) features.set(k, v);
  if (Array.isArray(j.view)) map.setView([j.view[0], j.view[1]], j.view[2]);
  drawFeatures(); drawParcels(); showNag(); others?.postMessage('changed');
  // Photos go in one at a time. Merging the same file again picks up any that are missing.
  let lost = 0, done = 0;
  try {
    for await (const p of photos()) {
      if (!p?.id || !p.featureId || !(p.deleted || typeof p.data === 'string')) { lost++; continue; }
      const owner = features.get(p.featureId), mine = await db.get('photos', p.id);
      if (!owner || owner.deleted || mine?.deleted || (mine && !p.deleted)) continue;
      let data; if (!p.deleted) try { data = await unb64(p.data); } catch { lost++; continue; }
      await db.put('photos', p.deleted ? p : { ...p, data }); if (++done % 25 === 0) toast(`Adding photos: ${done} so far. Keep the app open.`, 60000);
    }
  } catch (e) { throw new Error(`Your places were added, but not all the photos${e.name === 'QuotaExceededError' ? ', because the phone is out of storage' : ''}. Merge the same file again to add the rest.`); }
  toast([`Backup merged. ${n} place${n === 1 ? '' : 's'} added or updated.`, bad && `${bad} damaged place${bad === 1 ? '' : 's'} skipped.`, lost && `${lost} photo${lost === 1 ? '' : 's'} could not be read.`].filter(Boolean).join(' '), 8000);
}
function importSheet(items) {
  const n = k => items.filter(i => i.kind === k).length, sel = h('select', {}, types().filter(t => t.kinds.includes('point') || t.kinds.includes('area')).map(t => h('option', { value: t.id }, `${t.icon} ${t.name}`))); sel.value = 'other';
  sheet('Import', h('p', {}, `Found ${n('point')} pins, ${n('line')} lines and ${n('area')} areas.`), field('Save them all as', sel), h('p', { className: 'dim' }, 'You can change the type of each one later.'),
    h('div', { className: 'row' }, btn('Cancel', closeSheet), btn('Import', async () => {
      const add = items.map(i => ({ id: uid(), kind: i.kind, type: sel.value, name: i.name, notes: i.notes, species: '', status: '', checks: [], coords: i.rings[0], created: now(), updated: now(), how: 'imported' }));
      await db.save({ features: add }); for (const f of add) features.set(f.id, f); showNag();
      drawFeatures(); map.fitBounds(L.latLngBounds(items.flatMap(i => i.rings[0])), { maxZoom: 17 }); closeSheet(); toast(`${items.length} places imported`);
    }, 'go')));
}

// ---------- Town and street names ----------
const townLayer = L.layerGroup().addTo(map), streetLayer = L.layerGroup().addTo(map), nameLayer = L.layerGroup().addTo(map), streetCanvas = L.canvas({ pane: 'streets', padding: 0.3 });
const placeName = (at, text, cls, turn = 0) => { const e = h('span', { className: cls }, text); e.style.transform = `translate(-50%,-50%) rotate(${turn.toFixed(1)}deg)`; return L.marker(at, { pane: 'roadnames', interactive: false, keyboard: false, icon: L.divIcon({ className: 'plname', html: e, iconSize: [0, 0] }) }); };
// The town list is part of the app, so these need no download.
function drawTowns() {
  townLayer.clearLayers(); const z = map.getZoom(); if (!S.townsOn || z < 9) return;
  const v = map.getBounds().pad(0.1), taken = [];
  const put = (sets, cls, w) => { for (const st of Object.keys(sets)) if (!S.state || S.state === st) for (const [name, at] of Object.entries(sets[st])) {
    if (!v.contains(at)) continue;
    const p = map.latLngToContainerPoint(at), half = name.length * w / 2 + 4;
    if (taken.some(q => Math.abs(q.x - p.x) < q.half + half && Math.abs(q.y - p.y) < 20)) continue;
    taken.push({ x: p.x, y: p.y, half }); placeName(at, name, cls).addTo(townLayer);
  } };
  put(TOWNS, 'town', 9); if (z >= 12) put(PLACES, 'village', 7);
}
// S.streetCells lists the saved squares. The roads in them are loaded only when they are in view.
const streetLoaded = new Map(), streetWait = new Map(); let streetLines = [], streetFor = null, streetTold = false, streetTurn = 0;
const streetKey = k => `streets/${k}`;
const streetBusy = new Map(); // squares being fetched right now, so two map moves share one download
function getStreets(k, again) {
  if (!again && streetLoaded.has(k)) return Promise.resolve();
  if (!streetBusy.has(k)) streetBusy.set(k, loadStreets(k, again).finally(() => streetBusy.delete(k)));
  return streetBusy.get(k);
}
async function loadStreets(k, again) {
  let roads = !again && S.streetCells[k] ? await db.get('settings', streetKey(k)) : null;
  if (!roads) {
    roads = await streets.fetchStreets(k);
    // Kept for next time. If the phone is full they still show now.
    try { await db.save({ settings: [[streetKey(k), roads], ['streetCells', S.streetCells = { ...S.streetCells, [k]: now() }]] }); } catch (e) { delete S.streetCells[k]; console.error(e); }
  }
  streetLoaded.set(k, roads); streetFor = null;
}
const ruler = document.createElement('canvas').getContext('2d'); ruler.font = '600 12px system-ui,sans-serif';
async function drawStreets() {
  const turn = ++streetTurn, z = map.getZoom();
  if (!S.streetsOn || z < 13) { streetLayer.clearLayers(); nameLayer.clearLayers(); streetFor = null; return; }
  const want = streets.cellsIn(box()), tell = [];
  await Promise.all(want.filter(k => !streetLoaded.has(k)).map(async k => {
    if (!S.streetCells[k] && Date.now() < (streetWait.get(k) || 0)) return; // it just failed, so leave the server alone for a bit
    try { await getStreets(k); } catch (e) { console.error('streets', e); streetWait.set(k, Date.now() + 15000); tell.push(k); }
  }));
  if (tell.length && !streetTold) { streetTold = true; toast('Street names did not load here. New areas need signal.', 6000); }
  if (turn !== streetTurn) return; // the map has moved again
  for (const k of streetLoaded.keys()) if (streetLoaded.size > 16 && !want.includes(k)) streetLoaded.delete(k);
  const id = want.filter(k => streetLoaded.has(k)).join() + S.state;
  if (id !== streetFor) {
    streetFor = id; streetLayer.clearLayers();
    streetLines = streets.join(want.flatMap(k => streetLoaded.get(k) || [])).filter(r => !S.state || r.s === S.state);
    for (const r of streetLines) L.polyline(r.paths, { renderer: streetCanvas, pane: 'streets', color: r.k ? '#ffcc80' : '#fff', weight: r.k ? 4 : 2.5, opacity: 0.6, interactive: false }).addTo(streetLayer);
  }
  nameLayer.clearLayers(); const v = map.getSize(), near = map.getBounds().pad(0.5), lines = [];
  for (const r of streetLines) if (r.n && (z >= 14 || r.k)) for (const p of r.paths) {
    if (!near.intersects(L.latLngBounds(p))) continue;
    // Only the part on or near the screen counts, so a long road is named where it can be seen.
    let run = []; const add = () => { if (run.length > 1) lines.push({ n: r.n, k: r.k, pts: run }); run = []; };
    p.forEach((q, i) => { if ([p[i - 1], q, p[i + 1]].some(x => x && near.contains(x))) { const c = map.latLngToContainerPoint(q); run.push([c.x, c.y]); } else add(); }); add();
  }
  for (const n of streets.placeNames(lines, [v.x, v.y], t => ruler.measureText(t).width + 8, { tight: z >= 17 })) placeName(map.containerPointToLatLng([n.x, n.y]), n.n, n.k ? 'road big' : 'road', n.turn).addTo(nameLayer);
}
map.on('moveend', guard(() => { drawTowns(); return drawStreets(); }));
function streetParts() {
  const msg = h('p', { className: 'dim' }), save = btn('Save street names for the map in view', async () => {
    const keys = streets.cellsIn(box()); if (keys.length > streets.MAX_CELLS) throw new Error('That is too big an area. Zoom in and try again.');
    save.disabled = true; let bad = 0, n = 0; await stayAwake(true);
    try { for (const k of keys) { msg.textContent = `Saving ${++n} of ${keys.length}…`; try { await getStreets(k, true); } catch (e) { console.error(e); bad++; } } } finally { stayAwake(false); save.disabled = false; }
    await drawStreets(); msg.textContent = !bad ? 'Saved. These street names now work with no signal.' : bad === keys.length ? 'Could not reach the road records. Check your signal and try again.' : `${bad} of ${keys.length} parts did not come through. Press the button again.`;
  });
  return [h('h3', {}, 'Town and street names'), check('Show town names', S.townsOn, async v => { S.townsOn = v; await saveS('townsOn'); drawTowns(); }),
    check('Show streets and their names', S.streetsOn, async v => { S.streetsOn = v; await saveS('streetsOn'); await drawStreets(); }), h('div', { className: 'row' }, save), msg,
    h('p', { className: 'dim' }, 'Zoom in to see streets. Any area you look at with signal is kept for later. Some roads shown are private, and some woods roads are missing. A road on the map is not permission to use it.')];
}

// ---------- Wetland, flood and soil layers ----------
// S.landCells lists the saved squares: { 'x/y': date saved }. The shapes themselves are loaded only when they are in view.
const landLoaded = new Map(); let landDrawn = '';
const landKey = k => `land/${k}`;
async function drawLand(force) {
  const want = S.landOn.length && map.getZoom() >= 12 ? cellsIn(box(), 400).filter(k => S.landCells[k]) : [];
  for (const k of want) if (!landLoaded.has(k)) landLoaded.set(k, await db.get('settings', landKey(k)) || {});
  for (const k of landLoaded.keys()) if (landLoaded.size > 80 && !want.includes(k)) landLoaded.delete(k);
  const now = S.landOn.join() + '|' + want.join();
  if (now === landDrawn && !force) return;
  landDrawn = now; landLayer.clearLayers();
  // Soil goes underneath, because it covers everything.
  for (const id of ['soil', 'flood', 'wet']) if (S.landOn.includes(id)) for (const k of want) for (const s of landLoaded.get(k)?.[id] || [])
    if (COLORS[s.c]) L.polygon(s.rings, { renderer: landCanvas, pane: 'land', stroke: false, fillColor: COLORS[s.c], fillOpacity: id === 'soil' ? 0.45 : 0.55, interactive: false }).addTo(landLayer);
}
const landAt = p => landLoaded.get(cellAt(...p));
function landParts(p) {
  const cell = S.landOn.length && landAt(p); if (!cell) return null;
  const hits = id => (cell[id] || []).filter(s => geo.inRings(p, s.rings)), row = (name, lines) => h('tr', {}, h('td', {}, name), h('td', {}, lines.map(x => h('div', {}, x)))), rows = [];
  const say = l => [...new Set(l.map(s => [WORDS[s.c], s.t].filter(Boolean).join(': ')))];
  if (S.landOn.includes('wet')) { const w = hits('wet'); rows.push(row('Wetland', !cell.wet ? ['Not downloaded'] : w.length ? say(w) : ['None mapped here. Small ones are often missing from the map.'])); }
  if (S.landOn.includes('flood')) {
    const f = hits('flood'), z = f.filter(s => s.c !== 'fm'), lines = say(z);
    if (cell.flood && !z.some(s => s.c !== 'rc')) lines.push(f.some(s => s.c === 'fm') ? 'Outside the FEMA flood zones shown on this map' : 'FEMA has no digital flood map here. Ask the town for its paper map.');
    rows.push(row('Flood', cell.flood ? lines : ['Not downloaded']));
  }
  if (S.landOn.includes('soil')) {
    const g = hits('soil')[0];
    rows.push(row('Soil', !cell.soil ? ['Not downloaded'] : g ? [g.t, WORDS[g.c] || 'Drainage not rated', g.farm, g.floods && `Floods: ${g.floods.toLowerCase()}`].filter(Boolean) : ['No soil survey here']));
  }
  return [h('table', {}, rows), h('p', { className: 'dim' }, `Planning maps, saved ${day(S.landCells[cellAt(...p)])}. Not legal boundaries.`)];
}
function landSheet() {
  const msg = h('p', { className: 'dim' }), seen = cellsIn(box(), MAX_CELLS), big = seen.length > MAX_CELLS, missing = seen.filter(k => !S.landCells[k]).length;
  const get = btn(missing ? 'Get these layers for the map in view' : 'Download this area again', async () => {
    const keys = cellsIn(box(), MAX_CELLS); if (keys.length > MAX_CELLS) throw new Error('That is too big an area. Zoom in and try again.');
    get.disabled = true; msg.textContent = 'Downloading. This can take a minute…'; await stayAwake(true);
    try {
      const { cells, failed } = await fetchLand(keys);
      if (failed.length === LAYERS.length) throw new Error('None of the map services answered. Check your signal, or try again later. Nothing was changed.');
      // A layer that failed keeps whatever was saved for it before.
      const put = []; for (const k of keys) put.push([k, { ...(S.landCells[k] ? await db.get('settings', landKey(k)) : null), ...cells[k] }]);
      const saved = { ...S.landCells, ...Object.fromEntries(keys.map(k => [k, now()])) };
      await db.save({ settings: [...put.map(([k, v]) => [landKey(k), v]), ['landCells', saved]] });
      S.landCells = saved; for (const [k, v] of put) landLoaded.set(k, v);
      if (!S.landOn.length) { S.landOn = ['wet']; await saveS('landOn'); }
      await drawLand(true); landSheet();
      toast(failed.length ? `Saved, except ${failed.join(' and ')}, which did not answer. Download again later to add ${failed.length === 1 ? 'it' : 'them'}.` : 'Saved. These layers now work here with no signal.', 8000);
    } finally { get.disabled = false; msg.textContent = ''; stayAwake(false); }
  }, 'go');
  get.disabled = big;
  const n = Object.keys(S.landCells).length;
  sheet('Land layers', h('p', {}, 'For planning food plots, trees and crossings. They are not legal boundaries.'),
    LAYERS.map(l => [check(l.name, S.landOn.includes(l.id), async v => {
      S.landOn = v ? [...S.landOn, l.id] : S.landOn.filter(x => x !== l.id); await saveS('landOn'); await drawLand(); const y = $('sheet').scrollTop; landSheet(); $('sheet').scrollTop = y;
      if (v && !big && missing === seen.length) toast('Nothing is downloaded for this area yet. Use the green button below.', 5000);
      else if (v && map.getZoom() < 12) toast('Zoom in to see it.', 5000);
    }, l.icon), S.landOn.includes(l.id) && h('div', { className: 'dent' }, l.keys.map(([, c, t]) => { const sw = h('i', { className: 'sw' }); sw.style.background = c; return h('div', { className: 'key' }, sw, t); }), h('p', { className: 'dim' }, l.note))]),
    S.landOn.length > 0 && h('p', {}, 'Tap an empty part of the map to read what it says there.'),
    h('div', { className: 'row' }, get), msg, h('p', { className: 'dim' }, big ? 'Zoom in to an area about 6 miles across to download.' : missing === 0 ? 'The area in view is saved on this phone.' : missing < seen.length ? 'Part of the area in view is saved.' : 'The area in view is not saved yet. Vermont and New Hampshire only.'),
    n > 0 && h('div', { className: 'row' }, btn('Remove all saved land layers', () => confirmSheet('Remove saved land layers?', 'Your places are kept. You will need a signal to get the layers again.', 'Remove', async () => {
      for (const k of Object.keys(S.landCells)) await db.del('settings', landKey(k)); S.landCells = {}; await saveS('landCells'); landLoaded.clear(); await drawLand(true); landSheet(); }, landSheet), 'bad')),
    h('p', { className: 'dim' }, 'Sources: Vermont Agency of Natural Resources, NH GRANIT (National Wetlands Inventory), FEMA, USDA soil survey.'));
}

// ---------- More ----------
async function moreSheet() {
  const e = await navigator.storage?.estimate?.() || {}, kept = await navigator.storage?.persisted?.();
  const rf = h('input', { type: 'file', hidden: true, onchange: guard(async () => { await restore(rf.files[0]); moreSheet(); }) });
  const im = h('input', { type: 'file', hidden: true, onchange: guard(async () => importSheet(readFile(await im.files[0].text()))) });
  sheet('More',
    h('div', { className: 'row' }, btn('Offline maps', offlineSheet), btn('Property lines', parcelsSheet)), h('div', { className: 'row' }, btn('Survey boundary', surveySheet), btn('Posted signs', signsSheet)), h('div', { className: 'row' }, btn('Hunting seasons', seasonsSheet), btn('Pin and area types', typesSheet)),
    h('h3', {}, 'Backup'), h('p', { className: needsBackup() ? 'warn' : 'dim' }, S.lastBackup ? `Last backup: ${when(S.lastBackup)}.` : 'No backup has been made on this device.', S.lastBackup && (!S.lastCopy || S.lastCopy < S.lastBackup) ? ' It has not been copied off this phone.' : '', needsBackup() ? ' You have changes that are not backed up.' : ''),
    h('p', { className: 'dim' }, 'Your places and photos exist only on this device. Clearing Chrome data or losing the phone erases them. Keep a backup somewhere else.'), rf, im,
    h('div', { className: 'row' }, btn('Back up everything', backup, 'go')), h('div', { className: 'row' }, btn('Merge a backup or shared file', () => rf.click())),
    h('h3', {}, 'Share and import'), h('p', { className: 'dim' }, 'Sharing leaves out every place marked private.'),
    h('div', { className: 'row' }, btn('Share places', shareSheet), btn('Import GPX or KML', () => im.click())),
    h('h3', {}, 'Storage'), h('p', { className: 'dim' }, `Using about ${Math.round((e.usage || 0) / 1e6)} MB. `, kept ? 'Android will not clear it automatically.' : 'Android may clear it if space runs low. Installing the app from the Chrome menu helps.'));
}
const needsBackup = () => changed() > 0;
function typesSheet() {
  const name = h('input', { maxLength: 40, placeholder: 'For example, Beehive' }), icon = h('input', { maxLength: 8, placeholder: 'One emoji, such as 🐝' }), color = h('input', { type: 'color', value: '#00695c' }), chk = h('input', { type: 'checkbox' });
  const pickGroup = v => { const e = h('select', { ariaLabel: 'Group' }, GROUPS.map(g => h('option', { value: g.id }, `${g.icon} ${g.name}`))); e.value = v; return e; }, group = pickGroup('land');
  sheet('Pin and area types', h('h3', {}, 'Add your own'), field('Name', name), field('Group', group), field('Icon', icon), field('Color ', color), h('label', { className: 'c' }, chk, h('span', {}, 'Keep a check history')),
    h('div', { className: 'row' }, btn('Add type', async () => { if (!name.value.trim()) throw new Error('Give it a name.'); S.types.push({ id: 'my-' + uid(), group: group.value, name: name.value.trim(), icon: icon.value.trim() || '📍', color: color.value, kinds: ['point', 'line', 'area'], check: chk.checked }); await saveS('types'); toast('Type added'); typesSheet(); }, 'go')),
    S.types.length > 0 && h('h3', {}, 'Your types'), S.types.map(t => { const n = live().filter(f => f.type === t.id).length, move = pickGroup(groupOf(t)); move.onchange = guard(async () => { t.group = move.value; await saveS('types'); toast('Group changed'); }); return h('div', { className: 'item' }, h('i', {}, t.icon), h('span', {}, t.name, h('small', {}, `${n} in use`), move), n ? null : btn('Remove', async () => { S.types = S.types.filter(x => x !== t); await saveS('types'); typesSheet(); }, 'bad')); }));
}

// ---------- Start ----------
const go = { pin: pinSheet, draw: drawSheet, list: listSheet, layers: layersSheet, more: moreSheet };
$('bar').onclick = guard(e => { const k = e.target.closest('button')?.dataset.go; if (!k || !document.body.dataset.ready) return; if (drawing?.pts.length && k !== 'layers') return toast('Save or close your drawing first'); if (drawing) stopDraw(); if (picking) stopPick(); return go[k](); });
(async () => {
  for (const k of Object.keys(S)) { const v = await db.get('settings', k); if (v !== undefined) S[k] = v; }
  const saved = await db.all('features'), good = saved.filter(validPlace);
  features = new Map(good.map(f => [f.id, f])); parcelSets = (await db.all('parcels')).filter(s => Array.isArray(s.items));
  document.body.dataset.ready = '1'; dispatchEvent(new Event('app-ready'));
  // From here the places are loaded. A problem in one part must not stop the others.
  const part = async fn => guard(fn)();
  await part(() => { if (S.view?.every(Number.isFinite)) map.setView([S.view[0], S.view[1]], S.view[2]); });
  for (const fn of [drawBase, drawShade, drawTowns, () => { guard(drawStreets)(); }, () => { guard(checkPhotoYear)(); }, drawLand, drawParcels, drawFeatures, startGPS, showNag]) await part(fn);
  await part(() => navigator.storage?.persist?.());
  await part(async () => {
    if (!('serviceWorker' in navigator)) return;
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('Into the Woods was updated. Close and reopen it to use the new version.', 9000));
    await navigator.serviceWorker.register('sw.js');
  });
  const rec = recordingText(), bad = saved.length - good.length;
  if (bad) toast(`${bad} saved place${bad === 1 ? '' : 's'} could not be read and ${bad === 1 ? 'is' : 'are'} not shown. Make a backup and keep it.`, 9000);
  else if (S.draft) toast('You have an unfinished drawing. Tap Draw to continue it.', 7000);
  else if (rec && rec.left <= 30) toast(rec.text, 9000);
  else await part(orangeReminder);
  document.body.dataset.done = '1';
})().catch(e => { console.error(e); rescue.show(`saved places could not be opened (${e?.message || e?.name || e})`); });
