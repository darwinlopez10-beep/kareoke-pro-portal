import { useState, useEffect } from 'react';
import {
  Settings,
  Save,
  RotateCcw,
  Check,
  AlertCircle,
  X,
  Sliders,
  Tv,
  Smartphone,
  Trash2,
  Languages,
  ShieldCheck,
} from 'lucide-react';
import { KaraokeState, Track } from '../types';
import { clearSavedConfig, saveConfigToStorage } from '../lib/configStorage';
import { LANGUAGE_OPTIONS, useTranslation, clearBrowserAppData } from '../lib/i18n';
import { LegalModal } from './LegalModal';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: KaraokeState;
  customTracks: Track[];
  onRestoreState?: (restoredState: Partial<KaraokeState>, restoredTracks?: Track[]) => void;
  onResetDefaults: () => void;
  currentView: 'console' | 'stage' | 'remote';
  onViewChange: (view: 'console' | 'stage' | 'remote') => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  state,
  customTracks,
  onResetDefaults,
  currentView,
  onViewChange,
}: SettingsModalProps) {
  const { lang, setLang, tr } = useTranslation();
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isResetConfirming, setIsResetConfirming] = useState(false);
  const [isClearDataConfirming, setIsClearDataConfirming] = useState(false);
  const [isClearingData, setIsClearingData] = useState(false);
  const [isLegalOpen, setIsLegalOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setIsResetConfirming(false);
      setIsClearDataConfirming(false);
      setIsLegalOpen(false);
      return;
    }
    if (isLegalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isLegalOpen, onClose]);

  if (!isOpen) return null;

  const showNotification = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setSuccessMsg(null);
    } else {
      setSuccessMsg(msg);
      setErrorMsg(null);
    }
    setTimeout(() => {
      setSuccessMsg(null);
      setErrorMsg(null);
    }, 3500);
  };

  const handleManualSave = () => {
    saveConfigToStorage(state, customTracks);
    showNotification(tr('¡Configuración actual guardada en la memoria local!', 'Current setup saved in local browser storage!'));
  };

  const handleConfirmReset = () => {
    clearSavedConfig();
    onResetDefaults();
    setIsResetConfirming(false);
    showNotification(tr('Se han restablecido los valores iniciales.', 'Default settings have been restored.'));
  };

  const handleConfirmClearBrowserData = async () => {
    setIsClearingData(true);
    await clearBrowserAppData();
  };

  return (
    <div
      id="settings-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div
        id="settings-modal-content"
        role="dialog"
        aria-modal="true"
        aria-label={tr('Ajustes y Respaldo', 'Settings & Backup')}
        className="bg-[#12141A] border border-white/15 rounded-2xl max-w-md w-full p-5 shadow-2xl relative text-slate-200 flex flex-col max-h-[90vh] overflow-y-auto ring-1 ring-cyan-500/20"
      >
        <button
          id="btn-close-settings-modal"
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors"
          aria-label={tr('Cerrar ajustes', 'Close settings')}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Title */}
        <div className="flex items-center gap-3 mb-4 pr-8">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center text-cyan-400 shrink-0">
            <Settings className="w-4 h-4" />
          </div>
          <div>
            <span className="text-[9.5px] uppercase tracking-widest text-slate-400 font-bold block">
              {tr('SISTEMA & PREFERENCIAS', 'SYSTEM & PREFERENCES')}
            </span>
            <h3 className="text-base font-bold text-white tracking-tight">
              {tr('Ajustes & Respaldo', 'Settings & Backup')}
            </h3>
          </div>
        </div>

        {/* Notification alerts */}
        {successMsg && (
          <div className="mb-3 p-2.5 bg-emerald-500/15 border border-emerald-400/40 rounded-xl text-emerald-200 text-xs flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mb-3 p-2.5 bg-red-500/15 border border-red-400/40 rounded-xl text-red-200 text-xs flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Language Preference */}
        <div className="mb-3.5 bg-[#090B0F] border border-white/10 rounded-xl p-3">
          <div className="flex items-center gap-2 min-w-0 mb-3">
            <Languages className="w-4 h-4 text-cyan-400 shrink-0" />
            <div>
              <p className="text-xs font-bold text-slate-100">
                {tr('Idioma de la interfaz', 'Interface Language')}
              </p>
              <p className="text-[10.5px] text-slate-400">
                {tr('Se guarda automáticamente en este navegador', 'Saved automatically in this browser')}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5" role="radiogroup" aria-label={tr('Idioma', 'Language')}>
            {LANGUAGE_OPTIONS.map((option) => (
              <button
                key={option.code}
                id={`settings-lang-${option.code}`}
                type="button"
                role="radio"
                aria-checked={lang === option.code}
                onClick={() => setLang(option.code)}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] font-bold transition-colors ${
                  lang === option.code
                    ? 'bg-cyan-500/20 border-cyan-400/70 text-white'
                    : 'bg-[#12141A] border-white/10 text-slate-300 hover:border-cyan-400/50 hover:text-white'
                }`}
              >
                <span className="text-lg leading-none" aria-hidden="true">{option.flag}</span>
                <span className="min-w-0 flex-1 truncate">{option.nativeName}</span>
                {lang === option.code && <Check className="w-3.5 h-3.5 shrink-0 text-cyan-300" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>

        {/* Section 1: Default View Selector */}
        <div className="mb-3.5 space-y-2">
          <label className="text-[11px] font-bold text-slate-300 block uppercase tracking-wider">
            {tr('Pantalla activa actual:', 'Active view:')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            <button
              id="settings-view-btn-console"
              type="button"
              onClick={() => onViewChange('console')}
              className={`p-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                currentView === 'console'
                  ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200'
                  : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>{tr('Consola DJ', 'DJ Console')}</span>
            </button>
            <button
              id="settings-view-btn-stage"
              type="button"
              onClick={() => onViewChange('stage')}
              className={`p-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                currentView === 'stage'
                  ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                  : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>{tr('2da Pantalla (TV)', '2nd Screen (TV)')}</span>
            </button>
            <button
              id="settings-view-btn-remote"
              type="button"
              onClick={() => onViewChange('remote')}
              className={`p-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                currentView === 'remote'
                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                  : 'bg-[#090B0F] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>{tr('Mando Móvil', 'Mobile Remote')}</span>
            </button>
          </div>
        </div>

        {/* Section 2: Browser Cookies & Data Cleanup (with explicit confirmation) */}
        <div className="mb-3.5 bg-red-950/20 border border-red-500/25 rounded-xl p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-red-200 flex items-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>{tr('Limpiar cookies / datos del navegador', 'Clear browser cookies / data')}</span>
              </p>
              <p className="text-[10.5px] text-slate-400 mt-0.5 leading-snug">
                {tr(
                  'Borra cookies accesibles, localStorage y datos de sesión de la app si notas algún fallo y recarga la consola limpia.',
                  'Clears accessible cookies, localStorage, and app session data if something gets stuck, then reloads cleanly.'
                )}
              </p>
            </div>
          </div>

          {!isClearDataConfirming ? (
            <button
              id="btn-clear-browser-data-prompt"
              type="button"
              onClick={() => setIsClearDataConfirming(true)}
              className="w-full py-2 px-3 bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-red-200 hover:text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{tr('Limpiar cookies / datos', 'Clear cookies / data')}</span>
            </button>
          ) : (
            <div
              id="clear-browser-data-confirm-box"
              className="bg-[#090B0F] border border-red-400/40 rounded-lg p-2.5 space-y-2"
            >
              <p className="text-[11px] font-semibold text-red-200">
                {tr(
                  '¿Confirmas borrar cookies, localStorage y datos de sesión y recargar la página?',
                  'Confirm clearing cookies, localStorage, and session data, and reload the page?'
                )}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  id="btn-cancel-clear-browser-data"
                  type="button"
                  disabled={isClearingData}
                  onClick={() => setIsClearDataConfirming(false)}
                  className="px-3 py-1.5 bg-white/10 hover:bg-white/15 text-slate-200 rounded-lg text-xs font-semibold transition-colors"
                >
                  {tr('Cancelar', 'Cancel')}
                </button>
                <button
                  id="btn-confirm-clear-browser-data"
                  type="button"
                  disabled={isClearingData}
                  onClick={handleConfirmClearBrowserData}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {isClearingData
                    ? tr('Limpiando...', 'Clearing...')
                    : tr('Sí, limpiar y recargar', 'Yes, clear & reload')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section 4: Force Save & Reset */}
        <div className="pt-3 border-t border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              id="btn-force-save-local"
              type="button"
              onClick={handleManualSave}
              className="py-2 px-3.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{tr('Guardar ahora', 'Save now')}</span>
            </button>

            {!isResetConfirming ? (
              <button
                id="btn-reset-settings-prompt"
                type="button"
                onClick={() => setIsResetConfirming(true)}
                className="py-2 px-3 bg-[#090B0F] hover:bg-red-500/15 border border-white/15 hover:border-red-400/40 text-slate-300 hover:text-red-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{tr('Restablecer valores', 'Reset defaults')}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  id="btn-confirm-reset-settings"
                  type="button"
                  onClick={handleConfirmReset}
                  className="py-1.5 px-3 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors"
                >
                  {tr('Confirmar', 'Confirm')}
                </button>
                <button
                  id="btn-cancel-reset-settings"
                  type="button"
                  onClick={() => setIsResetConfirming(false)}
                  className="py-1.5 px-2.5 bg-white/10 hover:bg-white/15 text-slate-200 rounded-lg text-xs transition-colors"
                >
                  {tr('Cancelar', 'Cancel')}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Discrete Privacy Policy & Terms Button */}
        <div className="mt-3 pt-2.5 border-t border-white/10 flex justify-center">
          <button
            id="btn-settings-open-legal"
            type="button"
            onClick={() => setIsLegalOpen(true)}
            className="w-full py-2 px-3 rounded-xl bg-[#090B0F] hover:bg-white/5 border border-white/10 hover:border-cyan-400/40 text-slate-300 hover:text-cyan-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>{tr('Política de Privacidad y Términos', 'Privacy Policy & Terms')}</span>
          </button>
        </div>
      </div>

      {/* Scrollable Privacy Policy & Terms Modal opened cleanly over Settings */}
      <LegalModal
        isOpen={isLegalOpen}
        initialTab="all"
        onClose={() => setIsLegalOpen(false)}
      />
    </div>
  );
}
