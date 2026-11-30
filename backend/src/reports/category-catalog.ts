// Report categories: what reporters pick, the trade unit a report goes to, and
// how serious that kind of problem usually is (1 minor .. 4 dangerous; one
// input of the priority score).
//
// The order here is the order reporters see, in groups so similar problems
// sit together; "Other" always comes last. `hint` says in plain words what a
// category covers, so reporters can tell them apart.
//
// `from` lists older category names merged into this one: their reports move
// here (npm run categories:update). Job Order Forms keep the category name
// they were signed with.

export interface CategorySpec {
  name: string;
  group: string;
  hint: string;
  unit: string;
  severity: number;
  from?: string[];
}

export const CATEGORY_GROUPS = ['Power & equipment', 'Water', 'Building', 'Cleanliness & other'];

export const CATEGORIES: CategorySpec[] = [
  // ---- Power & equipment
  {
    name: 'Electrical (Lights, Outlets, Wiring)',
    group: 'Power & equipment',
    hint: 'Lights out or flickering, outlets, switches, exposed or burnt wiring, power loss, emergency lights, exit signs, fire alarms',
    unit: 'Electrical',
    severity: 4,
    // Safety Equipment was merged in: its exit signs, emergency lights and
    // fire alarms are electrical work and went to the Electrical unit already
    from: ['Faulty Lighting', 'Faulty Wiring / Outlet', 'Safety Equipment (Fire Extinguishers, Exit Signs, Emergency Lights)'],
  },
  {
    name: 'Appliances (Aircons, Fans)',
    group: 'Power & equipment',
    hint: 'Electric fans, aircons, exhaust fans, refrigerators, water dispensers, microwaves and other plugged-in appliances that do not turn on, are noisy, leak or do not cool',
    unit: 'Mechanical',
    severity: 2,
    from: ['Broken Fan / Aircon', 'Aircon & Fans'],
  },
  // ---- Water
  {
    name: 'Plumbing (Leaks, Toilets, Drains)',
    group: 'Water',
    hint: 'Leaking pipes or faucets, clogged toilets, sinks or drains',
    unit: 'Plumbing',
    severity: 3,
    from: ['Water Leak', 'Clogged Toilet / Drain'],
  },
  {
    name: 'No Water Supply',
    group: 'Water',
    hint: 'No water at all from faucets, toilets or showers',
    unit: 'Plumbing',
    severity: 3,
  },
  // ---- Building
  {
    name: 'Walls, Ceilings & Floors',
    group: 'Building',
    hint: 'Cracks, holes, broken tiles, loose or sagging ceiling boards',
    unit: 'Masonry',
    severity: 3,
    from: ['Cracked Wall / Ceiling'],
  },
  {
    name: 'Doors, Windows & Furniture',
    group: 'Building',
    hint: 'Doors, locks, windows, chairs, tables, cabinets',
    unit: 'Carpentry',
    severity: 2,
    from: ['Broken Door / Window', 'Damaged Chair / Table'],
  },
  {
    name: 'Gates, Railings & Metal Works',
    group: 'Building',
    hint: 'Gates, railings, grills, metal frames and stairs',
    unit: 'Welding',
    severity: 3,
    from: ['Damaged Gate / Railing'],
  },
  {
    name: 'Paint & Mold',
    group: 'Building',
    hint: 'Peeling paint, stains, mold on walls or ceilings',
    unit: 'Painting',
    severity: 3,
    from: ['Peeling Paint / Mold'],
  },
  // ---- Cleanliness & other ("Other" last)
  {
    name: 'Cleaning & Grounds',
    group: 'Cleanliness & other',
    hint: 'Trash, spills, dirty rooms, grass and outdoor areas',
    unit: 'Utility',
    severity: 1,
    from: ['Cleaning / Grounds'],
  },
  {
    name: 'Pests (Termites, Rodents, Insects)',
    group: 'Cleanliness & other',
    hint: 'Termites, rats or mice, cockroaches, ants, mosquitoes',
    unit: 'Utility',
    severity: 3,
  },
  {
    name: 'Other (Not Listed)',
    group: 'Cleanliness & other',
    hint: 'Anything not listed above, such as an empty or missing fire extinguisher. Describe it in the next box.',
    unit: 'Utility',
    severity: 1,
  },
];

export const TRADE_UNITS = ['Electrical', 'Plumbing', 'Carpentry', 'Mechanical', 'Masonry', 'Painting', 'Welding', 'Utility'];

/** Categories in the order reporters see them, with their group and hint. */
export function arrangeCategories<T extends { name: string }>(cats: T[]) {
  const index = new Map(CATEGORIES.map((c, i) => [c.name, i]));
  const spec = new Map(CATEGORIES.map((c) => [c.name, c]));
  const other = CATEGORIES.length - 1;
  // a category not in the list goes just before "Other"
  const at = (n: string) => index.get(n) ?? other - 0.5;
  return [...cats]
    .sort((a, b) => at(a.name) - at(b.name) || a.name.localeCompare(b.name))
    .map((c) => ({
      ...c,
      group: spec.get(c.name)?.group ?? 'Cleanliness & other',
      hint: spec.get(c.name)?.hint ?? null,
    }));
}
