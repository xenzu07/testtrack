// Which report categories make sense in each campus room, as verified with
// the GSO (2026-12-01). The report form shows only these once a room is
// chosen, and the API refuses any other category for that room. Rooms the
// table does not name get every category.
//
// Four sets cover every room:
//   standard     classrooms, computer labs, most offices
//   withMetal    standard + Gates, Railings & Metal Works (rooms with metal
//                grills, railings or frames)
//   comfortRoom  CRs: plumbing and water, no appliances or metal works
//   water        rooms with sinks or a water supply: every category
//
// To change a room: edit its building/floor default or add it to `rooms`.
// Category names must match src/reports/category-catalog.ts.

const E = 'Electrical (Lights, Outlets, Wiring)';
const A = 'Appliances (Aircons, Fans)';
const P = 'Plumbing (Leaks, Toilets, Drains)';
const W = 'No Water Supply';
const S = 'Walls, Ceilings & Floors';
const D = 'Doors, Windows & Furniture';
const G = 'Gates, Railings & Metal Works';
const M = 'Paint & Mold';
const C = 'Cleaning & Grounds';
const T = 'Pests (Termites, Rodents, Insects)';
const O = 'Other (Not Listed)';

export const CATEGORY_SETS = {
  standard: [E, A, S, D, M, C, T, O],
  withMetal: [E, A, S, D, G, M, C, T, O],
  comfortRoom: [E, P, W, S, D, M, C, T, O],
  water: [E, A, P, W, S, D, G, M, C, T, O],
} as const;
export type CategorySetKey = keyof typeof CATEGORY_SETS;

interface Rule {
  building: string;
  /** null: every floor of the building */
  floor: string | null;
  default: CategorySetKey;
  rooms?: Record<string, CategorySetKey>;
}

// comfort rooms on a floor
const CRS: Record<string, CategorySetKey> = { 'Male CR': 'comfortRoom', 'Female CR': 'comfortRoom' };

const RULES: Rule[] = [
  { building: 'Learning Room (Beside Old Bldg.)', floor: null, default: 'withMetal' },
  { building: 'Madam Lao Lai Wing (Smart Rooms)', floor: null, default: 'standard' },
  { building: 'Gymnasium (Back)', floor: null, default: 'withMetal' },
  { building: 'CTMO Building', floor: null, default: 'withMetal' },
  {
    building: 'HM Building',
    floor: null,
    default: 'standard',
    rooms: { ...CRS, 'Old Kitchen': 'water', 'HM Lobby': 'withMetal' },
  },
  {
    building: 'Old Building',
    floor: '1st Floor',
    default: 'withMetal',
    rooms: { ...CRS, 'Room 122 / Biology Laboratory': 'water' },
  },
  { building: 'Old Building', floor: '2nd Floor (Front)', default: 'standard' },
  { building: 'Old Building', floor: '2nd Floor (Back)', default: 'standard' },
  { building: 'New Building', floor: '1st Floor', default: 'withMetal', rooms: CRS },
  { building: 'New Building', floor: '2nd Floor', default: 'standard', rooms: CRS },
  { building: 'New Building', floor: '3rd Floor', default: 'standard', rooms: CRS },
  { building: 'New Building', floor: '4th Floor', default: 'standard', rooms: CRS },
  { building: 'New Building', floor: '5th Floor', default: 'standard', rooms: CRS },
  { building: 'Canteen', floor: null, default: 'water' },
];

export interface RoomRef {
  building: string;
  floor: string;
  room: string;
}

/** The category set for a room, or null when the table does not cover it. */
export function categorySetFor(loc: RoomRef): CategorySetKey | null {
  const rule =
    RULES.find((r) => r.building === loc.building && r.floor === loc.floor) ??
    RULES.find((r) => r.building === loc.building && r.floor === null);
  if (!rule) return null;
  return rule.rooms?.[loc.room] ?? rule.default;
}

/** The category names allowed in a room; null means every category. */
export function allowedCategoryNames(loc: RoomRef): readonly string[] | null {
  const key = categorySetFor(loc);
  return key ? CATEGORY_SETS[key] : null;
}
