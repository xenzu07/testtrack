// Which sidebar item a page belongs to, for pages whose address is not under
// that item (e.g. a report at /reports/:id belongs to Pending Reports until it
// has a job order, then to Job Orders). The page says so with useNavSection;
// the sidebar highlights that item instead of matching the address.
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type Ctx = { section: string | null; setSection: (s: string | null) => void };
const NavSectionContext = createContext<Ctx>({ section: null, setSection: () => undefined });

export function NavSectionProvider({ children }: { children: ReactNode }) {
  const [section, setSection] = useState<string | null>(null);
  return <NavSectionContext.Provider value={{ section, setSection }}>{children}</NavSectionContext.Provider>;
}

/** The sidebar item this page belongs to (its path, e.g. "/queue"); null while unknown. */
export function useNavSection(path: string | null) {
  const { setSection } = useContext(NavSectionContext);
  useEffect(() => {
    setSection(path);
    return () => setSection(null);
  }, [path, setSection]);
}

export function useCurrentNavSection() {
  return useContext(NavSectionContext).section;
}
