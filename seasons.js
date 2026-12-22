// Hunting season dates, copied by hand from each state's published guide.
// They do not update themselves. After `to`, the app shows no dates, only that the list is out of date.
// To refresh: check the source page, replace the list, then change from, to and checked.
// Each row: name, first day, last day, note, main season (gets a reminder when the app opens).
export const SEASONS = {
  VT: {
    name: 'Vermont', from: '2027-01-01', to: '2027-12-31', checked: '2026-12-22',
    source: 'Vermont 2027 Quick Reference Guide', url: 'https://www.eregulations.com/vermont/hunting/2027-quick-reference-guide',
    missing: 'Not in this list: coyote, moose, woodcock, ducks and geese. The guide did not give those dates. Skunk, weasel and opossum are open all year.',
    list: [
      ['Hare and rabbit', '2026-09-26', '2027-03-14', 'Units D and E run longer'],
      ['Hare and rabbit, units D and E', '2026-09-26', '2027-03-31'],
      ['Red and gray fox', '2026-10-24', '2027-02-14'],
      ['Bobcat', '2027-01-10', '2027-02-07'],
      ['Crow', '2027-01-15', '2027-04-11', 'Friday to Monday only'],
      ['Muskrat', '2027-03-20', '2027-04-19'],
      ['Turkey, youth and novice weekend', '2027-04-24', '2027-04-25', '', true],
      ['Turkey, spring', '2027-05-01', '2027-05-31', '', true],
      ['Crow', '2027-08-20', '2027-12-19', 'Friday to Monday only'],
      ['Bear, early season', '2027-09-01', '2027-11-12', '', true],
      ['Gray squirrel', '2027-09-01', '2027-12-31'],
      ['Deer, expanded archery', '2027-09-15', '2027-09-30', 'Designated areas only', true],
      ['Ruffed grouse', '2027-09-25', '2027-12-31'],
      ['Hare and rabbit', '2027-09-25', '2028-03-12', 'Units D and E stay open to March 31'],
      ['Deer, archery', '2027-10-01', '2027-12-15', '', true],
      ['Turkey, fall archery', '2027-10-01', '2027-11-12', '', true],
      ['Raccoon', '2027-10-09', '2027-12-31'],
      ['Turkey, fall shotgun', '2027-10-23', '2027-10-31', 'Only units B, D, G, H, I, J, L, M, O, P and Q', true],
      ['Turkey, fall shotgun, units F, K and N', '2027-10-23', '2027-11-07', '', true],
      ['Red and gray fox', '2027-10-23', '2028-02-13'],
      ['Deer, October muzzleloader (antlerless)', '2027-10-28', '2027-10-31', 'By permit, if available', true],
      ['Deer, youth and novice weekend', '2027-11-06', '2027-11-07', '', true],
      ['Deer, regular season', '2027-11-13', '2027-11-28', '', true],
      ['Bear, late season', '2027-11-13', '2027-11-21', '', true],
      ['Deer, December muzzleloader', '2027-11-29', '2027-12-12', '', true]
    ]
  },
  NH: {
    name: 'New Hampshire', from: '2026-12-22', to: '2027-08-31', checked: '2026-12-22',
    source: 'New Hampshire 2026-2027 hunting digest', url: 'https://www.eregulations.com/newhampshire/hunting/small-game-hunting-seasons',
    missing: 'Not in this list: bear, moose, woodcock, ducks and geese. I could not confirm those dates. Coyote has no closed season. The fall 2027 dates come out around August.',
    list: [
      ['Pheasant, grouse, quail and partridge', '2026-10-01', '2026-12-31'],
      ['Gray squirrel', '2026-09-01', '2027-01-31'],
      ['Fisher', '2026-12-01', '2027-01-31'],
      ['Cottontail rabbit', '2026-10-01', '2027-03-15', 'Listed as "hunting and/or falconry"'],
      ['Fox, raccoon, skunk and opossum', '2026-09-01', '2027-03-31'],
      ['Snowshoe hare', '2026-10-01', '2027-03-31'],
      ['Coyote, night hunting', '2027-01-01', '2027-03-31'],
      ['Mink, muskrat and weasel', '2026-10-15', '2027-04-10', 'Units G to M opened November 1'],
      ['Turkey, youth weekend', '2027-04-24', '2027-04-25', '', true],
      ['Turkey, spring', '2027-05-01', '2027-05-31', '', true]
    ]
  }
};
// today is YYYY-MM-DD. Dates in that form sort correctly as plain text.
export function seasonStatus(state, today) {
  const s = SEASONS[state], row = ([name, from, to, note, main]) => ({ name, from, to, note: note || '', main: !!main });
  if (today > s.to) return { when: 'old', open: [], next: [] };
  if (today < s.from) return { when: 'early', open: [], next: [] };
  const l = s.list.map(row);
  return { when: 'ok', open: l.filter(r => r.from <= today && today <= r.to), next: l.filter(r => r.from > today).sort((a, b) => a.from.localeCompare(b.from)) };
}
