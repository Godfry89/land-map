// The easiest file to customize: pin types, trees and statuses.
// Maps, property lines and posting rules for each state are in states.js.
// Types can also be added inside the app (More > Pin and area types).
export const GROUPS = [
  { id: 'farming', name: 'Farming', icon: '🚜' },
  { id: 'hunting', name: 'Hunting', icon: '🎯' },
  { id: 'foraging', name: 'Foraging', icon: '🧺' },
  { id: 'sugaring', name: 'Sugaring', icon: '🍁' },
  { id: 'land', name: 'Land and access', icon: '🧭' } // shared by every activity, and used when a type has no group
];
// Pins are filed under a type's "id", so never change an id. Name, icon, color and group are safe to change.
export const TYPES = [
  // id, group, name, icon, color, kinds it is offered for, whether it gets "last checked"
  { id: 'camp', group: 'land', name: 'Camping site', icon: '⛺', color: '#2e7d32', kinds: ['point', 'area'] },
  { id: 'stand', group: 'hunting', name: 'My hunting stand', icon: '🪜', color: '#6d4c41', kinds: ['point'], check: true },
  { id: 'camera', group: 'hunting', name: 'Trail camera', icon: '📷', color: '#37474f', kinds: ['point'], check: true },
  { id: 'sign', group: 'land', name: 'Posted sign', icon: '🪧', color: '#f9a825', kinds: ['point'], check: true },
  { id: 'animal', group: 'hunting', name: 'Animal activity', icon: '🦌', color: '#8d6e63', kinds: ['point', 'area'] },
  { id: 'crossing', group: 'land', name: 'Water crossing', icon: '🌉', color: '#0277bd', kinds: ['point'] },
  { id: 'water', group: 'land', name: 'Stream or wetland', icon: '💧', color: '#0288d1', kinds: ['point', 'line', 'area'] },
  { id: 'season', group: 'land', name: 'Seasonal condition', icon: '🍂', color: '#ef6c00', kinds: ['point', 'area'] },
  { id: 'foodplot', group: 'hunting', name: 'Food plot', icon: '🌽', color: '#c0ca33', kinds: ['point', 'area'] },
  { id: 'trees', group: 'farming', name: 'Planted trees', icon: '🌳', color: '#1b5e20', kinds: ['point', 'area'], species: true },
  { id: 'pasture', group: 'farming', name: 'Pasture', icon: '🐄', color: '#7cb342', kinds: ['area'] },
  { id: 'otherstand', group: 'hunting', name: "Someone else's stand", icon: '❗', color: '#c62828', kinds: ['point'], check: true },
  { id: 'otherstuff', group: 'land', name: "Other people's stuff", icon: '🚩', color: '#d32f2f', kinds: ['point'], check: true },
  { id: 'corner', group: 'land', name: 'Survey corner', icon: '📐', color: '#ad1457', kinds: ['point'] },
  { id: 'boundary', group: 'land', name: 'Survey boundary', icon: '⬛', color: '#d500f9', kinds: ['area', 'line'] },
  { id: 'fence', group: 'farming', name: 'Fence', icon: '🚧', color: '#ff6d00', kinds: ['line'], check: true },
  { id: 'gate', group: 'land', name: 'Gate', icon: '🚪', color: '#e65100', kinds: ['point'], check: true },
  { id: 'path', group: 'land', name: 'Trail or road', icon: '🥾', color: '#795548', kinds: ['line'] },
  { id: 'mushroom', group: 'foraging', name: 'Mushrooms', icon: '🍄', color: '#b71c1c', kinds: ['point', 'area'] },
  { id: 'berry', group: 'foraging', name: 'Berries and wild fruit', icon: '🍓', color: '#c2185b', kinds: ['point', 'area'] },
  { id: 'nut', group: 'foraging', name: 'Wild nuts', icon: '🌰', color: '#5d4037', kinds: ['point', 'area'] },
  { id: 'greens', group: 'foraging', name: 'Wild greens and herbs', icon: '🌿', color: '#388e3c', kinds: ['point', 'area'] },
  { id: 'avoid', group: 'foraging', name: 'Avoid: do not forage', icon: '🚫', color: '#d50000', kinds: ['point', 'line', 'area'] },
  { id: 'maple', group: 'sugaring', name: 'Sugar maples', icon: '🍁', color: '#e65100', kinds: ['point', 'area'] },
  { id: 'redmaple', group: 'sugaring', name: 'Red maples', icon: '🍁', color: '#ad1457', kinds: ['point', 'area'] },
  { id: 'tubing', group: 'sugaring', name: 'Tubing line', icon: '〰️', color: '#00b8d4', kinds: ['line'], check: true },
  { id: 'saptank', group: 'sugaring', name: 'Collection tank', icon: '🛢️', color: '#546e7a', kinds: ['point'], check: true },
  { id: 'sappump', group: 'sugaring', name: 'Pump', icon: '⚙️', color: '#37474f', kinds: ['point'], check: true },
  { id: 'sugarhouse', group: 'sugaring', name: 'Sugarhouse', icon: '🛖', color: '#6d4c41', kinds: ['point', 'area'] },
  { id: 'sapproblem', group: 'sugaring', name: 'Line problem', icon: '🔧', color: '#d50000', kinds: ['point'] },
  { id: 'hazard', group: 'land', name: 'Hazard', icon: '⚠️', color: '#fbc02d', kinds: ['point', 'area'] },
  { id: 'other', group: 'land', name: 'Other', icon: '📍', color: '#5e35b1', kinds: ['point', 'line', 'area'] }
];
// What the Draw button offers. Each one starts a line or an area of that type.
export const DRAW = [
  { type: 'fence', kind: 'line', text: 'Fence line' },
  { type: 'path', kind: 'line', text: 'Trail or road' },
  { type: 'water', kind: 'line', text: 'Stream' },
  { type: 'pasture', kind: 'area', text: 'Pasture' },
  { type: 'foodplot', kind: 'area', text: 'Food plot' },
  { type: 'trees', kind: 'area', text: 'Tree planting' },
  { type: 'tubing', kind: 'line', text: 'Sap tubing line' },
  { type: 'maple', kind: 'area', text: 'Maple stand' },
  { type: 'avoid', kind: 'area', text: 'Avoid zone (do not forage)' }
];
export const SPECIES = ['Black locust', 'Apple', 'Pear', 'Peach', 'Pecan', 'Walnut', 'Chestnut', 'Oak', 'Redwood'];
export const STATUSES = ['Planned', 'In place', 'Needs work', 'Missing', 'Removed'];
