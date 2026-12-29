import { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Mic2,
  QrCode,
  Tv,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  Headphones,
  Layers,
  Grid2x2,
  ChevronDown,
  X,
  Settings,
} from 'lucide-react';
import { ChannelMode, DeckId, KaraokeState } from '../types';
import { syncManager, RemoteConnectionStatus } from '../lib/remoteSync';
import { listAudioOutputDevices } from '../lib/audioProcessor';
import { useTranslation } from '../lib/i18n';
import LanguageMenu from './LanguageMenu';

interface HeaderProps {
  currentView?: 'console' | 'stage' | 'remote';
  onViewChange?: (view: 'console' | 'stage' | 'remote') => void;
  onOpenQR: () => void;
  onOpenSendToTV: () => void;
  onOpenSettings?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  channelMode?: ChannelMode;
  onChannelModeChange?: (mode: ChannelMode) => void;
  headphoneVolume?: number;
  onHeadphoneVolumeChange?: (vol: number) => void;
  headphoneMix?: number;
  onHeadphoneMixChange?: (mix: number) => void;
  onToggleHeadphoneCue?: (deck: DeckId) => void;
  showPerformancePads?: boolean;
  onToggleShowPerformancePads?: () => void;
  headphoneSinkId?: string;
  onHeadphoneSinkIdChange?: (sinkId: string) => void;
  state?: KaraokeState;
}

export function Header({
  onOpenQR,
  onOpenSendToTV,
  onOpenSettings,
  isFullscreen = false,
  onToggleFullscreen,
  channelMode = 2,
  onChannelModeChange,
  headphoneVolume = 85,
  onHeadphoneVolumeChange,
  headphoneMix = 50,
  onHeadphoneMixChange,
  onToggleHeadphoneCue,
  showPerformancePads = true,
  onToggleShowPerformancePads,
  headphoneSinkId = 'default',
  onHeadphoneSinkIdChange,
  state,
}: HeaderProps) {
  const { tr } = useTranslation();
  const [remoteStatus, setRemoteStatus] = useState<RemoteConnectionStatus>(() =>
    syncManager.getConnectionStatus()
  );
  const [isDjPanelOpen, setIsDjPanelOpen] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState<Array<{ deviceId: string; label: string }>>([]);
  const panelWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsubRemote = syncManager.subscribeConnectionStatus(setRemoteStatus);
    return () => {
      unsubRemote();
    };
  }, []);

  useEffect(() => {
    if (!isDjPanelOpen) return;
    listAudioOutputDevices().then((list) => {
      if (list.length > 0) setAudioOutputs(list);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDjPanelOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (panelWrapRef.current && !panelWrapRef.current.contains(e.target as Node)) {
        setIsDjPanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [isDjPanelOpen]);

  // Active deck label for tooltip / live status
  const activeDeckLabel: DeckId | null = state
    ? state.activeDeck || 'A'
    : null;

  const activeCueCount = [
    state?.deckA?.headphoneCue,
    state?.deckB?.headphoneCue,
    channelMode >= 3 ? state?.deckC?.headphoneCue : false,
    channelMode === 4 ? state?.deckD?.headphoneCue : false,
  ].filter(Boolean).length;

  const activeDecksList: Array<{
    id: DeckId;
    label: string;
    active: boolean;
    accentClass: string;
  }> = [
    {
      id: 'A',
      label: 'Deck A',
      active: Boolean(state?.deckA?.headphoneCue),
      accentClass: 'border-cyan-400 bg-cyan-500/20 text-cyan-200',
    },
    {
      id: 'B',
      label: 'Deck B',
      active: Boolean(state?.deckB?.headphoneCue),
      accentClass: 'border-red-400 bg-red-500/20 text-red-200',
    },
    ...(channelMode >= 3
      ? [
          {
            id: 'C' as DeckId,
            label: 'Deck C',
            active: Boolean(state?.deckC?.headphoneCue),
            accentClass: 'border-amber-400 bg-amber-500/20 text-amber-200',
          },
        ]
      : []),
    ...(channelMode === 4
      ? [
          {
            id: 'D' as DeckId,
            label: 'Deck D',
            active: Boolean(state?.deckD?.headphoneCue),
            accentClass: 'border-emerald-400 bg-emerald-500/20 text-emerald-200',
          },
        ]
      : []),
  ];

  return (
    <header
      id="main-app-header"
      className="w-full bg-[#12141A] border-b border-white/10 px-2.5 sm:px-4 py-1.5 sticky top-0 z-40 backdrop-blur-md"
    >
      <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-2">
        {/* Brand Identity & P2P Connection Indicator */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-start">
          <a
            id="header-btn-back-portal"
            href="/?mode=portal"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-[#16181D] px-2.5 py-1.5 text-[11px] font-bold text-slate-200 transition-all hover:border-cyan-400/60 hover:bg-cyan-950/50 hover:text-white active:scale-95"
            title={tr('Volver a la página principal', 'Back to the home page')}
            aria-label={tr('Volver a la página principal', 'Back to the home page')}
          >
            <ArrowLeft className="h-3.5 w-3.5 stroke-[2.5] text-cyan-400" aria-hidden="true" />
            <span>{tr('Inicio', 'Home')}</span>
          </a>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-cyan-500 rounded-lg flex items-center justify-center shadow-[0_0_12px_rgba(6,182,212,0.4)] shrink-0">
              <Mic2 className="w-4 h-4 text-slate-950 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-white flex items-center leading-tight">
                  DL MIX-MASTER<span className="text-cyan-400 font-light ml-1">PRO</span>
                </h1>
                <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-400/20 uppercase tracking-wider">
                  KARAOKE {channelMode}CH
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[9.5px] uppercase tracking-widest text-slate-400 tabular-nums">
                  ID #{remoteStatus.shortCode}
                </span>
                {remoteStatus.isConnected ? (
                  <span
                    id="header-remote-connected-badge"
                    className="text-[9.5px] text-emerald-300 bg-emerald-500/20 border border-emerald-400/70 px-1.5 py-0.2 rounded font-mono font-bold flex items-center gap-1 shadow-[0_0_10px_rgba(16,185,129,0.4)]"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                    <span>{remoteStatus.connectedDeviceLabel}</span>
                    {remoteStatus.latencyMs !== null && (
                      <span className="text-[9px] text-emerald-200/80">• {remoteStatus.latencyMs}ms</span>
                    )}
                  </span>
                ) : (
                  <span
                    id="header-remote-waiting-badge"
                    className="text-[9.5px] text-cyan-400 font-mono flex items-center gap-1"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                    {remoteStatus.reconnecting
                      ? tr('RECONECTANDO P2P...', 'RECONNECTING P2P...')
                      : tr('QR P2P LISTO', 'QR P2P READY')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Essential Top Actions: Código QR, Ajustes de Canales y DJ, F11, Enviar a TV, ES/EN & Ajustes */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto justify-end relative" ref={panelWrapRef}>
          {/* 1. Código QR */}
          <button
            id="header-btn-qr-remote"
            onClick={onOpenQR}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap shrink-0 ${
              remoteStatus.isConnected
                ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.6)] ring-1 ring-emerald-300/70'
                : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-[0_0_12px_rgba(6,182,212,0.35)]'
            }`}
            title={
              remoteStatus.isConnected
                ? `${remoteStatus.connectedDeviceLabel} (ID #${remoteStatus.shortCode})`
                : tr(`Conectar celular por QR (ID #${remoteStatus.shortCode})`, `Connect phone via QR (ID #${remoteStatus.shortCode})`)
            }
          >
            <QrCode className="w-3.5 h-3.5 stroke-[2.5]" />
            {remoteStatus.isConnected ? (
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-950 animate-ping" />
                <span>{tr(`Celular #${remoteStatus.shortCode} Activo`, `Mobile #${remoteStatus.shortCode} Active`)}</span>
              </span>
            ) : (
              <span>{tr('Código QR', 'QR Code')}</span>
            )}
          </button>

          {/* 2. Ajustes de Canales y DJ (2/3/4 canales, Audífonos CUE, Pads) */}
          <button
            id="header-btn-dj-settings"
            type="button"
            onClick={() => setIsDjPanelOpen((prev) => !prev)}
            aria-expanded={isDjPanelOpen}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all active:scale-95 border whitespace-nowrap shrink-0 ${
              isDjPanelOpen || channelMode > 2 || activeCueCount > 0
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                : 'bg-[#16181D] hover:bg-cyan-950/50 border-white/15 hover:border-cyan-400/60 text-slate-200 hover:text-white'
            }`}
            title={tr(
              'Configurar modo de 2, 3 o 4 canales, preescucha en audífonos (CUE) y Performance Pads',
              'Configure 2, 3, or 4 channel mode, headphone CUE monitor, and Performance Pads'
            )}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 stroke-[2.5] text-cyan-400" />
            <span>{tr('Canales & DJ', 'Channels & DJ')}</span>
            <span className="px-1 py-0.2 rounded bg-black/40 border border-white/15 font-mono text-[9.5px] text-cyan-300 tabular-nums">
              {channelMode}CH
            </span>
            {activeCueCount > 0 && (
              <Headphones className="w-3 h-3 text-amber-300" />
            )}
            <ChevronDown className={`w-3 h-3 transition-transform ${isDjPanelOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* 3. Pantalla completa (F11) */}
          {onToggleFullscreen && (
            <button
              id="btn-console-fullscreen"
              type="button"
              onClick={onToggleFullscreen}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all active:scale-95 border whitespace-nowrap shrink-0 ${
                isFullscreen
                  ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.2)]'
                  : 'bg-[#16181D] hover:bg-cyan-950/50 border-white/15 hover:border-cyan-400/60 text-slate-200 hover:text-white'
              }`}
              title={
                isFullscreen
                  ? tr('Salir de pantalla completa de la consola (F11)', 'Exit console fullscreen (F11)')
                  : tr('Activar pantalla completa de la consola (F11)', 'Enter console fullscreen (F11)')
              }
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5 stroke-[2.5] text-cyan-400" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 stroke-[2.5] text-cyan-400" />
              )}
              <span>F11</span>
            </button>
          )}

          {/* 4. Enviar a TV (Ventana limpia de Segunda Pantalla en vivo) */}
          <button
            id="header-btn-send-tv"
            onClick={onOpenSendToTV}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all active:scale-95 border bg-[#16181D] hover:bg-cyan-950/50 border-cyan-500/40 hover:border-cyan-400 text-cyan-300 hover:text-white shadow-[0_0_12px_rgba(6,182,212,0.2)] whitespace-nowrap shrink-0"
            title={
              activeDeckLabel
                ? tr(
                    `Abrir segunda ventana limpia con la proyección en vivo del Deck ${activeDeckLabel}`,
                    `Open clean 2nd screen window with live projection from Deck ${activeDeckLabel}`
                  )
                : tr(
                    'Abrir segunda ventana limpia de proyección en pantalla completa',
                    'Open clean 2nd screen fullscreen projection window'
                  )
            }
          >
            <Tv className="w-3.5 h-3.5 stroke-[2.5] text-cyan-400" />
            <span>{tr('Enviar a TV', 'Send to TV')}</span>
          </button>

          {/* 5. Language selector with flags */}
          <LanguageMenu />

          {/* 6. Settings Button */}
          {onOpenSettings && (
            <button
              id="header-btn-settings"
              type="button"
              onClick={onOpenSettings}
              aria-label={tr('Ajustes y limpieza de datos', 'Settings & data cleanup')}
              title={tr('Ajustes, respaldo y limpiar cookies / datos', 'Settings, backup & clear cookies / data')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 bg-[#16181D] hover:bg-white/10 border border-white/15 hover:border-cyan-400/50 text-slate-200 hover:text-white transition-all active:scale-95 shrink-0"
            >
              <Settings className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              <span>{tr('Ajustes', 'Settings')}</span>
            </button>
          )}

          {/* Popover Panel: Ajustes de Canales y DJ */}
          {isDjPanelOpen && (
            <div
              id="dj-settings-panel"
              role="dialog"
              aria-label="Ajustes de Canales y DJ"
              className="absolute top-full right-0 mt-2 w-[340px] sm:w-[390px] bg-[#12141A] border border-white/15 rounded-xl p-3.5 shadow-2xl z-50 space-y-3 ring-1 ring-cyan-500/20"
            >
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                    {tr('Ajustes de Canales y DJ', 'Channels & DJ Settings')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDjPanelOpen(false)}
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                  title={tr('Cerrar ajustes', 'Close settings')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Section 1: Channel Mode 2 / 3 / 4 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-cyan-400" />
                    {tr('Modo de Canales en Consola', 'Console Channel Mode')}
                  </span>
                  <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                    {channelMode === 2 ? 'A / B' : channelMode === 3 ? 'A / B / C' : 'A / B / C / D'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-[#090B0F] p-1 rounded-lg border border-white/10">
                  {([2, 3, 4] as ChannelMode[]).map((modeVal) => (
                    <button
                      key={modeVal}
                      id={`btn-channel-mode-${modeVal}`}
                      type="button"
                      onClick={() => onChannelModeChange?.(modeVal)}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition-all whitespace-nowrap ${
                        channelMode === modeVal
                          ? 'bg-cyan-500 text-slate-950 shadow-[0_0_12px_rgba(6,182,212,0.35)]'
                          : 'text-slate-300 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {modeVal} {tr('Canales', 'Channels')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 2: Audífonos / Preescucha CUE */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Headphones className="w-3.5 h-3.5 text-amber-400" />
                    {tr('Preescucha en Audífonos (CUE)', 'Headphone Monitoring (CUE)')}
                  </span>
                  <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                    {tr('Nivel', 'Level')} {headphoneVolume}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {activeDecksList.map((item) => (
                    <button
                      key={item.id}
                      id={`btn-dj-panel-head-cue-${item.id}`}
                      type="button"
                      onClick={() => onToggleHeadphoneCue?.(item.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center justify-between transition-all ${
                        item.active
                          ? item.accentClass
                          : 'bg-[#090B0F] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Headphones className="w-3.5 h-3.5" />
                        <span>{item.label}</span>
                      </span>
                      <span className="font-mono text-[9.5px] uppercase">
                        {item.active ? 'CUE ON' : 'OFF'}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 bg-[#090B0F] px-2.5 py-1.5 rounded-lg border border-white/10">
                    <span className="text-[10px] font-mono text-slate-400 shrink-0 w-14">HEAD VOL</span>
                    <input
                      id="slider-dj-panel-headphone-vol"
                      type="range"
                      min={0}
                      max={100}
                      value={headphoneVolume}
                      onChange={(e) => onHeadphoneVolumeChange?.(Number(e.target.value))}
                      className="w-full h-1.5 accent-amber-400 cursor-pointer"
                      aria-label={tr('Volumen independiente de audífonos (HEAD)', 'Independent headphone volume (HEAD)')}
                    />
                    <span className="text-[10px] font-mono text-amber-300 w-9 text-right tabular-nums">
                      {headphoneVolume}%
                    </span>
                  </div>

                  {onHeadphoneMixChange && (
                    <div className="flex items-center gap-2 bg-[#090B0F] px-2.5 py-1.5 rounded-lg border border-white/10">
                      <span className="text-[10px] font-mono text-slate-400 shrink-0 w-14">MIX CUE</span>
                      <input
                        id="slider-dj-panel-headphone-mix"
                        type="range"
                        min={0}
                        max={100}
                        value={headphoneMix}
                        onChange={(e) => onHeadphoneMixChange(Number(e.target.value))}
                        className="w-full h-1.5 accent-cyan-400 cursor-pointer"
                        aria-label={tr('Balance de audífonos MIX (CUE a MASTER)', 'Headphone MIX balance (CUE to MASTER)')}
                      />
                      <span className="text-[10px] font-mono text-cyan-300 w-9 text-right tabular-nums">
                        {headphoneMix <= 12 ? 'CUE' : headphoneMix >= 88 ? 'MST' : `${headphoneMix}%`}
                      </span>
                    </div>
                  )}
                </div>

                {audioOutputs.length > 1 && onHeadphoneSinkIdChange && (
                  <div className="space-y-1">
                    <label
                      htmlFor="select-headphone-output-device"
                      className="text-[10px] text-slate-400 block"
                    >
                      {tr('Salida física para canales en Audífonos (CUE):', 'Physical output device for Headphone CUE:')}
                    </label>
                    <select
                      id="select-headphone-output-device"
                      value={headphoneSinkId}
                      onChange={(e) => onHeadphoneSinkIdChange(e.target.value)}
                      className="w-full bg-[#090B0F] border border-white/15 rounded-lg px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                    >
                      {audioOutputs.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {dev.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Section 3: Performance Pads & Hot Cues */}
              <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                    <Grid2x2 className="w-3.5 h-3.5 text-emerald-400" />
                    {tr('Performance Pads y Corte Vocal', 'Performance Pads & Vocal Cut')}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {tr('Banco de Hot Cues 1–16 y control de voz por deck', 'Hot Cue banks 1–16 & vocal control per deck')}
                  </p>
                </div>
                <button
                  id="btn-toggle-performance-pads"
                  type="button"
                  onClick={() => onToggleShowPerformancePads?.()}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition-colors shrink-0 ${
                    showPerformancePads
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                      : 'bg-[#090B0F] border-white/15 text-slate-400 hover:text-white'
                  }`}
                >
                  {showPerformancePads ? tr('ACTIVO', 'ACTIVE') : tr('OCULTO', 'HIDDEN')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
