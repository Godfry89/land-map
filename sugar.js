// Sugaring: tap counts for each stand and year, and sap line problems.
export const PROBLEMS = ['Leak', 'Chewed tubing', 'Downed limb or tree', 'Sagging line', 'Other'];
const STANDS = ['maple', 'redmaple'];
export const isStand = f => STANDS.includes(f.type);

// The season is named for its spring, so from July on the next one is meant.
export const sugarYear = today => +today.slice(0, 4) + (+today.slice(5, 7) >= 7 ? 1 : 0);
export const tapsOf = f => (f.taps || []).filter(t => !t.removed).sort((a, b) => b.year - a.year);
export const tapsIn = (f, year) => tapsOf(f).find(t => t.year === year);
export function tapTotal(places, year) {
  const stands = places.filter(isStand), counted = stands.filter(f => tapsIn(f, year));
  return { stands, counted: counted.length, total: counted.reduce((n, f) => n + tapsIn(f, year).taps, 0) };
}
export const openProblems = places => places.filter(f => f.type === 'sapproblem' && !f.fixed);
