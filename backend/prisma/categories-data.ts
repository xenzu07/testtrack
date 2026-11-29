// Report categories: what reporters pick, the trade unit a report goes to,
// and how serious that kind of problem usually is (1 minor .. 4 dangerous;
// one input of the priority score).
//
// `from` lists older category names merged into this one: their reports move
// here (scripts/update-categories.ts). Job Order Forms keep the category name
// they were signed with.

export interface CategorySpec {
  name: string;
  unit: string;
  severity: number;
  from?: string[];
}

export const CATEGORIES: CategorySpec[] = [
  { name: 'Electrical (Lights, Outlets, Wiring)', unit: 'Electrical', severity: 3, from: ['Faulty Lighting', 'Faulty Wiring / Outlet'] },
  { name: 'Plumbing (Leaks, Toilets, Drains)', unit: 'Plumbing', severity: 3, from: ['Water Leak', 'Clogged Toilet / Drain'] },
  { name: 'No Water Supply', unit: 'Plumbing', severity: 3 },
  { name: 'Doors, Windows & Furniture', unit: 'Carpentry', severity: 2, from: ['Broken Door / Window', 'Damaged Chair / Table'] },
  { name: 'Aircon & Fans', unit: 'Mechanical', severity: 2, from: ['Broken Fan / Aircon'] },
  { name: 'Walls, Ceilings & Floors', unit: 'Masonry', severity: 3, from: ['Cracked Wall / Ceiling'] },
  { name: 'Paint & Mold', unit: 'Painting', severity: 2, from: ['Peeling Paint / Mold'] },
  { name: 'Gates, Railings & Metal Works', unit: 'Welding', severity: 3, from: ['Damaged Gate / Railing'] },
  { name: 'Cleaning & Grounds', unit: 'Utility', severity: 1, from: ['Cleaning / Grounds'] },
  { name: 'Pests (Termites, Rodents, Insects)', unit: 'Utility', severity: 2 },
  { name: 'Safety Equipment (Fire Extinguishers, Exit Signs, Emergency Lights)', unit: 'Electrical', severity: 4 },
  { name: 'Other (Not Listed)', unit: 'Utility', severity: 1 },
];

export const TRADE_UNITS = ['Electrical', 'Plumbing', 'Carpentry', 'Mechanical', 'Masonry', 'Painting', 'Welding', 'Utility'];
