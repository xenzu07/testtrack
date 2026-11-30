import { LOCATIONS } from '../../prisma/locations-data';
import { CATEGORIES } from './category-catalog';
import { CATEGORY_SETS, allowedCategoryNames, categorySetFor } from './location-categories';

const at = (building: string, floor: string, room: string) => ({ building, floor, room });

describe('categories per room', () => {
  it('every set uses real category names', () => {
    const names = new Set(CATEGORIES.map((c) => c.name));
    for (const set of Object.values(CATEGORY_SETS)) for (const n of set) expect(names.has(n)).toBe(true);
  });

  it('every campus room has a rule', () => {
    const missing = LOCATIONS.filter((l) => categorySetFor(l) === null);
    expect(missing).toEqual([]);
  });

  it('follows the GSO-verified list', () => {
    expect(categorySetFor(at('New Building', '2nd Floor', 'A-201'))).toBe('standard');
    expect(categorySetFor(at('New Building', '3rd Floor', 'Male CR'))).toBe('comfortRoom');
    expect(categorySetFor(at('New Building', '1st Floor', 'Office of the Campus Registrar'))).toBe('withMetal');
    expect(categorySetFor(at('Old Building', '1st Floor', 'Room 122 / Biology Laboratory'))).toBe('water');
    expect(categorySetFor(at('Old Building', '2nd Floor (Back)', 'CL1'))).toBe('standard');
    expect(categorySetFor(at('HM Building', '1st Floor', 'Old Kitchen'))).toBe('water');
    expect(categorySetFor(at('HM Building', '3rd Floor', 'HM 301'))).toBe('standard');
    expect(categorySetFor(at('Canteen', '1st Floor', 'Canteen'))).toBe('water');
  });

  it('a CR has no appliances or metal works; a classroom has no plumbing', () => {
    const cr = allowedCategoryNames(at('Old Building', '1st Floor', 'Female CR'))!;
    expect(cr).toContain('Plumbing (Leaks, Toilets, Drains)');
    expect(cr).not.toContain('Appliances (Aircons, Fans)');
    expect(cr).not.toContain('Gates, Railings & Metal Works');
    const room = allowedCategoryNames(at('New Building', '4th Floor', 'A-401'))!;
    expect(room).not.toContain('Plumbing (Leaks, Toilets, Drains)');
    expect(room).not.toContain('No Water Supply');
  });

  it('a room outside the table allows every category', () => {
    expect(allowedCategoryNames(at('Somewhere New', '1st Floor', 'Room 1'))).toBeNull();
  });
});
