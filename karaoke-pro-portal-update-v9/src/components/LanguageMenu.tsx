import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { LANGUAGE_OPTIONS, useTranslation } from '../lib/i18n';

function GlobeIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3.2 9h17.6" />
      <path d="M3.2 15h17.6" />
    </svg>
  );
}

interface LanguageMenuProps {
  floating?: boolean;
}

export default function LanguageMenu({ floating = false }: LanguageMenuProps) {
  const { lang, setLang, tr } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = LANGUAGE_OPTIONS.find((option) => option.code === lang) || LANGUAGE_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className={floating ? 'fixed bottom-5 right-5 z-[75]' : 'relative z-[60]'}
    >
      {open && (
        <div
          className={`absolute w-64 overflow-hidden rounded-3xl border border-white/15 bg-[#0d0f16]/95 p-2 shadow-2xl shadow-black/60 backdrop-blur-xl ${
            floating ? 'bottom-16 right-0' : 'right-0 top-12'
          }`}
          role="menu"
          aria-label={tr('Idioma', 'Language')}
        >
          <p className="px-3 pb-2 pt-2 text-xs font-extrabold uppercase tracking-[0.18em] text-slate-400">
            {tr('Idioma', 'Language')}
          </p>
          <div className="grid grid-cols-2 gap-1">
            {LANGUAGE_OPTIONS.map((option) => (
              <button
                key={option.code}
                type="button"
                role="menuitemradio"
                aria-checked={lang === option.code}
                onClick={() => {
                  setLang(option.code);
                  setOpen(false);
                }}
                className={`flex items-center gap-2 rounded-2xl px-3 py-2.5 text-left text-sm font-bold transition ${
                  lang === option.code
                    ? 'bg-gradient-to-r from-fuchsia-500/25 to-cyan-400/25 text-white ring-1 ring-cyan-300/40'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="text-xl leading-none" aria-hidden="true">{option.flag}</span>
                <span className="min-w-0 flex-1 truncate">{option.nativeName}</span>
                {lang === option.code && <Check className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={tr('Cambiar idioma', 'Change language')}
        className={
          floating
            ? 'flex items-center gap-2 rounded-full border border-white/20 bg-[#0d0f16]/90 px-4 py-3 text-sm font-extrabold text-white shadow-2xl shadow-black/50 backdrop-blur-xl transition hover:border-cyan-300/60 hover:bg-[#151824]'
            : 'flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-sm font-extrabold text-white transition hover:bg-white/10'
        }
      >
        <GlobeIcon className="h-[18px] w-[18px] shrink-0 text-cyan-300" />
        <span className="text-lg leading-none" aria-hidden="true">{current.flag}</span>
        <span className="uppercase">{current.code}</span>
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
    </div>
  );
}
