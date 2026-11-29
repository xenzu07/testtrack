// "Export" button with a short menu of formats.
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from './api';

export interface ExportOption {
  label: string;
  hint: string;
  icon: 'sheet' | 'csv' | 'print';
  run: () => void | Promise<void>;
}

export const DownloadIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11" />
    <path d="m7 10 5 5 5-5" />
    <path d="M5 20h14" />
  </svg>
);

const ICONS: Record<ExportOption['icon'], React.ReactNode> = {
  sheet: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M4 9h16M4 15h16M10 3v18" />
    </svg>
  ),
  csv: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </svg>
  ),
  print: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 9V3h10v6" />
      <rect x="3" y="9" width="18" height="8" rx="2" />
      <path d="M7 14h10v7H7z" />
    </svg>
  ),
};

export function ExportMenu({ options, disabled }: { options: ExportOption[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function run(o: ExportOption) {
    setBusy(o.label);
    setError(null);
    try {
      await o.run();
      setOpen(false);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(null);
  }

  return (
    <div className="export" ref={box}>
      <button
        type="button"
        className="btn btn-primary export-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <DownloadIcon />
        Export
      </button>
      {open && (
        <div className="export-menu" role="menu">
          {options.map((o) => (
            <button key={o.label} type="button" role="menuitem" className="export-item" disabled={busy !== null} onClick={() => void run(o)}>
              <span className={`export-ic ic-${o.icon}`}>{ICONS[o.icon]}</span>
              <span className="export-text">
                <b>{busy === o.label ? 'Preparing...' : o.label}</b>
                <span>{o.hint}</span>
              </span>
            </button>
          ))}
          {error && <p className="error-text small export-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
