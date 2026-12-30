import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';

import { ExtraLanguage, translateExtra } from './translations';

export type Language = 'es' | 'en' | ExtraLanguage;

export interface LanguageOption {
  code: Language;
  nativeName: string;
  englishName: string;
  flag: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', flag: '🇪🇸' },
  { code: 'en', nativeName: 'English', englishName: 'English', flag: '🇺🇸' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', flag: '🇧🇷' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', flag: '🇫🇷' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian', flag: '🇮🇹' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', flag: '🇩🇪' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', flag: '🇯🇵' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', flag: '🇰🇷' },
  { code: 'zh', nativeName: '中文', englishName: 'Chinese', flag: '🇨🇳' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', flag: '🇷🇺' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', flag: '🇸🇦' },
];

export function isLanguage(value: string | null): value is Language {
  return LANGUAGE_OPTIONS.some((option) => option.code === value);
}

export const LANGUAGE_STORAGE_KEY = 'dlmix_ui_language';

export function loadSavedLanguage(): Language {
  if (typeof window === 'undefined') return 'es';
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(raw)) return raw;
  } catch {
    // Ignore storage access errors
  }
  return 'es';
}

export function saveLanguagePreference(lang: Language): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Clears all accessible browser cookies, localStorage, sessionStorage and CacheStorage entries,
 * then performs a clean page reload.
 */
export async function clearBrowserAppData(): Promise<void> {
  if (typeof window === 'undefined') return;

  // 1. Clear accessible cookies for current path, root path, and host variants
  try {
    const rawCookies = document.cookie ? document.cookie.split(';') : [];
    const hostname = window.location.hostname;
    const hostParts = hostname.split('.');
    const domains = [''];
    if (hostname) {
      domains.push(hostname, `.${hostname}`);
    }
    if (hostParts.length >= 2) {
      const rootDomain = hostParts.slice(-2).join('.');
      domains.push(rootDomain, `.${rootDomain}`);
    }
    const paths = ['/', window.location.pathname || '/'];

    for (const cookieEntry of rawCookies) {
      const eqIdx = cookieEntry.indexOf('=');
      const name = (eqIdx >= 0 ? cookieEntry.slice(0, eqIdx) : cookieEntry).trim();
      if (!name) continue;
      for (const path of paths) {
        for (const domain of domains) {
          const domainPart = domain ? `; domain=${domain}` : '';
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${path}${domainPart}`;
        }
      }
    }
  } catch {
    // Ignore cookie clearing errors
  }

  // 2. Clear localStorage & sessionStorage
  try {
    window.localStorage.clear();
  } catch {
    // Ignore storage errors
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // Ignore sessionStorage errors
  }

  // 3. Clear Cache Storage if present
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // Ignore cache API errors
  }

  // 4. Clean reload preserving URL query (if on stage/remote/console) without stale state
  try {
    window.location.reload();
  } catch {
    window.location.href = window.location.href;
  }
}

interface LanguageContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'es',
  setLang: () => {},
  toggleLang: () => {},
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => loadSavedLanguage());

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    } catch {
      // Ignore DOM access issues
    }
  }, [lang]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LANGUAGE_STORAGE_KEY && isLanguage(e.newValue)) {
        setLangState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    saveLanguagePreference(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: Language = prev === 'es' ? 'en' : 'es';
      saveLanguagePreference(next);
      return next;
    });
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useTranslation() {
  const ctx = useContext(LanguageContext);
  const tr = useCallback(
    (esText: string, enText: string) => {
      if (ctx.lang === 'es') return esText;
      if (ctx.lang === 'en') return enText;
      return translateExtra(ctx.lang, enText);
    },
    [ctx.lang]
  );
  return {
    ...ctx,
    tr,
  };
}
