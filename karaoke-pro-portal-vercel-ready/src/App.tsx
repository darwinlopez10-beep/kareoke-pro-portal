import { useState, useEffect, useCallback, useRef } from 'react';
import { ChannelMode, DeckId, DeckState, KaraokeState, Track, VocalMode } from './types';
import { syncManager, getPersistedActiveSession, createStageSnapshot } from './lib/remoteSync';
import { Header } from './components/Header';
import { DeckPlayer } from './components/DeckPlayer';
import { CrossfaderSection } from './components/CrossfaderSection';
import { QueueList } from './components/QueueList';
import { QRModal } from './components/QRModal';
import { LocalSearchModal } from './components/LocalSearchModal';
import { YouTubeSearchModal } from './components/YouTubeSearchModal';
import { HistoryModal } from './components/HistoryModal';
import { SettingsModal } from './components/SettingsModal';
import { LegalModal, LegalTab } from './components/LegalModal';
import { StageDisplayView } from './components/StageDisplayView';
import { RemoteControlView } from './components/RemoteControlView';
import { UnifiedSearchBar } from './components/UnifiedSearchBar';
import { LocalBrowserPanel } from './components/LocalBrowserPanel';
import { loadSavedConfig, saveConfigToStorage, PREFERRED_VIEW_KEY, HISTORY_STORAGE_KEY } from './lib/configStorage';
import { useTranslation } from './lib/i18n';
import { getCurrentAccount } from './lib/localAuth';
import { loadPersistedHistory, upsertTrackIntoHistory } from './lib/trackHistory';
import { loadSearchHistory, clearSearchHistory, saveSearchHistoryTrack } from './lib/searchHistoryStorage';
import {
  YouTubeSearchMode,
  loadYouTubeSearchMode,
  saveYouTubeSearchMode,
  subscribeYouTubeSearchMode,
} from './lib/youtubeModeStorage';
import {
  areDecksBeatAligned,
  calculateSyncedDeckBeatSettings,
  estimateTrackBpm,
  getEffectiveBpm,
  getNativeBpm,
} from './lib/beatGrid';
import { analyzeLocalAudioBeat } from './lib/beatAnalyzer';
import { setLiveMicrophoneState } from './lib/audioProcessor';
import {
  detectGenreProfile,
  evaluateCandidateForGenre,
  isMixedCompilationOrMegamix,
  type GenreProfile,
} from './lib/genreDetector';
import {
  buildLocalTracksFromFiles,
  ensureLiveBlobUrl,
  getLocalMediaBlob,
  isBlobUrlAlive,
  isLocalAudioTrack,
  registerLocalMediaBlob,
} from './lib/localMediaType';

const HOTCUES_STORAGE_KEY = 'dlmix_hotcues_v1';

function createInitialDeckState(): DeckState {
  return {
    track: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 100,
    pitch: 0,
    speed: 1.0,
    muted: false,
    bpm: 120,
    nativeBpm: 120,
    beatDetected: false,
    beatPhaseOffset: 0,
    pulseFrozen: false,
    frozenBeatIndex: 0,
    seekNonce: 0,
    mainCuePoint: 0,
    hotCues: {},
    headphoneCue: false,
    vocalMode: 'normal',
  };
}

function getDeckKeyName(deck: DeckId): 'deckA' | 'deckB' | 'deckC' | 'deckD' {
  if (deck === 'B') return 'deckB';
  if (deck === 'C') return 'deckC';
  if (deck === 'D') return 'deckD';
  return 'deckA';
}

function getHotCueTrackKey(track: Track | null | undefined): string {
  if (!track) return '';
  if (track.videoId) return `yt:${track.videoId}`;
  return `track:${(track.title || '').trim().toLowerCase()}::${(track.artist || '').trim().toLowerCase()}`;
}

function loadSavedTrackHotCues(track: Track | null | undefined): {
  mainCuePoint: number;
  hotCues: Record<number, number>;
} {
  const key = getHotCueTrackKey(track);
  if (!key || typeof localStorage === 'undefined') {
    return { mainCuePoint: 0, hotCues: {} };
  }
  try {
    const raw = localStorage.getItem(HOTCUES_STORAGE_KEY);
    if (!raw) return { mainCuePoint: 0, hotCues: {} };
    const map = JSON.parse(raw);
    const entry = map?.[key];
    if (!entry) return { mainCuePoint: 0, hotCues: {} };
    return {
      mainCuePoint: typeof entry.mainCuePoint === 'number' ? entry.mainCuePoint : 0,
      hotCues: entry.hotCues && typeof entry.hotCues === 'object' ? entry.hotCues : {},
    };
  } catch {
    return { mainCuePoint: 0, hotCues: {} };
  }
}

function persistTrackHotCues(
  track: Track | null | undefined,
  mainCuePoint: number,
  hotCues: Record<number, number>
) {
  const key = getHotCueTrackKey(track);
  if (!key || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(HOTCUES_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[key] = { mainCuePoint, hotCues, updatedAt: Date.now() };
    const entries = Object.entries(map);
    if (entries.length > 250) {
      entries.sort((a: any, b: any) => (a[1]?.updatedAt || 0) - (b[1]?.updatedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(-200));
      localStorage.setItem(HOTCUES_STORAGE_KEY, JSON.stringify(trimmed));
    } else {
      localStorage.setItem(HOTCUES_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

const DEFAULT_STATE: KaraokeState = {
  deckA: createInitialDeckState(),
  deckB: createInitialDeckState(),
  deckC: createInitialDeckState(),
  deckD: createInitialDeckState(),
  channelMode: 2,
  headphoneVolume: 85,
  headphoneMix: 50,
  micEnabled: false,
  micVolume: 80,
  showPerformancePads: true,
  masterVolume: 90,
  crossfader: 0, // Starts in the center (50/50)
  activeDeck: 'A',
  secondScreenActive: true,
  automixActive: false,
  autoplayActive: false,
  youtubeSearchMode: loadYouTubeSearchMode(),
  beatMixNonce: 0,
  beatMixTargetDeck: 'B',
  queue: [],
  history: [],
  audienceMessage: '¡Bienvenidos al Karaoke Pro! Escanea el código QR para pedir tu canción.',
  lastUpdated: Date.now(),
};

function resolveInitialView(): 'console' | 'stage' | 'remote' {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    const device = params.get('device');
    const peer = params.get('peer');
    const session = params.get('session') || params.get('room') || params.get('code');
    if (mode === 'remote' || device === 'mobile' || (mode !== 'console' && mode !== 'stage' && (peer || session))) {
      return 'remote';
    }
    if (mode === 'stage') return 'stage';
    if (mode === 'console') return 'console';
    try {
      const tabRemote = sessionStorage.getItem('karaoke_pro_tab_view') === 'remote';
      const isMobileUa =
        typeof navigator !== 'undefined' &&
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(navigator.userAgent);
      const persisted = getPersistedActiveSession();
      if (
        tabRemote ||
        (isMobileUa &&
          (persisted?.active || localStorage.getItem('dlmix_mobile_session_active') === '1'))
      ) {
        return 'remote';
      }
    } catch {}
  }
  return 'console';
}

export default function App() {
  const [currentView, setCurrentView] = useState<'console' | 'stage' | 'remote'>(resolveInitialView);
  const [state, setState] = useState<KaraokeState>(() => {
    if (resolveInitialView() === 'remote') {
      return syncManager.getCachedRemoteState() || DEFAULT_STATE;
    }
    return DEFAULT_STATE;
  });
  const [customTracks, setCustomTracks] = useState<Track[]>([]);

  // Modals
  const { tr } = useTranslation();
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [isLocalModalOpen, setIsLocalModalOpen] = useState(false);
  const [isYouTubeModalOpen, setIsYouTubeModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalTab>('terms');
  const [, setTargetDeckForSearch] = useState<DeckId | 'queue'>('A');
  const [headphoneSinkId, setHeadphoneSinkId] = useState<string>('default');
  const [micError, setMicError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  const [isAutomixActive, setIsAutomixActive] = useState(false);
  const [isAutoplayActive, setIsAutoplayActive] = useState(false);
  const [isAutomixTransitioning, setIsAutomixTransitioning] = useState(false);
  const [automixNotice, setAutomixNotice] = useState<string | null>(null);

  const crossfadeAnimationRef = useRef<number | null>(null);
  const tvProjectionWindowRef = useRef<Window | null>(null);
  const inFlightStageTransfersRef = useRef<Map<string, Promise<void>>>(new Map());
  const consoleBootTsRef = useRef<number>(Date.now());
  const userClearedHistoryAtRef = useRef<number>(0);
  const stateRef = useRef<KaraokeState>(state);
  stateRef.current = state;
  const projectionShadowRef = useRef<KaraokeState | null>(null);
  const stageSeqRef = useRef<number>(Date.now() * 100);
  const lastStageWindowSigRef = useRef<string>('');
  const lastStageWindowStructSigRef = useRef<string>('');
  const lastStageWindowSentAtRef = useRef<number>(0);
  const stageWindowTimerRef = useRef<number | null>(null);
  const pendingStageWindowRef = useRef<{ win: Window; state: KaraokeState; forceResync: boolean } | null>(null);

  const pushStageProjection = useCallback(
    (
      targetWin: Window | null | undefined,
      snapshot: KaraokeState,
      options?: { forceResync?: boolean; immediate?: boolean }
    ) => {
      if (typeof window === 'undefined' || !targetWin || targetWin.closed) return;

      const deckSig = (d?: DeckState) => {
        if (!d) return '';
        const qTime = d.track?.cdgUrl
          ? Math.floor((d.currentTime || 0) * 12)
          : Math.floor((d.currentTime || 0) * 0.5);
        return `${d.track?.id || ''}:${d.track?.url || ''}:${d.isPlaying ? 1 : 0}:${d.muted ? 1 : 0}:${d.volume ?? 100}:${d.speed || 1}:${d.seekNonce || 0}:${qTime}`;
      };
      const structSig = `${snapshot.secondScreenActive !== false ? 1 : 0}|${snapshot.activeDeck}|${snapshot.channelMode || 2}|${snapshot.deckA.track?.id || ''}|${snapshot.deckA.isPlaying ? 1 : 0}|${snapshot.deckA.seekNonce || 0}|${snapshot.deckB.track?.id || ''}|${snapshot.deckB.isPlaying ? 1 : 0}|${snapshot.deckB.seekNonce || 0}|${snapshot.deckC?.track?.id || ''}|${snapshot.deckC?.isPlaying ? 1 : 0}|${snapshot.deckD?.track?.id || ''}|${snapshot.deckD?.isPlaying ? 1 : 0}`;
      const fullSig = `${structSig}#${snapshot.masterVolume}#${Math.round(snapshot.crossfader)}#${deckSig(snapshot.deckA)}#${deckSig(snapshot.deckB)}#${deckSig(snapshot.deckC)}#${deckSig(snapshot.deckD)}`;

      const forceResync = Boolean(options?.forceResync);
      const isStructChange = structSig !== lastStageWindowStructSigRef.current;

      if (!forceResync && !options?.immediate && fullSig === lastStageWindowSigRef.current) {
        return;
      }

      const lightweight = createStageSnapshot(snapshot, ++stageSeqRef.current);
      const now = Date.now();
      const sendNow = () => {
        if (targetWin.closed) return;
        lastStageWindowStructSigRef.current = structSig;
        lastStageWindowSigRef.current = fullSig;
        lastStageWindowSentAtRef.current = Date.now();
        pendingStageWindowRef.current = null;
        if (stageWindowTimerRef.current !== null) {
          window.clearTimeout(stageWindowTimerRef.current);
          stageWindowTimerRef.current = null;
        }
        try {
          targetWin.postMessage(
            { type: 'STAGE_PROJECTION_SYNC', state: lightweight, forceResync },
            window.location.origin
          );
        } catch {}
      };

      if (forceResync || options?.immediate || isStructChange || now - lastStageWindowSentAtRef.current >= 45) {
        sendNow();
        return;
      }

      pendingStageWindowRef.current = { win: targetWin, state: lightweight, forceResync };
      lastStageWindowSigRef.current = fullSig;
      if (stageWindowTimerRef.current === null) {
        const waitMs = Math.max(12, 45 - (now - lastStageWindowSentAtRef.current));
        stageWindowTimerRef.current = window.setTimeout(() => {
          stageWindowTimerRef.current = null;
          const pending = pendingStageWindowRef.current;
          pendingStageWindowRef.current = null;
          if (!pending || pending.win.closed) return;
          lastStageWindowSentAtRef.current = Date.now();
          try {
            pending.win.postMessage(
              { type: 'STAGE_PROJECTION_SYNC', state: pending.state, forceResync: pending.forceResync },
              window.location.origin
            );
          } catch {}
        }, waitMs);
      }
    },
    []
  );
  const currentViewRef = useRef(currentView);
  currentViewRef.current = currentView;
  const customTracksRef = useRef<Track[]>(customTracks);
  customTracksRef.current = customTracks;
  const isAutomixRef = useRef<boolean>(false);
  const isAutoplayRef = useRef<boolean>(false);
  const availableResultsRef = useRef<Track[]>([]);
  const programmaticFadeModeRef = useRef<'automix' | 'autoplay' | null>(null);
  const automixTransitioningRef = useRef<boolean>(false);
  const automixTriggeredTrackKeysRef = useRef<Set<string>>(new Set());
  const automixLastTriggeredKeyRef = useRef<{ A: string; B: string }>({ A: '', B: '' });
  const automixLastTransitionAtRef = useRef<number>(0);
  const lastAutoplayEndRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const automixNoticeTimerRef = useRef<number | null>(null);
  const automixOrderedListRef = useRef<Track[]>([]);
  const automixCursorRef = useRef<number>(0);
  const automixActiveDeckRef = useRef<'A' | 'B'>('A');
  const automixLastPlayedPosRef = useRef<{ deck: 'A' | 'B'; time: number; dur: number }>({
    deck: 'A',
    time: 0,
    dur: 0,
  });
  const automixPreloadTimerRef = useRef<number | null>(null);
  const automixTransitionTimerRef = useRef<number | null>(null);
  const automixBlockedKeysRef = useRef<Set<string>>(new Set());
  const removedResultKeysRef = useRef<Set<string>>(new Set());
  const automixPlayedKeysRef = useRef<Set<string>>(new Set());
  const automixPlayedTitlesRef = useRef<Set<string>>(new Set());
  const automixReservedKeysRef = useRef<Set<string>>(new Set());
  const automixReservedTitlesRef = useRef<Set<string>>(new Set());
  const automixConsumedQueueIdsRef = useRef<Set<string>>(new Set());
  const automixLastNextNonceRef = useRef<number>(state.automixNextNonce || 0);
  const lastBeatMixNonceRef = useRef<number>(state.beatMixNonce || 0);
  const liveDeckClockRef = useRef<Record<DeckId, { time: number; ts: number }>>({
    A: { time: 0, ts: Date.now() },
    B: { time: 0, ts: Date.now() },
    C: { time: 0, ts: Date.now() },
    D: { time: 0, ts: Date.now() },
  });
  const getLiveDeckTime = useCallback((deck: DeckId): number => {
    const deckKey = getDeckKeyName(deck);
    const deckState = stateRef.current[deckKey] || createInitialDeckState();
    const anchor = liveDeckClockRef.current[deck];
    if (!deckState.isPlaying) {
      return anchor.time || deckState.currentTime || 0;
    }
    const elapsed = Math.max(0, (Date.now() - anchor.ts) / 1000);
    return anchor.time + elapsed * (deckState.speed || 1.0);
  }, []);
  const crossfadeIntervalRef = useRef<number | null>(null);
  const automixRelatedPoolRef = useRef<Track[]>([]);
  const automixLastSeedKeyRef = useRef<string>('');
  const automixActiveSingerRef = useRef<string>('');
  const automixActiveGenreRef = useRef<string>('');
  const automixSingerAttemptRef = useRef<number>(0);
  const automixProgrammaticKeysRef = useRef<{ A: string; B: string }>({ A: '', B: '' });
  const automixSeenDeckKeysRef = useRef<{ A: string; B: string }>({ A: '', B: '' });
  const automixFetchPromiseRef = useRef<Promise<Track[]> | null>(null);
  const automixConsecutiveErrorsRef = useRef<number>(0);
  const automixPreloadCooldownRef = useRef<{ A: number; B: number }>({ A: 0, B: 0 });
  const youtubeModeRef = useRef<YouTubeSearchMode>(loadYouTubeSearchMode());

  useEffect(() => {
    youtubeModeRef.current = loadYouTubeSearchMode();
    return subscribeYouTubeSearchMode((nextMode) => {
      if (youtubeModeRef.current !== nextMode) {
        youtubeModeRef.current = nextMode;
        automixRelatedPoolRef.current = [];
        automixLastSeedKeyRef.current = '';
      }
    });
  }, []);
  const localBlobRegistryRef = useRef<
    Map<string, { url: string; cdgUrl?: string; mediaType?: Track['mediaType']; duration?: number }>
  >(new Map());

  const registerLocalTrackUrl = useCallback((track: Track | null | undefined) => {
    if (!track || track.source !== 'local' || !track.url) return;
    const entry = {
      url: track.url,
      cdgUrl: track.cdgUrl,
      mediaType: track.mediaType,
      duration: track.duration,
    };
    if (track.id) {
      localBlobRegistryRef.current.set(`id:${track.id}`, entry);
    }
    const normKey = `meta:${(track.artist || '').trim().toLowerCase()}::${(track.title || '').trim().toLowerCase()}`;
    localBlobRegistryRef.current.set(normKey, entry);
  }, []);

  const resolveLiveLocalTrack = useCallback(
    (track: Track | null | undefined): Track | null => {
      if (!track) return null;
      if (track.source !== 'local') return track;
      if (track.url && track.url.startsWith('blob:')) {
        registerLocalTrackUrl(track);
        return track;
      }
      const byId = track.id ? localBlobRegistryRef.current.get(`id:${track.id}`) : undefined;
      const byMeta = localBlobRegistryRef.current.get(
        `meta:${(track.artist || '').trim().toLowerCase()}::${(track.title || '').trim().toLowerCase()}`
      );
      const hit = byId || byMeta;
      if (hit && hit.url) {
        return {
          ...track,
          url: hit.url,
          cdgUrl: track.cdgUrl || hit.cdgUrl,
          mediaType: track.mediaType || hit.mediaType,
        };
      }
      return track;
    },
    [registerLocalTrackUrl]
  );

  const handleToggleConsoleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (currentView !== 'console') return;
      if (e.key === 'F11') {
        e.preventDefault();
        handleToggleConsoleFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [currentView, handleToggleConsoleFullscreen]);

  const handleViewChange = (view: 'console' | 'stage' | 'remote') => {
    if (view === 'console' && !getCurrentAccount()) {
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('mode', 'console');
      window.location.href = url.toString();
      return;
    }
    setCurrentView(view);
    try {
      if (view === 'remote') {
        sessionStorage.setItem('karaoke_pro_tab_view', 'remote');
      } else {
        sessionStorage.removeItem('karaoke_pro_tab_view');
        localStorage.setItem(PREFERRED_VIEW_KEY, view);
      }
      syncManager.setViewRole(view);
    } catch (e) {}
  };

  // Parse URL query parameter for mode if navigated or linked
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get('mode');
      const device = params.get('device');
      const peer = params.get('peer');
      const session = params.get('session') || params.get('room') || params.get('code');
      if (mode === 'remote' || device === 'mobile' || (mode !== 'console' && mode !== 'stage' && (peer || session))) {
        setCurrentView('remote');
        try {
          sessionStorage.setItem('karaoke_pro_tab_view', 'remote');
        } catch {}
      } else if (mode === 'stage') {
        setCurrentView('stage');
      } else if (mode === 'console' && getCurrentAccount()) {
        setCurrentView('console');
      }
    }
  }, []);

  // Restore saved session configuration from localStorage on startup (console window only)
  useEffect(() => {
    if (currentView !== 'console') return;

    const saved = loadSavedConfig();
    if (saved) {
      const isStaleLocalTrack = (t: any) =>
        Boolean(t?.id?.startsWith('local-') || (typeof t?.url === 'string' && t.url.startsWith('blob:')));
      const cleanDeckATrack = isStaleLocalTrack(saved.deckA?.track) ? null : saved.deckA?.track;
      const cleanDeckBTrack = isStaleLocalTrack(saved.deckB?.track) ? null : saved.deckB?.track;
      const cleanDeckCTrack = isStaleLocalTrack(saved.deckC?.track) ? null : saved.deckC?.track;
      const cleanDeckDTrack = isStaleLocalTrack(saved.deckD?.track) ? null : saved.deckD?.track;
      const cleanQueue = Array.isArray(saved.queue)
        ? saved.queue.filter((t: any) => !isStaleLocalTrack(t))
        : [];
      const restoredHistory = loadPersistedHistory(saved.history);

      const restoreDeck = (base: DeckState, savedDeck: any, cleanTrack: Track | null | undefined): DeckState => {
        const finalTrack = cleanTrack !== undefined ? cleanTrack : base.track;
        const cueCache = finalTrack ? loadSavedTrackHotCues(finalTrack) : { mainCuePoint: 0, hotCues: {} };
        return {
          ...base,
          track: finalTrack,
          volume:
            typeof savedDeck?.volume === 'number' && savedDeck.volume > 0 ? savedDeck.volume : base.volume,
          pitch: typeof savedDeck?.pitch === 'number' ? savedDeck.pitch : base.pitch,
          speed: typeof savedDeck?.speed === 'number' ? savedDeck.speed : base.speed,
          muted: false,
          headphoneCue: Boolean(savedDeck?.headphoneCue),
          vocalMode:
            savedDeck?.vocalMode === 'soft' || savedDeck?.vocalMode === 'instrumental'
              ? savedDeck.vocalMode
              : 'normal',
          mainCuePoint:
            typeof savedDeck?.mainCuePoint === 'number' ? savedDeck.mainCuePoint : cueCache.mainCuePoint,
          hotCues:
            savedDeck?.hotCues && typeof savedDeck.hotCues === 'object' ? savedDeck.hotCues : cueCache.hotCues,
        };
      };

      setState((prev) => ({
        ...prev,
        channelMode:
          saved.channelMode === 3 || saved.channelMode === 4 || saved.channelMode === 2
            ? saved.channelMode
            : prev.channelMode || 2,
        headphoneVolume:
          typeof saved.headphoneVolume === 'number' ? saved.headphoneVolume : prev.headphoneVolume ?? 85,
        headphoneMix:
          typeof saved.headphoneMix === 'number' ? saved.headphoneMix : prev.headphoneMix ?? 50,
        micVolume:
          typeof saved.micVolume === 'number' ? saved.micVolume : prev.micVolume ?? 80,
        micEnabled: false,
        showPerformancePads:
          typeof saved.showPerformancePads === 'boolean'
            ? saved.showPerformancePads
            : prev.showPerformancePads ?? true,
        masterVolume:
          typeof saved.masterVolume === 'number' && saved.masterVolume > 0
            ? saved.masterVolume
            : prev.masterVolume,
        crossfader: typeof saved.crossfader === 'number' ? saved.crossfader : prev.crossfader,
        activeDeck: saved.activeDeck || prev.activeDeck,
        secondScreenActive: saved.secondScreenActive !== undefined ? saved.secondScreenActive : prev.secondScreenActive,
        automixActive: false,
        autoplayActive: false,
        youtubeSearchMode: prev.youtubeSearchMode || saved.youtubeSearchMode || loadYouTubeSearchMode(),
        deckA: restoreDeck(prev.deckA, saved.deckA, cleanDeckATrack),
        deckB: restoreDeck(prev.deckB, saved.deckB, cleanDeckBTrack),
        deckC: restoreDeck(prev.deckC || createInitialDeckState(), saved.deckC, cleanDeckCTrack),
        deckD: restoreDeck(prev.deckD || createInitialDeckState(), saved.deckD, cleanDeckDTrack),
        queue: cleanQueue,
        history: restoredHistory.length > 0 ? restoredHistory : prev.history,
        audienceMessage: saved.audienceMessage || prev.audienceMessage,
        lastUpdated: Date.now(),
      }));
      if (Array.isArray(saved.customTracks) && saved.customTracks.length > 0) {
        const liveSavedCustom = saved.customTracks.filter(
          (t: any) => !(typeof t?.url === 'string' && t.url.startsWith('blob:'))
        );
        if (liveSavedCustom.length > 0) {
          setCustomTracks(liveSavedCustom);
        }
      }
    } else {
      const fallbackHistory = loadPersistedHistory();
      if (fallbackHistory.length > 0) {
        setState((prev) => ({
          ...prev,
          history: fallbackHistory,
          lastUpdated: Date.now(),
        }));
      }
    }
  }, [currentView]);

  // Register live local blob URLs whenever customTracks changes
  useEffect(() => {
    customTracks.forEach((track) => registerLocalTrackUrl(track));
  }, [customTracks, registerLocalTrackUrl]);

  // Save updates to localStorage (throttled ~1s) & broadcast live snapshot to secondary projection window
  const saveStorageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStorageSaveAtRef = useRef<number>(0);
  useEffect(() => {
    if (currentView !== 'console') return;
    projectionShadowRef.current = state;
    const liveSnapshot: KaraokeState = {
      ...state,
      deckA: { ...state.deckA, currentTime: getLiveDeckTime('A') },
      deckB: { ...state.deckB, currentTime: getLiveDeckTime('B') },
      deckC: state.deckC ? { ...state.deckC, currentTime: getLiveDeckTime('C') } : undefined,
      deckD: state.deckD ? { ...state.deckD, currentTime: getLiveDeckTime('D') } : undefined,
      lastUpdated: Date.now(),
    };
    const stampedSnapshot = createStageSnapshot(liveSnapshot, stageSeqRef.current);
    syncManager.broadcastSnapshot({ ...liveSnapshot, _stageSeq: stampedSnapshot._stageSeq });
    pushStageProjection(tvProjectionWindowRef.current, liveSnapshot);
    const now = Date.now();
    const elapsed = now - lastStorageSaveAtRef.current;
    if (elapsed >= 1000) {
      lastStorageSaveAtRef.current = now;
      if (saveStorageTimerRef.current) {
        clearTimeout(saveStorageTimerRef.current);
        saveStorageTimerRef.current = null;
      }
      saveConfigToStorage(state, customTracks);
    } else if (!saveStorageTimerRef.current) {
      saveStorageTimerRef.current = setTimeout(() => {
        saveStorageTimerRef.current = null;
        lastStorageSaveAtRef.current = Date.now();
        saveConfigToStorage(stateRef.current, customTracksRef.current);
      }, 1000 - elapsed);
    }
  }, [state, customTracks, currentView, getLiveDeckTime, pushStageProjection]);

  useEffect(() => {
    if (currentView !== 'console' || typeof window === 'undefined') return;
    const handleFlushOnUnload = () => {
      if (saveStorageTimerRef.current) {
        clearTimeout(saveStorageTimerRef.current);
        saveStorageTimerRef.current = null;
      }
      saveConfigToStorage(stateRef.current, customTracksRef.current);
    };
    window.addEventListener('beforeunload', handleFlushOnUnload);
    return () => {
      window.removeEventListener('beforeunload', handleFlushOnUnload);
      if (saveStorageTimerRef.current) {
        clearTimeout(saveStorageTimerRef.current);
        saveStorageTimerRef.current = null;
      }
    };
  }, [currentView]);

  // Initialize remote synchronization
  useEffect(() => {
    syncManager.init();
    const unsubscribe = syncManager.subscribe((newState) => {
      if (currentViewRef.current === 'console') {
        if (
          (newState.youtubeSearchMode === 'karaoke' || newState.youtubeSearchMode === 'regular') &&
          newState.youtubeSearchMode !== youtubeModeRef.current &&
          newState.youtubeSearchMode !== stateRef.current.youtubeSearchMode
        ) {
          saveYouTubeSearchMode(newState.youtubeSearchMode);
        }
        const resolvedDeckATrack = resolveLiveLocalTrack(newState.deckA?.track);
        const resolvedDeckBTrack = resolveLiveLocalTrack(newState.deckB?.track);
        const resolvedDeckCTrack = resolveLiveLocalTrack(newState.deckC?.track);
        const resolvedDeckDTrack = resolveLiveLocalTrack(newState.deckD?.track);
        const preserveConsoleHistory =
          userClearedHistoryAtRef.current === 0 &&
          (!Array.isArray(newState.history) || newState.history.length === 0) &&
          stateRef.current.history.length > 0 &&
          (newState.lastUpdated || 0) <= consoleBootTsRef.current;
        const resolvedHistory = preserveConsoleHistory ? stateRef.current.history : newState.history;
        const needsLocalFix =
          preserveConsoleHistory ||
          newState.deckA?.muted ||
          newState.deckB?.muted ||
          newState.deckC?.muted ||
          newState.deckD?.muted ||
          resolvedDeckATrack !== newState.deckA?.track ||
          resolvedDeckBTrack !== newState.deckB?.track ||
          resolvedDeckCTrack !== newState.deckC?.track ||
          resolvedDeckDTrack !== newState.deckD?.track;
        if (needsLocalFix) {
          setState({
            ...newState,
            history: resolvedHistory,
            deckA: { ...newState.deckA, track: resolvedDeckATrack, muted: false },
            deckB: { ...newState.deckB, track: resolvedDeckBTrack, muted: false },
            deckC: newState.deckC
              ? { ...newState.deckC, track: resolvedDeckCTrack, muted: false }
              : createInitialDeckState(),
            deckD: newState.deckD
              ? { ...newState.deckD, track: resolvedDeckDTrack, muted: false }
              : createInitialDeckState(),
          });
          return;
        }
        // Guard Console on boot against stale dead blob: URLs lingering in server memory across reloads
        (['deckA', 'deckB', 'deckC', 'deckD'] as const).forEach((dk) => {
          const trk = (newState[dk] as DeckState | undefined)?.track;
          if (
            trk?.source === 'local' &&
            trk.url?.startsWith('blob:') &&
            !getLocalMediaBlob(trk.url, trk.id)
          ) {
            const staleUrl = trk.url;
            const staleId = trk.id;
            void isBlobUrlAlive(staleUrl).then((alive) => {
              if (!alive && currentViewRef.current === 'console') {
                setState((prev) => {
                  const curDeck = prev[dk] as DeckState | undefined;
                  if (curDeck?.track?.id === staleId && curDeck?.track?.url === staleUrl) {
                    return {
                      ...prev,
                      [dk]: { ...curDeck, track: null, isPlaying: false, currentTime: 0 },
                    };
                  }
                  return prev;
                });
              }
            });
          }
        });
      }
      setState(newState);
    });
    return () => unsubscribe();
  }, [resolveLiveLocalTrack]);

  const cleanTrackBaseId = useCallback((id?: string | null): string => {
    if (!id || typeof id !== 'string') return '';
    return id.replace(/-(?:ap|am|q)-\d+.*$/, '').trim();
  }, []);

  const getTrackKey = useCallback((track: Track | null | undefined): string => {
    if (!track) return '';
    if (track.videoId) return `yt:${track.videoId}`;
    if (track.url) return `url:${track.url}`;
    return `id:${cleanTrackBaseId(track.id) || track.id}`;
  }, [cleanTrackBaseId]);

  const extractClientSingerName = useCallback((track: Track | null | undefined): string => {
    if (!track) return '';
    const genericRegex =
      /^(youtube|youtube video|youtube music|youtube mix|youtube autoplay|automix|enlace directo youtube|archivo local|m[uú]sica oficial|canal oficial|desconocido|varios|artistas? varios|artista youtube|karaoke|mundo karaoke|karaoke hits|karaoke pro|karaoke planet|sing hits|singking|top hits|latin hits|pop hits|music hits|music mix|live music|canal musica|official channel)$/i;
    const cleanPart = (raw?: string) =>
      (raw || '')
        .replace(/\s*-\s*topic$/i, '')
        .replace(/\b(vevo|oficial|official|channel|tv|music)\b$/i, '')
        .replace(/\s+/g, ' ')
        .trim();

    const cleanedArtist = cleanPart(track.artist);
    if (cleanedArtist.length >= 2 && !genericRegex.test(cleanedArtist)) {
      return cleanedArtist;
    }

    const strippedTitle = (track.title || '')
      .replace(/\([^)]*\)/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\|.*$/g, '')
      .trim();
    if (strippedTitle.includes(' - ')) {
      const [left, right] = strippedTitle.split(' - ').map((p) => cleanPart(p));
      if (left && !genericRegex.test(left) && !/karaoke/i.test(left)) return left;
      if (right && !genericRegex.test(right) && !/karaoke/i.test(right)) return right;
    }
    return '';
  }, []);

  const resolveTrackGenreProfile = useCallback(
    (track?: Track | null, fallbackGenreLabel?: string): GenreProfile | null => {
      const direct = track
        ? detectGenreProfile(`${track.title || ''} ${track.artist || ''}`, track.genre)
        : null;
      if (direct) return direct;
      const fallback = fallbackGenreLabel || automixActiveGenreRef.current;
      return fallback ? detectGenreProfile('', fallback) : null;
    },
    []
  );

  const normalizeAutomixTitle = useCallback((raw?: string, singerName?: string): string => {
    if (!raw || typeof raw !== 'string') return '';
    let text = raw
      .replace(/\|.*$/g, ' ')
      .replace(/\/\/.*$/g, ' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(
        /\b(official|video|oficial|audio|lyrics?|letra|con letra|videoclip|video clip|subtitulado|hd|4k|hq|mv|remastered|remasterizado|en vivo|live|en directo|acustico|acoustic|version|feat\.?|ft\.?|karaoke|pista|instrumental|topic|vevo)\b/g,
        ' '
      );

    if (singerName) {
      const cleanSinger = singerName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .trim();
      if (cleanSinger.length >= 3) {
        const escaped = cleanSinger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
        text = text.replace(new RegExp(`\\b${escaped}\\b`, 'g'), ' ');
      }
    }

    return text
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }, []);

  const isTrackAlreadyPlayed = useCallback(
    (track: Track | null | undefined, singerHint?: string): boolean => {
      if (!track) return false;
      const k = getTrackKey(track);
      if (k && automixPlayedKeysRef.current.has(k)) return true;
      const baseId = cleanTrackBaseId(track.id);
      if (baseId && automixPlayedKeysRef.current.has(`rawid:${baseId}`)) return true;
      const singer = singerHint || extractClientSingerName(track);
      const norm1 = normalizeAutomixTitle(track.title);
      const norm2 = normalizeAutomixTitle(track.title, singer);
      if (norm1.length >= 2 && automixPlayedTitlesRef.current.has(norm1)) return true;
      if (norm2.length >= 2 && automixPlayedTitlesRef.current.has(norm2)) return true;
      return false;
    },
    [cleanTrackBaseId, extractClientSingerName, getTrackKey, normalizeAutomixTitle]
  );

  const reserveAutomixTrack = useCallback(
    (track: Track | null | undefined, singerHint?: string) => {
      if (!track) return;
      const k = getTrackKey(track);
      if (k) {
        automixReservedKeysRef.current.add(k);
      }
      const singer = singerHint || extractClientSingerName(track);
      const norm1 = normalizeAutomixTitle(track.title);
      const norm2 = normalizeAutomixTitle(track.title, singer);
      if (norm1.length >= 3) automixReservedTitlesRef.current.add(norm1);
      if (norm2.length >= 3) automixReservedTitlesRef.current.add(norm2);

      if (automixRelatedPoolRef.current.length > 0) {
        automixRelatedPoolRef.current = automixRelatedPoolRef.current.filter((item) => {
          const itemKey = getTrackKey(item);
          const itemNorm1 = normalizeAutomixTitle(item.title);
          const itemNorm2 = normalizeAutomixTitle(item.title, singer);
          if (k && itemKey === k) return false;
          if (norm1.length >= 3 && (itemNorm1 === norm1 || itemNorm2 === norm1)) return false;
          if (norm2.length >= 3 && (itemNorm1 === norm2 || itemNorm2 === norm2)) return false;
          return true;
        });
      }
    },
    [extractClientSingerName, getTrackKey, normalizeAutomixTitle]
  );

  const doesDeckHoldFreshNextTrack = useCallback(
    (deckId: 'A' | 'B', activeTrack?: Track | null): boolean => {
      const s = stateRef.current;
      const deckState = deckId === 'A' ? s.deckA : s.deckB;
      const cand = deckState.track;
      if (!cand) return false;

      const candKey = getTrackKey(cand);
      if (!candKey || automixBlockedKeysRef.current.has(candKey) || removedResultKeysRef.current.has(candKey)) return false;

      const activeKey = getTrackKey(activeTrack);
      if (activeKey && candKey === activeKey) return false;

      const singer = extractClientSingerName(activeTrack) || extractClientSingerName(cand) || automixActiveSingerRef.current;
      const activeNorm1 = normalizeAutomixTitle(activeTrack?.title);
      const activeNorm2 = normalizeAutomixTitle(activeTrack?.title, singer);
      const candNorm1 = normalizeAutomixTitle(cand.title);
      const candNorm2 = normalizeAutomixTitle(cand.title, singer);
      if (
        (activeNorm1.length >= 3 && (candNorm1 === activeNorm1 || candNorm2 === activeNorm1)) ||
        (activeNorm2.length >= 3 && (candNorm1 === activeNorm2 || candNorm2 === activeNorm2))
      ) {
        return false;
      }

      if (isTrackAlreadyPlayed(cand, singer)) return false;
      if ((deckState.currentTime || 0) > 1.5 && !deckState.isPlaying) return false;

      const isPlayableSource =
        (cand.source === 'youtube' && Boolean(cand.videoId)) || (cand.source === 'local' && Boolean(cand.url));
      if (!isPlayableSource) return false;

      // Respect tracks manually cued by the user on the alternate deck
      const isManuallyCuedOnDeck = automixProgrammaticKeysRef.current[deckId] !== candKey;
      if (isManuallyCuedOnDeck) {
        return true;
      }

      const activeGenreProfile = resolveTrackGenreProfile(activeTrack);
      const isKaraoke = youtubeModeRef.current === 'karaoke';
      if (!isKaraoke && cand.source === 'youtube' && /\b(karaoke|pista\s+karaoke|instrumental\s+karaoke)\b/i.test(cand.title || '')) {
        return false;
      }
      if (activeGenreProfile) {
        const evalCand = evaluateCandidateForGenre(
          cand.title,
          `${cand.artist || ''} ${cand.genre || ''}`,
          activeGenreProfile,
          { isKaraokeMode: isKaraoke, durationSeconds: cand.duration }
        );
        if (!evalCand.keep) return false;
      }

      return true;
    },
    [extractClientSingerName, getTrackKey, isTrackAlreadyPlayed, normalizeAutomixTitle, resolveTrackGenreProfile]
  );

  const recordSessionPlayedTrack = useCallback(
    (track: Track | null | undefined) => {
      if (!track) return;
      const k = getTrackKey(track);
      if (k) {
        automixPlayedKeysRef.current.add(k);
        automixReservedKeysRef.current.add(k);
      }
      const baseId = cleanTrackBaseId(track.id);
      if (baseId) {
        automixPlayedKeysRef.current.add(`rawid:${baseId}`);
        automixReservedKeysRef.current.add(`rawid:${baseId}`);
      }
      const singer = extractClientSingerName(track);
      const norm1 = normalizeAutomixTitle(track.title);
      const norm2 = normalizeAutomixTitle(track.title, singer);
      if (norm1.length >= 2) {
        automixPlayedTitlesRef.current.add(norm1);
        automixReservedTitlesRef.current.add(norm1);
      }
      if (norm2.length >= 2) {
        automixPlayedTitlesRef.current.add(norm2);
        automixReservedTitlesRef.current.add(norm2);
      }
      if (automixRelatedPoolRef.current.length > 0) {
        automixRelatedPoolRef.current = automixRelatedPoolRef.current.filter((item) => {
          const itemKey = getTrackKey(item);
          const itemBaseId = cleanTrackBaseId(item.id);
          const itemNorm1 = normalizeAutomixTitle(item.title);
          const itemNorm2 = normalizeAutomixTitle(item.title, singer);
          if (k && itemKey === k) return false;
          if (baseId && itemBaseId === baseId) return false;
          if (norm1.length >= 2 && (itemNorm1 === norm1 || itemNorm2 === norm1)) return false;
          if (norm2.length >= 2 && (itemNorm1 === norm2 || itemNorm2 === norm2)) return false;
          return true;
        });
      }
    },
    [cleanTrackBaseId, extractClientSingerName, getTrackKey, normalizeAutomixTitle]
  );

  // Dispatch action to sync manager with immediate optimistic state update
  const dispatch = useCallback((action: any) => {
    let outboundAction = action;
    const validDeck = (d: any): d is DeckId => d === 'A' || d === 'B' || d === 'C' || d === 'D';

    if (action?.type === 'PLAY_DECK' && validDeck(action.deck)) {
      const dk = getDeckKeyName(action.deck);
      const ds = stateRef.current[dk];
      if (ds?.track) {
        recordSessionPlayedTrack(ds.track);
        if (currentViewRef.current === 'console' && !isAutomixRef.current && ds.track.source === 'youtube') {
          saveSearchHistoryTrack(ds.track);
        }
      }
      liveDeckClockRef.current[action.deck] = { time: getLiveDeckTime(action.deck), ts: Date.now() };
    } else if (action?.type === 'PAUSE_DECK' && validDeck(action.deck)) {
      liveDeckClockRef.current[action.deck] = { time: getLiveDeckTime(action.deck), ts: Date.now() };
    } else if (action?.type === 'STOP_DECK' && validDeck(action.deck)) {
      const dk = getDeckKeyName(action.deck);
      const ds = stateRef.current[dk];
      if (ds?.track && (ds.isPlaying || (ds.currentTime || 0) > 0.5)) {
        recordSessionPlayedTrack(ds.track);
      }
      liveDeckClockRef.current[action.deck] = { time: 0, ts: Date.now() };
    } else if (action?.type === 'LOAD_TRACK' && validDeck(action.deck)) {
      liveDeckClockRef.current[action.deck] = { time: 0, ts: Date.now() };
      if (currentViewRef.current === 'console' && action.track?.source === 'youtube') {
        const trackKey = getTrackKey(action.track);
        const isAutomixProgrammatic =
          (action.deck === 'A' || action.deck === 'B') &&
          automixProgrammaticKeysRef.current[action.deck] === trackKey;
        if (!isAutomixRef.current && !isAutomixProgrammatic) {
          saveSearchHistoryTrack(action.track);
        }
      }
    } else if (action?.type === 'SEEK_DECK' && validDeck(action.deck)) {
      liveDeckClockRef.current[action.deck] = { time: Math.max(0, Number(action.time) || 0), ts: Date.now() };
    } else if (action?.type === 'SET_DECK_BEAT_SETTINGS' && validDeck(action.deck)) {
      if (typeof action.seekTime === 'number' && !isNaN(action.seekTime)) {
        liveDeckClockRef.current[action.deck] = { time: Math.max(0, action.seekTime), ts: Date.now() };
      }
    } else if (action?.type === 'SYNC_TIME' && validDeck(action.deck)) {
      liveDeckClockRef.current[action.deck] = { time: Number(action.currentTime) || 0, ts: Date.now() };
    } else if (action?.type === 'SYNC_DECK_BEAT') {
      const srcDeck: 'A' | 'B' = action.deck === 'B' ? 'B' : 'A';
      const tgtDeck: 'A' | 'B' = action.targetDeck === 'A' ? 'A' : 'B';
      const srcState = srcDeck === 'A' ? stateRef.current.deckA : stateRef.current.deckB;
      const tgtState = tgtDeck === 'A' ? stateRef.current.deckA : stateRef.current.deckB;
      const computed = calculateSyncedDeckBeatSettings(
        srcState,
        tgtState,
        getLiveDeckTime(srcDeck),
        getLiveDeckTime(tgtDeck)
      );
      const nextSeek = typeof action.seekTime === 'number' ? action.seekTime : computed.seekTime;
      liveDeckClockRef.current[srcDeck] = { time: Math.max(0, nextSeek), ts: Date.now() };
      outboundAction = {
        ...action,
        bpm: typeof action.bpm === 'number' ? action.bpm : computed.bpm,
        speed: typeof action.speed === 'number' ? action.speed : computed.speed,
        beatPhaseOffset:
          typeof action.beatPhaseOffset === 'number' ? action.beatPhaseOffset : computed.beatPhaseOffset,
        seekTime: Math.max(0, nextSeek),
      };
    } else if (action?.type === 'SET_YOUTUBE_SEARCH_MODE') {
      const explicitMode: YouTubeSearchMode = action.mode === 'regular' ? 'regular' : 'karaoke';
      if (loadYouTubeSearchMode() !== explicitMode) {
        saveYouTubeSearchMode(explicitMode);
      }
      outboundAction = { ...action, mode: explicitMode };
    } else if (action?.type === 'CLEAR_HISTORY') {
      userClearedHistoryAtRef.current = Date.now();
      automixPlayedKeysRef.current.clear();
      automixPlayedTitlesRef.current.clear();
      automixReservedKeysRef.current.clear();
      automixReservedTitlesRef.current.clear();
      automixConsumedQueueIdsRef.current.clear();
      clearSearchHistory();
      try {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
      } catch {}
      saveConfigToStorage({ ...stateRef.current, history: [] }, customTracksRef.current);
    }

    setState((prev) => {
      const next: KaraokeState = { ...prev };
      switch (outboundAction.type) {
        case 'PLAY_DECK':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            if (!cur.track) break;
            next.activeDeck = outboundAction.deck;
            next[dk] = { ...cur, isPlaying: true };
            next.history = upsertTrackIntoHistory(next.history || [], cur.track, outboundAction.deck, {
              fromPlay: true,
            });
          }
          break;

        case 'PAUSE_DECK':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = { ...cur, isPlaying: false };
          }
          break;

        case 'STOP_DECK':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = {
              ...cur,
              isPlaying: false,
              currentTime: 0,
              seekNonce: (cur.seekNonce || 0) + 1,
            };
          }
          break;

        case 'SET_ACTIVE_DECK':
          if (validDeck(outboundAction.deck)) {
            next.activeDeck = outboundAction.deck;
            next.secondScreenActive = true;
          }
          break;

        case 'SET_SECOND_SCREEN':
          next.secondScreenActive = Boolean(outboundAction.enabled);
          if (validDeck(outboundAction.deck)) {
            next.activeDeck = outboundAction.deck;
          }
          break;

        case 'TOGGLE_SECOND_SCREEN':
          next.secondScreenActive = !Boolean(next.secondScreenActive);
          break;

        case 'SET_AUTOMIX':
          next.automixActive = Boolean(outboundAction.enabled);
          break;

        case 'TOGGLE_AUTOMIX':
          next.automixActive = !Boolean(next.automixActive);
          break;

        case 'SET_AUTOPLAY':
          next.autoplayActive = Boolean(outboundAction.enabled);
          break;

        case 'TOGGLE_AUTOPLAY':
          next.autoplayActive = !Boolean(next.autoplayActive);
          break;

        case 'SET_YOUTUBE_SEARCH_MODE': {
          const explicitMode: YouTubeSearchMode =
            outboundAction.mode === 'regular' ? 'regular' : 'karaoke';
          next.youtubeSearchMode = explicitMode;
          break;
        }

        case 'SET_CHANNEL_MODE': {
          const modeVal: ChannelMode =
            outboundAction.channelMode === 4 ? 4 : outboundAction.channelMode === 3 ? 3 : 2;
          next.channelMode = modeVal;
          if (!next.deckC) next.deckC = createInitialDeckState();
          if (!next.deckD) next.deckD = createInitialDeckState();
          break;
        }

        case 'SET_HEADPHONE_VOLUME':
          next.headphoneVolume = Math.max(0, Math.min(100, Number(outboundAction.volume) || 0));
          break;

        case 'SET_HEADPHONE_MIX':
          next.headphoneMix = Math.max(0, Math.min(100, Number(outboundAction.mix) || 0));
          break;

        case 'SET_MIC_ENABLED':
          next.micEnabled =
            typeof outboundAction.enabled === 'boolean'
              ? outboundAction.enabled
              : !Boolean(next.micEnabled);
          break;

        case 'SET_MIC_VOLUME':
          next.micVolume = Math.max(0, Math.min(100, Number(outboundAction.volume) || 0));
          break;

        case 'SET_SHOW_PERFORMANCE_PADS':
          next.showPerformancePads = Boolean(outboundAction.enabled);
          break;

        case 'SET_DECK_HEADPHONE_CUE':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            const enabled =
              typeof outboundAction.enabled === 'boolean'
                ? outboundAction.enabled
                : !Boolean(cur.headphoneCue);
            next[dk] = { ...cur, headphoneCue: enabled };
          }
          break;

        case 'SET_DECK_VOCAL_MODE':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            const vMode: VocalMode =
              outboundAction.vocalMode === 'soft' || outboundAction.vocalMode === 'instrumental'
                ? outboundAction.vocalMode
                : 'normal';
            next[dk] = { ...cur, vocalMode: vMode };
          }
          break;

        case 'SET_DECK_MAIN_CUE':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            const cueVal = Math.max(0, Number(outboundAction.time) || 0);
            next[dk] = { ...cur, mainCuePoint: cueVal };
            persistTrackHotCues(cur.track, cueVal, cur.hotCues || {});
          }
          break;

        case 'SET_DECK_HOT_CUE':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            const padIdx = Math.max(1, Math.min(16, Math.floor(Number(outboundAction.padIndex) || 1)));
            const cueTime = Math.max(0, Number(outboundAction.time) || 0);
            const updatedHotCues = { ...(cur.hotCues || {}), [padIdx]: cueTime };
            next[dk] = { ...cur, hotCues: updatedHotCues };
            persistTrackHotCues(cur.track, cur.mainCuePoint || 0, updatedHotCues);
          }
          break;

        case 'CLEAR_DECK_HOT_CUE':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            const padIdx = Math.max(1, Math.min(16, Math.floor(Number(outboundAction.padIndex) || 1)));
            const updatedHotCues = { ...(cur.hotCues || {}) };
            delete updatedHotCues[padIdx];
            next[dk] = { ...cur, hotCues: updatedHotCues };
            persistTrackHotCues(cur.track, cur.mainCuePoint || 0, updatedHotCues);
          }
          break;

        case 'SET_MASTER_VOLUME':
          next.masterVolume = Math.max(0, Math.min(100, Number(outboundAction.volume) || 0));
          break;

        case 'SET_DECK_VOLUME':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = { ...cur, volume: Math.max(0, Math.min(100, Number(outboundAction.volume) || 0)) };
          }
          break;

        case 'SET_CROSSFADER':
          next.crossfader = Math.max(-100, Math.min(100, Number(outboundAction.position) || 0));
          break;

        case 'LOAD_TRACK': {
          const rawLoadedTrack = resolveLiveLocalTrack(outboundAction.track);
          const autoDetectedGenre =
            rawLoadedTrack && (!rawLoadedTrack.genre || rawLoadedTrack.genre === 'AutoMix')
              ? detectGenreProfile(`${rawLoadedTrack.title || ''} ${rawLoadedTrack.artist || ''}`)?.displayLabel
              : undefined;
          const loadedTrack =
            rawLoadedTrack && autoDetectedGenre
              ? { ...rawLoadedTrack, genre: autoDetectedGenre }
              : rawLoadedTrack;
          if (loadedTrack) registerLocalTrackUrl(loadedTrack);
          const resolvedBpm =
            typeof (loadedTrack as any)?.bpm === 'number'
              ? (loadedTrack as any).bpm
              : estimateTrackBpm(loadedTrack);
          const savedCueState = loadSavedTrackHotCues(loadedTrack);
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = {
              ...cur,
              track: loadedTrack,
              isPlaying: false,
              currentTime: 0,
              duration: loadedTrack?.duration || 0,
              speed: 1.0,
              muted: false,
              bpm: resolvedBpm,
              nativeBpm: resolvedBpm,
              beatDetected: false,
              beatPhaseOffset: 0,
              pulseFrozen: false,
              frozenBeatIndex: 0,
              seekNonce: (cur.seekNonce || 0) + 1,
              mainCuePoint: savedCueState.mainCuePoint,
              hotCues: savedCueState.hotCues,
              vocalMode: 'normal',
            };
            const anotherDeckPlaying =
              (outboundAction.deck !== 'A' && next.deckA.isPlaying) ||
              (outboundAction.deck !== 'B' && next.deckB.isPlaying) ||
              (outboundAction.deck !== 'C' && Boolean(next.deckC?.isPlaying)) ||
              (outboundAction.deck !== 'D' && Boolean(next.deckD?.isPlaying));
            if (!anotherDeckPlaying) {
              next.activeDeck = outboundAction.deck;
            }
            if (loadedTrack) {
              next.history = upsertTrackIntoHistory(
                next.history || [],
                loadedTrack,
                outboundAction.deck,
                { fromLoad: true }
              );
            }
          }
          break;
        }

        case 'SEEK_DECK':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = {
              ...cur,
              currentTime: Math.max(0, Number(outboundAction.time) || 0),
              seekNonce: (cur.seekNonce || 0) + 1,
            };
          }
          break;

        case 'SYNC_TIME':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = {
              ...cur,
              currentTime: Number(outboundAction.currentTime) || 0,
              duration: outboundAction.duration ? Number(outboundAction.duration) : cur.duration,
            };
          }
          break;

        case 'SET_PITCH':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            next[dk] = { ...cur, pitch: Number(outboundAction.pitch) || 0 };
          }
          break;

        case 'SET_SPEED':
          if (validDeck(outboundAction.deck)) {
            const dk = getDeckKeyName(outboundAction.deck);
            const cur = next[dk] || createInitialDeckState();
            const nextSpeed = Math.max(0.72, Math.min(1.38, Number(outboundAction.speed) || 1.0));
            const nativeBpm = getNativeBpm(cur);
            next[dk] = {
              ...cur,
              speed: nextSpeed,
              bpm: Math.round(nativeBpm * nextSpeed * 10) / 10,
            };
          }
          break;

        case 'SET_DECK_BEAT_SETTINGS': {
          if (validDeck(outboundAction.deck)) {
            const targetKey = getDeckKeyName(outboundAction.deck);
            const cur = next[targetKey] || createInitialDeckState();
            const hasSeek = typeof outboundAction.seekTime === 'number' && !isNaN(outboundAction.seekTime);
            next[targetKey] = {
              ...cur,
              bpm:
                typeof outboundAction.bpm === 'number' && !isNaN(outboundAction.bpm)
                  ? Math.max(55, Math.min(200, Math.round(outboundAction.bpm * 10) / 10))
                  : cur.bpm,
              nativeBpm:
                typeof outboundAction.nativeBpm === 'number' && !isNaN(outboundAction.nativeBpm)
                  ? Math.max(55, Math.min(200, Math.round(outboundAction.nativeBpm * 10) / 10))
                  : cur.nativeBpm,
              beatDetected:
                typeof outboundAction.beatDetected === 'boolean'
                  ? outboundAction.beatDetected
                  : cur.beatDetected,
              speed:
                typeof outboundAction.speed === 'number' && !isNaN(outboundAction.speed)
                  ? Math.max(0.72, Math.min(1.38, Math.round(outboundAction.speed * 1000) / 1000))
                  : cur.speed,
              beatPhaseOffset:
                typeof outboundAction.beatPhaseOffset === 'number' && !isNaN(outboundAction.beatPhaseOffset)
                  ? Math.round(outboundAction.beatPhaseOffset * 1000) / 1000
                  : cur.beatPhaseOffset,
              pulseFrozen:
                typeof outboundAction.pulseFrozen === 'boolean' ? outboundAction.pulseFrozen : cur.pulseFrozen,
              frozenBeatIndex:
                typeof outboundAction.frozenBeatIndex === 'number' && !isNaN(outboundAction.frozenBeatIndex)
                  ? ((Math.floor(outboundAction.frozenBeatIndex) % 4) + 4) % 4
                  : cur.frozenBeatIndex,
              currentTime: hasSeek ? Math.max(0, outboundAction.seekTime) : cur.currentTime,
              seekNonce: hasSeek ? (cur.seekNonce || 0) + 1 : cur.seekNonce,
            };
          }
          break;
        }

        case 'SYNC_DECK_BEAT': {
          const srcKey = outboundAction.deck === 'A' ? 'deckA' : 'deckB';
          const tgtKey = outboundAction.targetDeck === 'A' ? 'deckA' : 'deckB';
          const computed = calculateSyncedDeckBeatSettings(next[srcKey], next[tgtKey]);
          const nextSeek =
            typeof outboundAction.seekTime === 'number' ? outboundAction.seekTime : computed.seekTime;
          next[srcKey] = {
            ...next[srcKey],
            bpm: typeof outboundAction.bpm === 'number' ? outboundAction.bpm : computed.bpm,
            speed: typeof outboundAction.speed === 'number' ? outboundAction.speed : computed.speed,
            beatPhaseOffset:
              typeof outboundAction.beatPhaseOffset === 'number'
                ? outboundAction.beatPhaseOffset
                : computed.beatPhaseOffset,
            currentTime: Math.max(0, nextSeek),
            seekNonce: (next[srcKey].seekNonce || 0) + 1,
            pulseFrozen: false,
          };
          break;
        }

        case 'TRIGGER_BEAT_MIX':
          next.beatMixTargetDeck = outboundAction.toDeck === 'A' ? 'A' : 'B';
          next.beatMixNonce = (next.beatMixNonce || 0) + 1;
          break;

        case 'ADD_QUEUE': {
          if (!action.track) break;
          const queuedTrack = resolveLiveLocalTrack(action.track) || action.track;
          registerLocalTrackUrl(queuedTrack);
          const currentQueue = Array.isArray(next.queue) ? [...next.queue] : [];
          currentQueue.push({
            ...queuedTrack,
            addedAt: Date.now(),
          });
          next.queue = currentQueue;
          break;
        }

        case 'REMOVE_QUEUE': {
          if (!action.trackId) break;
          const currentQueue = Array.isArray(next.queue) ? [...next.queue] : [];
          next.queue = currentQueue.filter((t) => t.id !== action.trackId);
          break;
        }

        case 'MOVE_QUEUE': {
          const currentQueue = Array.isArray(next.queue) ? [...next.queue] : [];
          const from = Number(action.fromIndex);
          const to = Number(action.toIndex);
          if (from >= 0 && from < currentQueue.length && to >= 0 && to < currentQueue.length) {
            const [moved] = currentQueue.splice(from, 1);
            currentQueue.splice(to, 0, moved);
            next.queue = currentQueue;
          }
          break;
        }

        case 'PLAY_NEXT_FROM_QUEUE': {
          const currentQueue = Array.isArray(next.queue) ? [...next.queue] : [];
          if (currentQueue.length > 0) {
            const rawNextTrack = currentQueue.shift()!;
            const nextTrack = resolveLiveLocalTrack(rawNextTrack) || rawNextTrack;
            registerLocalTrackUrl(nextTrack);
            next.queue = currentQueue;
            const targetDeck = action.targetDeck || (next.crossfader <= 0 ? 'B' : 'A');
            if (targetDeck === 'A') {
              next.deckA = {
                ...next.deckA,
                track: nextTrack,
                currentTime: 0,
                duration: nextTrack.duration || 0,
                isPlaying: false,
                muted: false,
                seekNonce: (next.deckA.seekNonce || 0) + 1,
              };
              next.activeDeck = 'A';
            } else {
              next.deckB = {
                ...next.deckB,
                track: nextTrack,
                currentTime: 0,
                duration: nextTrack.duration || 0,
                isPlaying: false,
                muted: false,
                seekNonce: (next.deckB.seekNonce || 0) + 1,
              };
              next.activeDeck = 'B';
            }
            next.history = upsertTrackIntoHistory(next.history || [], nextTrack, targetDeck, {
              fromLoad: true,
            });
          }
          break;
        }

        case 'ADD_TO_HISTORY': {
          const track = action.track;
          if (!track) break;
          next.history = upsertTrackIntoHistory(next.history || [], track, action.deck);
          try {
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next.history));
          } catch (e) {}
          break;
        }

        case 'RECORD_SEARCH_TRACK': {
          const track = action.track;
          if (!track) break;
          const currentHistory = Array.isArray(next.history) ? [...next.history] : [];
          const existingIdx = currentHistory.findIndex(
            (t) =>
              (t.id && track.id && t.id === track.id) ||
              (t.title.trim().toLowerCase() === track.title.trim().toLowerCase() &&
               t.artist.trim().toLowerCase() === track.artist.trim().toLowerCase())
          );

          if (existingIdx >= 0) {
            currentHistory[existingIdx] = {
              ...currentHistory[existingIdx],
              searchCount: (currentHistory[existingIdx].searchCount || 0) + 1,
            };
            next.history = currentHistory;
            try {
              localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next.history));
            } catch (e) {}
          }
          break;
        }

        case 'REMOVE_FROM_HISTORY': {
          if (!action.trackId) break;
          const currentHistory = Array.isArray(next.history) ? [...next.history] : [];
          next.history = currentHistory.filter((t) => {
            if (action.playedAt && t.playedAt) {
              return !(t.id === action.trackId && t.playedAt === action.playedAt);
            }
            return t.id !== action.trackId;
          });
          try {
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next.history));
          } catch (e) {}
          break;
        }

        case 'CLEAR_HISTORY': {
          next.history = [];
          try {
            localStorage.removeItem(HISTORY_STORAGE_KEY);
          } catch (e) {}
          break;
        }

        case 'SEND_AUDIENCE_MESSAGE':
          next.audienceMessage = String(action.message || '');
          break;

        case 'RESTORE_FULL_STATE':
          if (action.state) {
            return {
              ...next,
              ...action.state,
              automixActive: false,
              autoplayActive: false,
              deckA: action.state.deckA ? { ...next.deckA, ...action.state.deckA, isPlaying: false } : next.deckA,
              deckB: action.state.deckB ? { ...next.deckB, ...action.state.deckB, isPlaying: false } : next.deckB,
            };
          }
          break;

        case 'PATCH_TRACK_MEDIA_URL': {
          const patchTrack = (trk: Track | null | undefined): Track | null => {
            if (!trk || trk.source !== 'local') return trk || null;
            if (trk.id === outboundAction.trackId || (outboundAction.oldUrl && trk.url === outboundAction.oldUrl)) {
              const updated: Track = { ...trk, url: outboundAction.newUrl, mediaType: 'video' };
              registerLocalTrackUrl(updated);
              return updated;
            }
            return trk;
          };
          (['deckA', 'deckB', 'deckC', 'deckD'] as const).forEach((dk) => {
            const ds = next[dk];
            if (ds?.track) {
              const patched = patchTrack(ds.track);
              if (patched !== ds.track) {
                next[dk] = { ...ds, track: patched };
              }
            }
          });
          if (Array.isArray(next.queue)) {
            next.queue = next.queue.map((t) => patchTrack(t) || t);
          }
          if (Array.isArray(next.history)) {
            next.history = next.history.map((t) => patchTrack(t) || t);
          }
          break;
        }

        default:
          break;
      }
      next.lastUpdated = Date.now();
      return next;
    });

    // Synchronous 0ms TV projection push for immediate video load / Play / Seek / Crossfade responsiveness
    if (currentViewRef.current === 'console' && typeof window !== 'undefined') {
      const projectionActions = new Set([
        'LOAD_TRACK',
        'PLAY_DECK',
        'PAUSE_DECK',
        'STOP_DECK',
        'SEEK_DECK',
        'SET_ACTIVE_DECK',
        'SET_SECOND_SCREEN',
        'TOGGLE_SECOND_SCREEN',
        'SET_CROSSFADER',
        'PLAY_NEXT_FROM_QUEUE',
        'PATCH_TRACK_MEDIA_URL',
      ]);
      if (projectionActions.has(outboundAction.type)) {
        const base = projectionShadowRef.current || stateRef.current;
        const immediateNext: KaraokeState = {
          ...base,
          deckA: { ...base.deckA, currentTime: getLiveDeckTime('A') },
          deckB: { ...base.deckB, currentTime: getLiveDeckTime('B') },
          deckC: base.deckC ? { ...base.deckC, currentTime: getLiveDeckTime('C') } : undefined,
          deckD: base.deckD ? { ...base.deckD, currentTime: getLiveDeckTime('D') } : undefined,
          lastUpdated: Date.now(),
        };
        let forceResync = false;

        if (outboundAction.type === 'LOAD_TRACK' && validDeck(outboundAction.deck)) {
          const loadedTrack = resolveLiveLocalTrack(outboundAction.track);
          if (loadedTrack) registerLocalTrackUrl(loadedTrack);
          const dk = getDeckKeyName(outboundAction.deck);
          const cur = immediateNext[dk] || createInitialDeckState();
          immediateNext[dk] = {
            ...cur,
            track: loadedTrack,
            isPlaying: false,
            currentTime: 0,
            duration: loadedTrack?.duration || 0,
            speed: 1.0,
            muted: false,
            seekNonce: (cur.seekNonce || 0) + 1,
          };
          const anotherDeckPlaying =
            (outboundAction.deck !== 'A' && immediateNext.deckA.isPlaying) ||
            (outboundAction.deck !== 'B' && immediateNext.deckB.isPlaying) ||
            (outboundAction.deck !== 'C' && Boolean(immediateNext.deckC?.isPlaying)) ||
            (outboundAction.deck !== 'D' && Boolean(immediateNext.deckD?.isPlaying));
          if (!anotherDeckPlaying) {
            immediateNext.activeDeck = outboundAction.deck;
          }
          forceResync = true;
        } else if (outboundAction.type === 'PLAY_DECK' && validDeck(outboundAction.deck)) {
          const dk = getDeckKeyName(outboundAction.deck);
          const cur = immediateNext[dk] || createInitialDeckState();
          if (cur.track) {
            immediateNext.activeDeck = outboundAction.deck;
            immediateNext[dk] = { ...cur, isPlaying: true };
          }
          forceResync = true;
        } else if (outboundAction.type === 'PAUSE_DECK' && validDeck(outboundAction.deck)) {
          const dk = getDeckKeyName(outboundAction.deck);
          const cur = immediateNext[dk] || createInitialDeckState();
          immediateNext[dk] = { ...cur, isPlaying: false };
          forceResync = true;
        } else if (outboundAction.type === 'STOP_DECK' && validDeck(outboundAction.deck)) {
          const dk = getDeckKeyName(outboundAction.deck);
          const cur = immediateNext[dk] || createInitialDeckState();
          immediateNext[dk] = {
            ...cur,
            isPlaying: false,
            currentTime: 0,
            seekNonce: (cur.seekNonce || 0) + 1,
          };
          forceResync = true;
        } else if (outboundAction.type === 'SEEK_DECK' && validDeck(outboundAction.deck)) {
          const dk = getDeckKeyName(outboundAction.deck);
          const cur = immediateNext[dk] || createInitialDeckState();
          immediateNext[dk] = {
            ...cur,
            currentTime: Math.max(0, Number(outboundAction.time) || 0),
            seekNonce: (cur.seekNonce || 0) + 1,
          };
          forceResync = true;
        } else if (outboundAction.type === 'SET_ACTIVE_DECK' && validDeck(outboundAction.deck)) {
          immediateNext.activeDeck = outboundAction.deck;
          immediateNext.secondScreenActive = true;
          forceResync = true;
        } else if (outboundAction.type === 'SET_SECOND_SCREEN') {
          immediateNext.secondScreenActive = Boolean(outboundAction.enabled);
          if (validDeck(outboundAction.deck)) {
            immediateNext.activeDeck = outboundAction.deck;
          }
          forceResync = true;
        } else if (outboundAction.type === 'TOGGLE_SECOND_SCREEN') {
          immediateNext.secondScreenActive = !Boolean(immediateNext.secondScreenActive);
          forceResync = true;
        } else if (outboundAction.type === 'SET_CROSSFADER') {
          immediateNext.crossfader = Math.max(-100, Math.min(100, Number(outboundAction.position) || 0));
        } else if (outboundAction.type === 'PATCH_TRACK_MEDIA_URL') {
          const patchImmediateTrack = (trk: Track | null | undefined): Track | null => {
            if (!trk || trk.source !== 'local') return trk || null;
            if (trk.id === outboundAction.trackId || (outboundAction.oldUrl && trk.url === outboundAction.oldUrl)) {
              return { ...trk, url: outboundAction.newUrl, mediaType: trk.mediaType === 'cdg' ? 'cdg' : 'video' };
            }
            return trk;
          };
          (['deckA', 'deckB', 'deckC', 'deckD'] as const).forEach((dk) => {
            const ds = immediateNext[dk];
            if (ds?.track) {
              const patched = patchImmediateTrack(ds.track);
              if (patched !== ds.track) {
                immediateNext[dk] = { ...ds, track: patched };
              }
            }
          });
          forceResync = true;
        }

        projectionShadowRef.current = immediateNext;
        if (
          outboundAction.type !== 'SET_CROSSFADER' &&
          outboundAction.type !== 'PATCH_TRACK_MEDIA_URL'
        ) {
          void ensureSnapshotBlobUrlsAlive(immediateNext);
        }
        syncManager.broadcastSnapshot(immediateNext);
        const projWin = tvProjectionWindowRef.current;
        if (projWin && !projWin.closed) {
          pushStageProjection(projWin, immediateNext, { forceResync, immediate: forceResync });
          if (
            outboundAction.type === 'LOAD_TRACK' ||
            outboundAction.type === 'PLAY_DECK' ||
            outboundAction.type === 'PATCH_TRACK_MEDIA_URL' ||
            outboundAction.type === 'SET_ACTIVE_DECK'
          ) {
            void proactivelyPushActiveBlobsToStage(projWin, immediateNext);
          }
        }
      }
    }

    syncManager.sendAction(outboundAction);
  }, [getLiveDeckTime, getTrackKey, pushStageProjection, recordSessionPlayedTrack, resolveLiveLocalTrack]);

  const handleLocalMediaUrlResolved = useCallback(
    (trackId: string, oldUrl: string, newUrl: string) => {
      const resolvedBlob = getLocalMediaBlob(newUrl, trackId);
      if (resolvedBlob) {
        registerLocalMediaBlob(newUrl, resolvedBlob, trackId);
      }
      setCustomTracks((prev) =>
        prev.map((t) => {
          if (t.id === trackId || (oldUrl && t.url === oldUrl)) {
            const updated: Track = { ...t, url: newUrl, mediaType: 'video' };
            registerLocalTrackUrl(updated);
            return updated;
          }
          return t;
        })
      );
      dispatch({ type: 'PATCH_TRACK_MEDIA_URL', trackId, oldUrl, newUrl });
    },
    [dispatch, registerLocalTrackUrl]
  );

  const buildLiveProjectionSnapshot = useCallback(
    (overrideDeck?: DeckId, overrideSecondScreen?: boolean): KaraokeState => {
      const s = stateRef.current;
      return {
        ...s,
        activeDeck: overrideDeck || s.activeDeck,
        secondScreenActive:
          typeof overrideSecondScreen === 'boolean' ? overrideSecondScreen : s.secondScreenActive,
        deckA: { ...s.deckA, currentTime: getLiveDeckTime('A') },
        deckB: { ...s.deckB, currentTime: getLiveDeckTime('B') },
        deckC: s.deckC ? { ...s.deckC, currentTime: getLiveDeckTime('C') } : undefined,
        deckD: s.deckD ? { ...s.deckD, currentTime: getLiveDeckTime('D') } : undefined,
        lastUpdated: Date.now(),
      };
    },
    [getLiveDeckTime]
  );

  const handleDeckVideoVisualReady = useCallback(
    (deckId: DeckId, currentTime: number, duration: number, isPlaying: boolean) => {
      if (currentViewRef.current !== 'console' || typeof window === 'undefined') return;
      if (typeof currentTime === 'number' && !isNaN(currentTime)) {
        liveDeckClockRef.current[deckId] = { time: Math.max(0, currentTime), ts: Date.now() };
      }
      const s = stateRef.current;
      const anotherDeckPlaying =
        (deckId !== 'A' && s.deckA.isPlaying) ||
        (deckId !== 'B' && s.deckB.isPlaying) ||
        (deckId !== 'C' && Boolean(s.deckC?.isPlaying)) ||
        (deckId !== 'D' && Boolean(s.deckD?.isPlaying));

      const targetActiveDeck = isPlaying || !anotherDeckPlaying ? deckId : s.activeDeck;
      const liveSnapshot = buildLiveProjectionSnapshot(targetActiveDeck);
      const dk = getDeckKeyName(deckId);
      const targetDeckState = liveSnapshot[dk];
      if (targetDeckState) {
        liveSnapshot[dk] = {
          ...targetDeckState,
          currentTime: typeof currentTime === 'number' && !isNaN(currentTime) ? Math.max(0, currentTime) : targetDeckState.currentTime,
          duration: duration > 0 ? duration : targetDeckState.duration,
          isPlaying: isPlaying || targetDeckState.isPlaying,
        };
      }

      projectionShadowRef.current = liveSnapshot;
      syncManager.broadcastSnapshot(liveSnapshot);
      const projWin = tvProjectionWindowRef.current;
      if (projWin && !projWin.closed) {
        pushStageProjection(projWin, liveSnapshot, { forceResync: true, immediate: true });
        void proactivelyPushActiveBlobsToStage(projWin, liveSnapshot);
      }
    },
    [buildLiveProjectionSnapshot, pushStageProjection]
  );

  const sendTrackBlobToTarget = useCallback(
    async (
      targetWin: Window | null | undefined,
      url: string | undefined | null,
      trackId: string | undefined | null,
      isCdg = false,
      forceBuffer = false,
      fallbackBc?: BroadcastChannel | null
    ) => {
      if (!url || typeof window === 'undefined') return;
      const transferKey = `${targetWin ? 'win' : 'bc'}:${trackId || url}:${isCdg ? 1 : 0}:${forceBuffer ? 1 : 0}`;
      const existingTransfer = inFlightStageTransfersRef.current.get(transferKey);
      if (existingTransfer) {
        await existingTransfer;
        return;
      }

      const task = (async () => {
        const lookupId = isCdg && trackId ? `${trackId}:cdg` : trackId;
        let resolvedUrl = url;
        if (url.startsWith('blob:')) {
          const liveUrl = await ensureLiveBlobUrl(url, lookupId);
          if (liveUrl && liveUrl !== url) {
            resolvedUrl = liveUrl;
            if (!isCdg && trackId) {
              handleLocalMediaUrlResolved(trackId, url, liveUrl);
            }
          }
        }
        const blob = getLocalMediaBlob(resolvedUrl, lookupId);
        if (!blob) {
          const unavailPayload = {
            type: 'STAGE_MEDIA_BLOB_UNAVAILABLE',
            trackId: trackId || '',
            sourceUrl: url,
            isCdg,
          };
          if (targetWin && !targetWin.closed) {
            try {
              targetWin.postMessage(unavailPayload, window.location.origin);
            } catch {}
          }
          if (fallbackBc) {
            try {
              fallbackBc.postMessage(unavailPayload);
            } catch {}
          }
          return;
        }

        const CHUNK_THRESHOLD_BYTES = 48 * 1024 * 1024;
        const CHUNK_SIZE_BYTES = 16 * 1024 * 1024;
        const mimeType = blob.type || (isCdg ? 'application/octet-stream' : 'video/mp4');

        const sendChunkedTransfer = async () => {
          const totalChunks = Math.max(1, Math.ceil(blob.size / CHUNK_SIZE_BYTES));
          const transferId = `${trackId || 'local'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          const startMsg = {
            type: 'STAGE_MEDIA_BLOB_START',
            transferId,
            trackId: trackId || '',
            sourceUrl: url,
            resolvedUrl,
            isCdg,
            mimeType,
            totalSize: blob.size,
            totalChunks,
          };
          const endMsg = {
            type: 'STAGE_MEDIA_BLOB_END',
            transferId,
            trackId: trackId || '',
            sourceUrl: url,
            resolvedUrl,
            isCdg,
            mimeType,
          };

          const canUseWin = Boolean(targetWin && !targetWin.closed);
          if (canUseWin) {
            try {
              targetWin!.postMessage(startMsg, window.location.origin);
            } catch {}
          } else if (fallbackBc) {
            try {
              fallbackBc.postMessage(startMsg);
            } catch {}
          }

          for (let idx = 0; idx < totalChunks; idx += 1) {
            const start = idx * CHUNK_SIZE_BYTES;
            const end = Math.min(blob.size, start + CHUNK_SIZE_BYTES);
            const chunkBuffer = await blob.slice(start, end).arrayBuffer();
            if (canUseWin && targetWin && !targetWin.closed) {
              try {
                targetWin.postMessage(
                  {
                    type: 'STAGE_MEDIA_BLOB_CHUNK',
                    transferId,
                    chunkIndex: idx,
                    buffer: chunkBuffer,
                  },
                  window.location.origin,
                  [chunkBuffer]
                );
                continue;
              } catch {}
            }
            if (fallbackBc) {
              try {
                fallbackBc.postMessage({
                  type: 'STAGE_MEDIA_BLOB_CHUNK',
                  transferId,
                  chunkIndex: idx,
                  buffer: chunkBuffer,
                });
              } catch {}
            }
          }

          if (canUseWin && targetWin && !targetWin.closed) {
            try {
              targetWin.postMessage(endMsg, window.location.origin);
            } catch {}
          } else if (fallbackBc) {
            try {
              fallbackBc.postMessage(endMsg);
            } catch {}
          }
        };

        if (forceBuffer) {
          if (blob.size > CHUNK_THRESHOLD_BYTES) {
            await sendChunkedTransfer();
            return;
          }
          try {
            const buffer = await blob.arrayBuffer();
            if (targetWin && !targetWin.closed) {
              try {
                const payloadBuffer = fallbackBc ? buffer.slice(0) : buffer;
                targetWin.postMessage(
                  {
                    type: 'STAGE_MEDIA_BLOB',
                    trackId: trackId || '',
                    sourceUrl: url,
                    resolvedUrl,
                    isCdg,
                    buffer: payloadBuffer,
                    mimeType,
                  },
                  window.location.origin,
                  [payloadBuffer]
                );
                if (!fallbackBc) return;
              } catch {
                await sendChunkedTransfer();
                return;
              }
            }
            if (fallbackBc) {
              try {
                fallbackBc.postMessage({
                  type: 'STAGE_MEDIA_BLOB',
                  trackId: trackId || '',
                  sourceUrl: url,
                  resolvedUrl,
                  isCdg,
                  buffer,
                  mimeType,
                });
                return;
              } catch {}
            }
          } catch {}
        }

        const blobPayload = {
          type: 'STAGE_MEDIA_BLOB',
          trackId: trackId || '',
          sourceUrl: url,
          resolvedUrl,
          isCdg,
          blob,
          mimeType,
        };
        if (targetWin && !targetWin.closed) {
          try {
            targetWin.postMessage(blobPayload, window.location.origin);
          } catch {}
        }
        if (fallbackBc) {
          try {
            fallbackBc.postMessage(blobPayload);
          } catch {}
        }
      })();

      inFlightStageTransfersRef.current.set(transferKey, task);
      try {
        await task;
      } finally {
        inFlightStageTransfersRef.current.delete(transferKey);
      }
    },
    [handleLocalMediaUrlResolved]
  );

  const ensureSnapshotBlobUrlsAlive = useCallback(
    async (snapshot: KaraokeState): Promise<void> => {
      const decks: Array<DeckState | undefined> = [
        snapshot.deckA,
        snapshot.deckB,
        snapshot.deckC,
        snapshot.deckD,
      ];
      for (const ds of decks) {
        const trk = ds?.track;
        if (!trk || trk.source !== 'local' || !trk.url?.startsWith('blob:')) continue;
        const freshUrl = await ensureLiveBlobUrl(trk.url, trk.id);
        if (freshUrl && freshUrl !== trk.url) {
          handleLocalMediaUrlResolved(trk.id, trk.url, freshUrl);
        }
      }
    },
    [handleLocalMediaUrlResolved]
  );

  const lastPushedStageBlobKeyRef = useRef<string>('');
  const proactivelyPushActiveBlobsToStage = useCallback(
    async (
      targetWin: Window | null | undefined,
      snapshot: KaraokeState,
      fallbackBc?: BroadcastChannel | null
    ): Promise<void> => {
      const decks: Array<DeckState | undefined> = [
        snapshot.deckA,
        snapshot.deckB,
        snapshot.deckC,
        snapshot.deckD,
      ];
      const pushKeys: string[] = [];
      for (const ds of decks) {
        const trk = ds?.track;
        if (!trk || trk.source !== 'local' || !trk.url) continue;
        pushKeys.push(`${trk.id}:${trk.url}`);
      }
      const sig = pushKeys.join('|');
      if (!sig || sig === lastPushedStageBlobKeyRef.current) return;
      lastPushedStageBlobKeyRef.current = sig;

      for (const ds of decks) {
        const trk = ds?.track;
        if (!trk || trk.source !== 'local' || !trk.url) continue;
        await sendTrackBlobToTarget(targetWin, trk.url, trk.id, false, false, fallbackBc);
        if (trk.cdgUrl) {
          await sendTrackBlobToTarget(targetWin, trk.cdgUrl, trk.id, true, false, fallbackBc);
        }
      }
    },
    [sendTrackBlobToTarget]
  );

  // Authoritative Console <-> External Projection Window (TV) live sync & on-demand Blob rescue bridge
  useEffect(() => {
    if (currentView !== 'console' || typeof window === 'undefined') return;

    const handleStageMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      const sourceWin =
        event.source && typeof (event.source as Window).postMessage === 'function'
          ? (event.source as Window)
          : tvProjectionWindowRef.current;

      if (msg.type === 'STAGE_READY') {
        lastPushedStageBlobKeyRef.current = '';
        if (sourceWin && !sourceWin.closed) {
          tvProjectionWindowRef.current = sourceWin;
        }
        const liveSnapshot = buildLiveProjectionSnapshot(undefined, true);
        void ensureSnapshotBlobUrlsAlive(liveSnapshot);
        syncManager.broadcastSnapshot(liveSnapshot);
        if (sourceWin && !sourceWin.closed) {
          pushStageProjection(sourceWin, liveSnapshot, { forceResync: true, immediate: true });
          void proactivelyPushActiveBlobsToStage(sourceWin, liveSnapshot);
        }
      } else if (msg.type === 'STAGE_REQUEST_MEDIA_BLOB') {
        void sendTrackBlobToTarget(
          sourceWin,
          typeof msg.url === 'string' ? msg.url : null,
          typeof msg.trackId === 'string' ? msg.trackId : null,
          Boolean(msg.isCdg),
          Boolean(msg.forceBuffer)
        );
      }
    };

    window.addEventListener('message', handleStageMessage);

    let bc: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel('karaoke_sync_channel');
        bc.onmessage = (event) => {
          const msg = event.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'STAGE_READY') {
            lastPushedStageBlobKeyRef.current = '';
            const liveSnapshot = buildLiveProjectionSnapshot(undefined, true);
            void ensureSnapshotBlobUrlsAlive(liveSnapshot);
            syncManager.broadcastSnapshot(liveSnapshot);
            if (bc) {
              try {
                bc.postMessage({
                  type: 'STAGE_PROJECTION_SYNC',
                  state: createStageSnapshot(liveSnapshot, ++stageSeqRef.current),
                  forceResync: true,
                });
              } catch {}
            }
            void proactivelyPushActiveBlobsToStage(tvProjectionWindowRef.current, liveSnapshot, bc);
          } else if (msg.type === 'REQUEST_STATE') {
            const liveSnapshot = buildLiveProjectionSnapshot();
            syncManager.broadcastSnapshot(liveSnapshot);
          } else if (msg.type === 'STAGE_REQUEST_MEDIA_BLOB' && bc) {
            const url = typeof msg.url === 'string' ? msg.url : null;
            const trackId = typeof msg.trackId === 'string' ? msg.trackId : null;
            const isCdg = Boolean(msg.isCdg);
            const forceBuffer = Boolean(msg.forceBuffer);
            void sendTrackBlobToTarget(
              tvProjectionWindowRef.current,
              url,
              trackId,
              isCdg,
              forceBuffer,
              bc
            );
          }
        };
      } catch {}
    }

    const syncTimer = window.setInterval(() => {
      const projWin = tvProjectionWindowRef.current;
      const s = stateRef.current;
      const anyPlaying = Boolean(
        s.deckA.isPlaying || s.deckB.isPlaying || s.deckC?.isPlaying || s.deckD?.isPlaying
      );
      if (!projWin || projWin.closed || !anyPlaying) return;
      const liveSnapshot = buildLiveProjectionSnapshot();
      pushStageProjection(projWin, liveSnapshot);
    }, 1000);

    return () => {
      window.removeEventListener('message', handleStageMessage);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      window.clearInterval(syncTimer);
      if (stageWindowTimerRef.current !== null) {
        window.clearTimeout(stageWindowTimerRef.current);
        stageWindowTimerRef.current = null;
      }
    };
  }, [
    currentView,
    buildLiveProjectionSnapshot,
    ensureSnapshotBlobUrlsAlive,
    proactivelyPushActiveBlobsToStage,
    pushStageProjection,
    sendTrackBlobToTarget,
  ]);

  // Automatically detect true BPM & kick-drum Beat-1 phase ONLY for small local audio files
  // (NEVER read entire .mp4/.webm video files into memory when loading onto a deck!)
  const analyzedDeckUrlRef = useRef<Record<DeckId, string>>({ A: '', B: '', C: '', D: '' });
  useEffect(() => {
    if (currentView !== 'console') return;
    let cancelled = false;
    const deferredTimers: number[] = [];

    const inspectDeckBeat = (deck: DeckId, track: Track | null | undefined) => {
      if (!track || track.source !== 'local' || !track.url) {
        analyzedDeckUrlRef.current[deck] = '';
        return;
      }
      if (!isLocalAudioTrack(track)) {
        analyzedDeckUrlRef.current[deck] = track.url;
        return;
      }
      const blob = getLocalMediaBlob(track.url, track.id);
      if (blob && blob.size > 18 * 1024 * 1024) {
        analyzedDeckUrlRef.current[deck] = track.url;
        return;
      }
      if (analyzedDeckUrlRef.current[deck] === track.url) return;
      analyzedDeckUrlRef.current[deck] = track.url;
      const targetUrl = track.url;

      const timerId = window.setTimeout(() => {
        if (cancelled) return;
        void analyzeLocalAudioBeat(targetUrl).then((res) => {
          if (cancelled || !res) return;
          const latestState = stateRef.current[getDeckKeyName(deck)];
          if (latestState?.track?.url !== targetUrl) return;
          const curSpeed = latestState.speed || 1.0;
          dispatch({
            type: 'SET_DECK_BEAT_SETTINGS',
            deck,
            nativeBpm: res.bpm,
            bpm: Math.round(res.bpm * curSpeed * 10) / 10,
            beatPhaseOffset: res.phaseOffset,
            beatDetected: true,
          });
        });
      }, 450);
      deferredTimers.push(timerId);
    };

    inspectDeckBeat('A', state.deckA.track);
    inspectDeckBeat('B', state.deckB.track);
    inspectDeckBeat('C', state.deckC?.track);
    inspectDeckBeat('D', state.deckD?.track);

    return () => {
      cancelled = true;
      deferredTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [
    currentView,
    dispatch,
    state.deckA.track?.url,
    state.deckB.track?.url,
    state.deckC?.track?.url,
    state.deckD?.track?.url,
  ]);

  const buildOrderedAutomixList = useCallback((): Track[] => {
    const s = stateRef.current;
    const searchHistoryTracks = loadSearchHistory()
      .map((item) => item.track)
      .filter((t): t is Track => Boolean(t));

    const candidates = [
      ...(s.queue || []),
      ...(s.history || []),
      ...searchHistoryTracks,
      ...(customTracksRef.current || []),
    ];
    const seen = new Set<string>();
    const playable: Track[] = [];

    for (const track of candidates) {
      if (!track) continue;
      const isPlayable =
        (track.source === 'youtube' && Boolean(track.videoId)) ||
        (track.source === 'local' && Boolean(track.url));
      if (!isPlayable) continue;
      const key = getTrackKey(track);
      if (!key || seen.has(key) || removedResultKeysRef.current.has(key)) continue;
      seen.add(key);
      playable.push(track);
    }

    return playable;
  }, [getTrackKey]);

  const fetchRelatedAutomixTracks = useCallback(
    async (
      seedTrack?: Track | null,
      extraExcludeKeys?: Set<string>,
      options?: { resetSingerQueue?: boolean; preferDiverseArtists?: boolean }
    ): Promise<Track[]> => {
      if (automixFetchPromiseRef.current) {
        return automixFetchPromiseRef.current;
      }

      const promise = (async () => {
        try {
          const s = stateRef.current;
          const seedSinger = extractClientSingerName(seedTrack);
          const seedSingerNorm = seedSinger
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();

          const targetProfile = resolveTrackGenreProfile(
            seedTrack,
            options?.resetSingerQueue ? undefined : automixActiveGenreRef.current
          );
          const resolvedSeedGenre = targetProfile?.displayLabel || seedTrack?.genre || '';

          if (options?.resetSingerQueue) {
            automixActiveSingerRef.current = seedSingerNorm || '';
            automixActiveGenreRef.current = resolvedSeedGenre;
            automixSingerAttemptRef.current = 0;
            automixRelatedPoolRef.current = [];
          } else {
            if (seedSingerNorm && !automixActiveSingerRef.current) {
              automixActiveSingerRef.current = seedSingerNorm;
            }
            if (resolvedSeedGenre && !automixActiveGenreRef.current) {
              automixActiveGenreRef.current = resolvedSeedGenre;
            }
          }

          const excludeIds = new Set<string>();
          const addExcludeFromKey = (k: string) => {
            if (k.startsWith('yt:')) {
              const id = k.slice(3).trim();
              if (id) excludeIds.add(id);
            }
          };

          automixBlockedKeysRef.current.forEach(addExcludeFromKey);
          removedResultKeysRef.current.forEach(addExcludeFromKey);
          automixPlayedKeysRef.current.forEach(addExcludeFromKey);
          automixReservedKeysRef.current.forEach(addExcludeFromKey);
          extraExcludeKeys?.forEach(addExcludeFromKey);
          if (s.deckA.track?.videoId) excludeIds.add(s.deckA.track.videoId);
          if (s.deckB.track?.videoId) excludeIds.add(s.deckB.track.videoId);
          if (seedTrack?.videoId) excludeIds.add(seedTrack.videoId);

          const excludeTitles = new Set<string>([
            ...automixPlayedTitlesRef.current,
            ...automixReservedTitlesRef.current,
          ]);
          const addTitleExclusions = (t?: Track | null) => {
            if (!t?.title) return;
            const n1 = normalizeAutomixTitle(t.title);
            const n2 = normalizeAutomixTitle(t.title, seedSinger);
            if (n1.length >= 2) excludeTitles.add(n1);
            if (n2.length >= 2) excludeTitles.add(n2);
          };
          addTitleExclusions(s.deckA.track);
          addTitleExclusions(s.deckB.track);
          addTitleExclusions(seedTrack);

          const attemptNum = automixSingerAttemptRef.current++;
          const activeYoutubeMode = youtubeModeRef.current;
          const params = new URLSearchParams();
          if (seedTrack?.videoId) params.set('videoId', seedTrack.videoId);
          if (seedTrack?.title) params.set('title', seedTrack.title);
          if (seedSinger || seedTrack?.artist) params.set('artist', seedSinger || seedTrack?.artist || '');
          const genreToSend = resolvedSeedGenre || automixActiveGenreRef.current;
          if (genreToSend) params.set('genre', genreToSend);
          params.set('mode', activeYoutubeMode);
          params.set('attempt', String(attemptNum));
          if (options?.preferDiverseArtists) {
            params.set('strategy', 'variety');
          }
          if (excludeIds.size > 0) {
            params.set('exclude', Array.from(excludeIds).slice(-200).join(','));
          }
          if (excludeTitles.size > 0) {
            params.set('excludeTitles', Array.from(excludeTitles).slice(-120).join('||'));
          }

          const res = await fetch(`/api/youtube-related?${params.toString()}`);
          if (!res.ok) return [];
          const data = await res.json();
          const items = Array.isArray(data?.results) ? data.results : [];
          const resolvedSinger = (data?.singerName as string) || seedSinger;
          const resolvedApiGenre = (data?.detectedGenre as string) || genreToSend || '';
          const effectiveProfile =
            targetProfile || (resolvedApiGenre ? detectGenreProfile('', resolvedApiGenre) : null);
          if (resolvedApiGenre && (options?.resetSingerQueue || !automixActiveGenreRef.current)) {
            automixActiveGenreRef.current = resolvedApiGenre;
          }

          const looksKaraokeSeed = activeYoutubeMode === 'karaoke';

          const latestS = stateRef.current;
          const liveDeckKeys = new Set<string>();
          const liveDeckTitles = new Set<string>();
          for (const dt of [latestS.deckA.track, latestS.deckB.track]) {
            if (!dt) continue;
            const dk = getTrackKey(dt);
            if (dk) liveDeckKeys.add(dk);
            const dn1 = normalizeAutomixTitle(dt.title);
            const dn2 = normalizeAutomixTitle(dt.title, resolvedSinger);
            if (dn1.length >= 3) liveDeckTitles.add(dn1);
            if (dn2.length >= 3) liveDeckTitles.add(dn2);
          }

          const existingPoolKeys = new Set(automixRelatedPoolRef.current.map((t) => getTrackKey(t)));
          const existingPoolTitles = new Set<string>();
          for (const pt of automixRelatedPoolRef.current) {
            const p1 = normalizeAutomixTitle(pt.title);
            const p2 = normalizeAutomixTitle(pt.title, resolvedSinger);
            if (p1.length >= 3) existingPoolTitles.add(p1);
            if (p2.length >= 3) existingPoolTitles.add(p2);
          }

          const added: Track[] = [];
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (!item?.videoId) continue;
            const itemTitle = String(item.title || 'Pista AutoMix');
            const itemChannel = String(item.channel || resolvedSinger || seedTrack?.artist || 'AutoMix');
            const itemDurSecs =
              typeof item.durationSeconds === 'number' && item.durationSeconds > 0
                ? item.durationSeconds
                : 210;

            if (isMixedCompilationOrMegamix(itemTitle, itemDurSecs)) continue;
            if (!looksKaraokeSeed && /\b(karaoke|pista\s+karaoke|instrumental\s+karaoke)\b/i.test(itemTitle)) {
              continue;
            }
            const genreCheck = evaluateCandidateForGenre(itemTitle, itemChannel, effectiveProfile, {
              isKaraokeMode: looksKaraokeSeed,
              singerName: resolvedSinger,
              durationSeconds: itemDurSecs,
            });
            if (!genreCheck.keep) continue;

            const candidateKey = `yt:${item.videoId}`;
            const candNorm1 = normalizeAutomixTitle(itemTitle);
            const candNorm2 = normalizeAutomixTitle(itemTitle, resolvedSinger);

            const isTitleAlreadySeen =
              (candNorm1.length >= 3 &&
                (automixPlayedTitlesRef.current.has(candNorm1) ||
                  automixReservedTitlesRef.current.has(candNorm1) ||
                  liveDeckTitles.has(candNorm1) ||
                  existingPoolTitles.has(candNorm1))) ||
              (candNorm2.length >= 3 &&
                (automixPlayedTitlesRef.current.has(candNorm2) ||
                  automixReservedTitlesRef.current.has(candNorm2) ||
                  liveDeckTitles.has(candNorm2) ||
                  existingPoolTitles.has(candNorm2)));

            if (
              automixBlockedKeysRef.current.has(candidateKey) ||
              removedResultKeysRef.current.has(candidateKey) ||
              automixPlayedKeysRef.current.has(candidateKey) ||
              automixReservedKeysRef.current.has(candidateKey) ||
              liveDeckKeys.has(candidateKey) ||
              existingPoolKeys.has(candidateKey) ||
              isTitleAlreadySeen
            ) {
              continue;
            }
            existingPoolKeys.add(candidateKey);
            if (candNorm1.length >= 3) existingPoolTitles.add(candNorm1);
            if (candNorm2.length >= 3) existingPoolTitles.add(candNorm2);

            const extractedCandSinger = extractClientSingerName({
              id: `cand-${item.videoId}`,
              title: itemTitle,
              artist: itemChannel,
              source: 'youtube',
            } as Track);
            const resolvedItemArtist = options?.preferDiverseArtists
              ? extractedCandSinger || itemChannel || resolvedSinger || 'YouTube'
              : resolvedSinger || extractedCandSinger || itemChannel;

            added.push({
              id: `yt-${item.videoId}-am-${Date.now()}-${attemptNum}-${i}`,
              title: itemTitle,
              artist: resolvedItemArtist,
              source: 'youtube',
              videoId: item.videoId,
              thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
              duration: itemDurSecs,
              genre:
                item.genre ||
                genreCheck.detectedProfile?.displayLabel ||
                effectiveProfile?.displayLabel ||
                resolvedApiGenre ||
                'AutoMix',
              addedAt: Date.now(),
            });
          }

          const seedKey = getTrackKey(seedTrack) || '__auto__';
          automixLastSeedKeyRef.current = seedKey;

          const cleanExistingPool = automixRelatedPoolRef.current.filter((t) => {
            const k = getTrackKey(t);
            const n1 = normalizeAutomixTitle(t.title);
            const n2 = normalizeAutomixTitle(t.title, resolvedSinger);
            if (
              !k ||
              automixBlockedKeysRef.current.has(k) ||
              removedResultKeysRef.current.has(k) ||
              automixPlayedKeysRef.current.has(k) ||
              automixReservedKeysRef.current.has(k) ||
              liveDeckKeys.has(k) ||
              (n1.length >= 3 && (automixPlayedTitlesRef.current.has(n1) || automixReservedTitlesRef.current.has(n1) || liveDeckTitles.has(n1))) ||
              (n2.length >= 3 && (automixPlayedTitlesRef.current.has(n2) || automixReservedTitlesRef.current.has(n2) || liveDeckTitles.has(n2)))
            ) {
              return false;
            }
            if (!looksKaraokeSeed && /\b(karaoke|pista\s+karaoke|instrumental\s+karaoke)\b/i.test(t.title || '')) {
              return false;
            }
            if (effectiveProfile) {
              return evaluateCandidateForGenre(
                t.title,
                `${t.artist || ''} ${t.genre || ''}`,
                effectiveProfile,
                { isKaraokeMode: looksKaraokeSeed, durationSeconds: t.duration }
              ).keep;
            }
            return true;
          });

          // Append newly discovered distinct songs in the anchored genre/subgenre
          automixRelatedPoolRef.current = [...cleanExistingPool, ...added].slice(0, 75);
          return added;
        } catch (err) {
          console.warn('Automix related tracks fetch failed:', err);
          return [];
        } finally {
          automixFetchPromiseRef.current = null;
        }
      })();

      automixFetchPromiseRef.current = promise;
      return promise;
    },
    [extractClientSingerName, getTrackKey, normalizeAutomixTitle, resolveTrackGenreProfile]
  );

  const pickNextAutomixTrack = useCallback(
    (
      excludeKeys?: Set<string>,
      seedTrack?: Track | null,
      options?: {
        preferRelatedPool?: boolean;
        preferDifferentArtistFrom?: string;
        requireDifferentArtist?: boolean;
      }
    ): Track | null => {
      const s = stateRef.current;
      const blocked = automixBlockedKeysRef.current;
      const played = automixPlayedKeysRef.current;
      const playedTitles = automixPlayedTitlesRef.current;
      const reserved = automixReservedKeysRef.current;
      const reservedTitles = automixReservedTitlesRef.current;
      const preferRelatedPool = Boolean(options?.preferRelatedPool);
      const requireDifferentArtist = Boolean(options?.requireDifferentArtist);
      const preferDifferentArtistNorm = (options?.preferDifferentArtistFrom || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
      const seedSinger = extractClientSingerName(seedTrack) || automixActiveSingerRef.current;
      const targetProfile = resolveTrackGenreProfile(seedTrack, automixActiveGenreRef.current);
      const seedKaraoke = youtubeModeRef.current === 'karaoke';

      const isDifferentArtist = (candidate: Track): boolean => {
        if (!preferDifferentArtistNorm || preferDifferentArtistNorm.length < 2) return true;
        const candSinger = extractClientSingerName(candidate)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();
        const titleNorm = (candidate.title || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        if (candSinger && (candSinger === preferDifferentArtistNorm || candSinger.includes(preferDifferentArtistNorm) || preferDifferentArtistNorm.includes(candSinger))) {
          return false;
        }
        if (titleNorm.includes(preferDifferentArtistNorm)) {
          return false;
        }
        return true;
      };

      const activeTitles = new Set<string>();
      const registerActiveTitle = (t?: Track | null) => {
        if (!t?.title) return;
        const tsinger = extractClientSingerName(t) || seedSinger;
        const n1 = normalizeAutomixTitle(t.title);
        const n2 = normalizeAutomixTitle(t.title, tsinger);
        if (n1.length >= 3) activeTitles.add(n1);
        if (n2.length >= 3) activeTitles.add(n2);
      };
      registerActiveTitle(s.deckA.track);
      registerActiveTitle(s.deckB.track);

      const isPlayableCandidate = (
        t: Track | null | undefined,
        allowPlayed = false,
        enforceGenre = true
      ) => {
        if (!t) return false;
        const k = getTrackKey(t);
        if (!k || blocked.has(k) || removedResultKeysRef.current.has(k)) return false;
        if (excludeKeys && excludeKeys.has(k)) return false;

        const candSinger = extractClientSingerName(t) || seedSinger;
        const n1 = normalizeAutomixTitle(t.title);
        const n2 = normalizeAutomixTitle(t.title, candSinger);
        if ((n1.length >= 3 && activeTitles.has(n1)) || (n2.length >= 3 && activeTitles.has(n2))) {
          return false;
        }
        if (!allowPlayed) {
          if (played.has(k) || reserved.has(k)) return false;
          if (
            (n1.length >= 3 && (playedTitles.has(n1) || reservedTitles.has(n1))) ||
            (n2.length >= 3 && (playedTitles.has(n2) || reservedTitles.has(n2)))
          ) {
            return false;
          }
        }
        const hasSource =
          (t.source === 'youtube' && Boolean(t.videoId)) || (t.source === 'local' && Boolean(t.url));
        if (!hasSource) return false;

        if (!seedKaraoke && t.source === 'youtube' && /\b(karaoke|pista\s+karaoke|instrumental\s+karaoke)\b/i.test(t.title || '')) {
          return false;
        }
        if (enforceGenre && targetProfile) {
          if (isMixedCompilationOrMegamix(t.title, t.duration)) return false;
          const genreEval = evaluateCandidateForGenre(
            t.title,
            `${t.artist || ''} ${t.genre || ''}`,
            targetProfile,
            { isKaraokeMode: seedKaraoke, durationSeconds: t.duration }
          );
          if (!genreEval.keep) return false;
        }
        return true;
      };

      const stampAndReserve = (candidate: Track, tag: string): Track => {
        reserveAutomixTrack(candidate, seedSinger);
        return {
          ...candidate,
          id: `${candidate.id.replace(/-am-\d+.*$/, '')}-am-${Date.now()}-${tag}`,
        };
      };

      // 1. Honor explicit user queue first and consume from waiting queue immediately
      const queueCandidates = (s.queue || []).filter(
        (t) => !automixConsumedQueueIdsRef.current.has(t.id) && isPlayableCandidate(t, false, false)
      );
      if (queueCandidates.length > 0) {
        const chosen = queueCandidates[0];
        automixConsumedQueueIdsRef.current.add(chosen.id);
        dispatch({ type: 'REMOVE_QUEUE', trackId: chosen.id });
        return stampAndReserve(chosen, 'q');
      }

      // 2. Advance sequentially through the genre-locked dynamic repertoire queue without repeats
      const pickFromArtistQueue = (): Track | null => {
        const pool = automixRelatedPoolRef.current;
        if (preferDifferentArtistNorm) {
          const variedArtist = pool.find(
            (t) => isPlayableCandidate(t, false, true) && isDifferentArtist(t)
          );
          if (variedArtist) return stampAndReserve(variedArtist, 'rep');
          if (requireDifferentArtist) return null;
        }
        const nextUnused = pool.find((t) => isPlayableCandidate(t, false, true));
        if (!nextUnused) return null;
        return stampAndReserve(nextUnused, 'rep');
      };

      if (preferRelatedPool) {
        const fromQueue = pickFromArtistQueue();
        if (fromQueue) return fromQueue;
      }

      // 3. Fallback to unplayed tracks in local/history list strictly matching the anchored genre/style
      const list = automixOrderedListRef.current;
      const pickFromOrderedList = (allowPlayed: boolean): Track | null => {
        if (list.length === 0) return null;
        const candidates = list.filter(
          (t) =>
            isPlayableCandidate(t, allowPlayed, true) &&
            (!requireDifferentArtist || !preferDifferentArtistNorm || isDifferentArtist(t))
        );
        if (candidates.length === 0) return null;

        if (targetProfile || seedTrack || seedSinger) {
          const singerLower = (seedSinger || '').toLowerCase().trim();
          const scored = candidates
            .map((c) => {
              const evalRes = evaluateCandidateForGenre(
                c.title,
                `${c.artist || ''} ${c.genre || ''}`,
                targetProfile,
                {
                  isKaraokeMode: seedKaraoke,
                  singerName: preferDifferentArtistNorm ? '' : seedSinger,
                  durationSeconds: c.duration,
                }
              );
              const cArtist = (c.artist || '').toLowerCase();
              const cTitle = (c.title || '').toLowerCase();
              const singerDelta = preferDifferentArtistNorm
                ? isDifferentArtist(c)
                  ? 35
                  : -25
                : singerLower.length >= 2 && (cArtist.includes(singerLower) || cTitle.includes(singerLower))
                ? 40
                : 0;
              return { track: c, score: evalRes.score + singerDelta, keep: evalRes.keep };
            })
            .filter((entry) => entry.keep)
            .sort((a, b) => b.score - a.score);

          if (scored.length > 0) {
            return stampAndReserve(scored[0].track, 'style');
          }
          // When anchored to a specific genre/subgenre, never drift into unrelated history items
          if (targetProfile) return null;
        }

        return stampAndReserve(candidates[0], 'lib');
      };

      if (!preferRelatedPool) {
        const fromQueue = pickFromArtistQueue();
        if (fromQueue) return fromQueue;
      }

      const freshFromList = pickFromOrderedList(false);
      if (freshFromList) return freshFromList;

      return null;
    },
    [
      dispatch,
      extractClientSingerName,
      getTrackKey,
      normalizeAutomixTitle,
      reserveAutomixTrack,
      resolveTrackGenreProfile,
    ]
  );

  const showConsoleNotice = useCallback((message: string, durationMs = 3200) => {
    if (automixNoticeTimerRef.current !== null) {
      window.clearTimeout(automixNoticeTimerRef.current);
      automixNoticeTimerRef.current = null;
    }
    setAutomixNotice(message);
    automixNoticeTimerRef.current = window.setTimeout(() => {
      automixNoticeTimerRef.current = null;
      setAutomixNotice(null);
    }, durationMs);
  }, []);

  const stopAutomix = useCallback(
    (syncRemote = true) => {
      isAutomixRef.current = false;
      automixTransitioningRef.current = false;
      automixTriggeredTrackKeysRef.current.clear();
      automixLastTriggeredKeyRef.current = { A: '', B: '' };
      setIsAutomixActive(false);
      setIsAutomixTransitioning(false);

      if (programmaticFadeModeRef.current === 'automix') {
        programmaticFadeModeRef.current = null;
        if (crossfadeAnimationRef.current) {
          cancelAnimationFrame(crossfadeAnimationRef.current);
          crossfadeAnimationRef.current = null;
        }
        if (crossfadeIntervalRef.current !== null) {
          window.clearInterval(crossfadeIntervalRef.current);
          crossfadeIntervalRef.current = null;
        }
      }
      if (automixPreloadTimerRef.current !== null) {
        window.clearTimeout(automixPreloadTimerRef.current);
        automixPreloadTimerRef.current = null;
      }
      if (automixTransitionTimerRef.current !== null) {
        window.clearTimeout(automixTransitionTimerRef.current);
        automixTransitionTimerRef.current = null;
      }

      if (syncRemote) {
        dispatch({ type: 'SET_AUTOMIX', enabled: false });
      }
    },
    [dispatch]
  );

  const animateCrossfaderProgrammatic = useCallback(
    (
      targetValue: number,
      durationMs: number,
      onComplete?: () => void,
      mode: 'automix' | 'autoplay' = 'automix'
    ) => {
      const isModeActive = () =>
        mode === 'autoplay' ? isAutoplayRef.current : isAutomixRef.current;

      if (crossfadeAnimationRef.current) {
        cancelAnimationFrame(crossfadeAnimationRef.current);
        crossfadeAnimationRef.current = null;
      }
      if (crossfadeIntervalRef.current !== null) {
        window.clearInterval(crossfadeIntervalRef.current);
        crossfadeIntervalRef.current = null;
      }

      programmaticFadeModeRef.current = mode;

      const startValue = stateRef.current.crossfader;
      const distance = targetValue - startValue;
      const startTime = performance.now();

      if (Math.abs(distance) < 1) {
        programmaticFadeModeRef.current = null;
        dispatch({ type: 'SET_CROSSFADER', position: targetValue });
        onComplete?.();
        return;
      }

      let finished = false;
      const finishFade = () => {
        if (finished) return;
        finished = true;
        if (crossfadeAnimationRef.current) {
          cancelAnimationFrame(crossfadeAnimationRef.current);
          crossfadeAnimationRef.current = null;
        }
        if (crossfadeIntervalRef.current !== null) {
          window.clearInterval(crossfadeIntervalRef.current);
          crossfadeIntervalRef.current = null;
        }
        if (programmaticFadeModeRef.current === mode) {
          programmaticFadeModeRef.current = null;
        }
        if (!isModeActive()) return;
        dispatch({ type: 'SET_CROSSFADER', position: targetValue });
        onComplete?.();
      };

      const updateFrame = () => {
        if (finished) return;
        if (!isModeActive() || programmaticFadeModeRef.current !== mode) {
          finished = true;
          if (crossfadeAnimationRef.current) {
            cancelAnimationFrame(crossfadeAnimationRef.current);
            crossfadeAnimationRef.current = null;
          }
          if (crossfadeIntervalRef.current !== null) {
            window.clearInterval(crossfadeIntervalRef.current);
            crossfadeIntervalRef.current = null;
          }
          return;
        }
        const elapsed = performance.now() - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = -(Math.cos(Math.PI * progress) - 1) / 2;
        const currentValue = Math.round(startValue + distance * eased);

        dispatch({ type: 'SET_CROSSFADER', position: currentValue });

        if (progress >= 1) {
          finishFade();
        }
      };

      const step = () => {
        updateFrame();
        if (!finished && isModeActive() && programmaticFadeModeRef.current === mode) {
          crossfadeAnimationRef.current = requestAnimationFrame(step);
        }
      };

      // Background-safe interval backup guarantees completion even when desktop window/tab is minimized
      crossfadeIntervalRef.current = window.setInterval(updateFrame, 60);
      crossfadeAnimationRef.current = requestAnimationFrame(step);
    },
    [dispatch]
  );

  const ensureInactiveDeckPreloaded = useCallback(
    async (targetDeck: 'A' | 'B', activeTrack?: Track | null): Promise<Track | null> => {
      if (!isAutomixRef.current) return null;
      const now = Date.now();
      if (now - automixPreloadCooldownRef.current[targetDeck] < 650) {
        return null;
      }
      automixPreloadCooldownRef.current[targetDeck] = now;

      const s = stateRef.current;
      const activeKey = getTrackKey(activeTrack);
      const excludeKeys = new Set<string>();
      if (activeKey) excludeKeys.add(activeKey);
      const otherDeckKey = getTrackKey(s.deckA.track);
      const otherDeckBKey = getTrackKey(s.deckB.track);
      if (otherDeckKey) excludeKeys.add(otherDeckKey);
      if (otherDeckBKey) excludeKeys.add(otherDeckBKey);

      const activeSinger = extractClientSingerName(activeTrack);
      const activeSingerNorm = activeSinger
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

      const hasExplicitQueue = (s.queue || []).some((t) => {
        if (automixConsumedQueueIdsRef.current.has(t.id)) return false;
        const k = getTrackKey(t);
        const nt1 = normalizeAutomixTitle(t.title);
        const nt2 = normalizeAutomixTitle(t.title, activeSinger);
        return Boolean(
          k &&
            !excludeKeys.has(k) &&
            !automixBlockedKeysRef.current.has(k) &&
            !automixPlayedKeysRef.current.has(k) &&
            !automixReservedKeysRef.current.has(k) &&
            !(nt1.length >= 3 && (automixPlayedTitlesRef.current.has(nt1) || automixReservedTitlesRef.current.has(nt1))) &&
            !(nt2.length >= 3 && (automixPlayedTitlesRef.current.has(nt2) || automixReservedTitlesRef.current.has(nt2)))
        );
      });

      const activeGenreProfile = resolveTrackGenreProfile(activeTrack);
      const currentGenreProfile = automixActiveGenreRef.current
        ? detectGenreProfile('', automixActiveGenreRef.current)
        : null;
      const isKaraokeSeed = youtubeModeRef.current === 'karaoke';

      const unplayedPoolCount = automixRelatedPoolRef.current.filter((t) => {
        const k = getTrackKey(t);
        const nt1 = normalizeAutomixTitle(t.title);
        const nt2 = normalizeAutomixTitle(t.title, activeSinger);
        const basicOk = Boolean(
          k &&
            !excludeKeys.has(k) &&
            !automixBlockedKeysRef.current.has(k) &&
            !removedResultKeysRef.current.has(k) &&
            !automixPlayedKeysRef.current.has(k) &&
            !automixReservedKeysRef.current.has(k) &&
            !(nt1.length >= 3 && (automixPlayedTitlesRef.current.has(nt1) || automixReservedTitlesRef.current.has(nt1))) &&
            !(nt2.length >= 3 && (automixPlayedTitlesRef.current.has(nt2) || automixReservedTitlesRef.current.has(nt2)))
        );
        if (!basicOk) return false;
        if (activeGenreProfile) {
          return evaluateCandidateForGenre(
            t.title,
            `${t.artist || ''} ${t.genre || ''}`,
            activeGenreProfile,
            { isKaraokeMode: isKaraokeSeed, durationSeconds: t.duration }
          ).keep;
        }
        return true;
      }).length;

      const singerChanged = Boolean(activeSingerNorm && activeSingerNorm !== automixActiveSingerRef.current);
      const genreChanged = Boolean(
        activeGenreProfile &&
          (!currentGenreProfile || activeGenreProfile.subgenreId !== currentGenreProfile.subgenreId)
      );
      // Reset immediately when genre/subgenre shifts, or when singer changes and pool is empty
      const shouldResetToNewStyle = genreChanged || (singerChanged && unplayedPoolCount === 0);
      const needsFreshRelated =
        !hasExplicitQueue && (unplayedPoolCount < 5 || !automixLastSeedKeyRef.current || shouldResetToNewStyle);

      if (needsFreshRelated) {
        await fetchRelatedAutomixTracks(activeTrack, excludeKeys, {
          resetSingerQueue: shouldResetToNewStyle,
        });
        if (!isAutomixRef.current) return null;
      }

      const latestState = stateRef.current;
      const latestTargetState = targetDeck === 'A' ? latestState.deckA : latestState.deckB;
      const latestActiveTrack = (targetDeck === 'A' ? latestState.deckB : latestState.deckA).track || activeTrack;

      if (doesDeckHoldFreshNextTrack(targetDeck, latestActiveTrack)) {
        return latestTargetState.track;
      }

      const nextTrack = pickNextAutomixTrack(excludeKeys, latestActiveTrack, { preferRelatedPool: true });
      if (nextTrack) {
        automixPreloadCooldownRef.current[targetDeck] = Date.now();
        automixProgrammaticKeysRef.current[targetDeck] = getTrackKey(nextTrack);
        dispatch({ type: 'LOAD_TRACK', deck: targetDeck, track: nextTrack });
      }
      return nextTrack;
    },
    [
      dispatch,
      doesDeckHoldFreshNextTrack,
      extractClientSingerName,
      fetchRelatedAutomixTracks,
      getTrackKey,
      normalizeAutomixTitle,
      pickNextAutomixTrack,
      resolveTrackGenreProfile,
    ]
  );

  const startAutomixTransition = useCallback(
    async (fromDeck: 'A' | 'B', toDeck: 'A' | 'B', options?: { fastFailover?: boolean }) => {
      if (!isAutomixRef.current || automixTransitioningRef.current) return;

      const s = stateRef.current;
      const fromDeckState = fromDeck === 'A' ? s.deckA : s.deckB;
      const fromTrack = fromDeckState.track;
      let toTrack = toDeck === 'A' ? s.deckA.track : s.deckB.track;

      const fromKey = getTrackKey(fromTrack);
      // Ensure outgoing track is permanently recorded as played so it can NEVER replay later
      if (fromTrack) {
        recordSessionPlayedTrack(fromTrack);
      }

      const needsFreshLoad = !doesDeckHoldFreshNextTrack(toDeck, fromTrack);

      automixTransitioningRef.current = true;
      automixLastTransitionAtRef.current = Date.now();
      setIsAutomixTransitioning(true);
      automixActiveDeckRef.current = toDeck;

      let loadedFresh = false;
      if (needsFreshLoad) {
        const excludeKeys = new Set<string>();
        if (fromKey) excludeKeys.add(fromKey);

        let nextTrack = pickNextAutomixTrack(excludeKeys, fromTrack, { preferRelatedPool: true });
        if (!nextTrack && availableResultsRef.current.length > 0) {
          const fallbackFromSearch = availableResultsRef.current.find((t) => {
            const k = getTrackKey(t);
            const playable = (t.source === 'youtube' && Boolean(t.videoId)) || (t.source === 'local' && Boolean(t.url));
            return (
              playable &&
              k &&
              !excludeKeys.has(k) &&
              !removedResultKeysRef.current.has(k) &&
              !isTrackAlreadyPlayed(t)
            );
          });
          if (fallbackFromSearch) {
            nextTrack = fallbackFromSearch;
          }
        }
        if (!nextTrack) {
          await fetchRelatedAutomixTracks(fromTrack, excludeKeys);
          if (!isAutomixRef.current) {
            automixTransitioningRef.current = false;
            setIsAutomixTransitioning(false);
            return;
          }
          nextTrack = pickNextAutomixTrack(excludeKeys, fromTrack, { preferRelatedPool: true });
        }

        if (!nextTrack) {
          stopAutomix();
          showConsoleNotice('No se encontraron más pistas disponibles para Auto-Mix', 3500);
          return;
        }
        toTrack = nextTrack;
        automixPreloadCooldownRef.current[toDeck] = Date.now();
        automixProgrammaticKeysRef.current[toDeck] = getTrackKey(nextTrack);
        dispatch({ type: 'LOAD_TRACK', deck: toDeck, track: nextTrack });
        loadedFresh = true;
      }

      const fastFailover = Boolean(options?.fastFailover) || !fromDeckState.isPlaying;
      if (options?.fastFailover) {
        dispatch({ type: 'STOP_DECK', deck: fromDeck });
      }
      if (toTrack) {
        showConsoleNotice(
          fastFailover
            ? `Auto-Mix: iniciando Deck ${toDeck} (${toTrack.title})`
            : `Auto-Mix (5s): mezclando hacia Deck ${toDeck} (${toTrack.title})`,
          3800
        );
      }

      const beginFadeAndPlay = () => {
        automixTransitionTimerRef.current = null;
        if (!isAutomixRef.current) return;

        if (toTrack) {
          recordSessionPlayedTrack(toTrack);
        }
        dispatch({ type: 'PLAY_DECK', deck: toDeck });
        if (toTrack) {
          dispatch({ type: 'ADD_TO_HISTORY', track: toTrack, deck: toDeck });
        }
        const targetCrossfader = toDeck === 'B' ? 100 : -100;
        const fadeDuration = fastFailover ? 900 : 4500;

        animateCrossfaderProgrammatic(targetCrossfader, fadeDuration, () => {
          if (!isAutomixRef.current) return;
          if (fromTrack) {
            recordSessionPlayedTrack(fromTrack);
          }
          dispatch({ type: 'STOP_DECK', deck: fromDeck });
          dispatch({ type: 'SET_ACTIVE_DECK', deck: toDeck });
          automixLastPlayedPosRef.current = { deck: toDeck, time: 0, dur: 0 };
          automixTransitioningRef.current = false;
          setIsAutomixTransitioning(false);

          if (automixPreloadTimerRef.current !== null) {
            window.clearTimeout(automixPreloadTimerRef.current);
          }
          automixPreloadTimerRef.current = window.setTimeout(() => {
            automixPreloadTimerRef.current = null;
            if (!isAutomixRef.current || automixTransitioningRef.current) return;
            automixPreloadCooldownRef.current[fromDeck] = 0;
            void ensureInactiveDeckPreloaded(fromDeck, toTrack);
          }, 220);
        }, 'automix');
      };

      if (automixTransitionTimerRef.current !== null) {
        window.clearTimeout(automixTransitionTimerRef.current);
        automixTransitionTimerRef.current = null;
      }

      if (loadedFresh) {
        automixTransitionTimerRef.current = window.setTimeout(beginFadeAndPlay, 220);
      } else {
        beginFadeAndPlay();
      }
    },
    [
      animateCrossfaderProgrammatic,
      dispatch,
      doesDeckHoldFreshNextTrack,
      ensureInactiveDeckPreloaded,
      fetchRelatedAutomixTracks,
      getTrackKey,
      isTrackAlreadyPlayed,
      pickNextAutomixTrack,
      recordSessionPlayedTrack,
      showConsoleNotice,
      stopAutomix,
    ]
  );

  const handleDeckPlaybackError = useCallback(
    (deckId: 'A' | 'B', errorCode: number, erroredTrack: Track | null) => {
      if (!isAutomixRef.current) return;

      const s = stateRef.current;
      const deckState = deckId === 'A' ? s.deckA : s.deckB;
      const otherDeck: 'A' | 'B' = deckId === 'A' ? 'B' : 'A';
      const otherDeckState = otherDeck === 'A' ? s.deckA : s.deckB;

      const failedTrack = erroredTrack || deckState.track;
      const failedKey = getTrackKey(failedTrack);
      if (failedKey) {
        automixBlockedKeysRef.current.add(failedKey);
      }
      if (failedTrack) {
        recordSessionPlayedTrack(failedTrack);
      }

      automixConsecutiveErrorsRef.current += 1;
      if (automixConsecutiveErrorsRef.current >= 6) {
        stopAutomix();
        setAutomixNotice(`Múltiples errores de reproducción en YouTube (${errorCode})`);
        setTimeout(() => setAutomixNotice(null), 4000);
        return;
      }

      const isIncomingMidTransition =
        automixTransitioningRef.current && deckId === automixActiveDeckRef.current;

      if (isIncomingMidTransition) {
        if (crossfadeAnimationRef.current) {
          cancelAnimationFrame(crossfadeAnimationRef.current);
          crossfadeAnimationRef.current = null;
        }
        if (automixTransitionTimerRef.current !== null) {
          window.clearTimeout(automixTransitionTimerRef.current);
          automixTransitionTimerRef.current = null;
        }
        automixTransitioningRef.current = false;
        setIsAutomixTransitioning(false);
        dispatch({ type: 'STOP_DECK', deck: deckId });

        automixPreloadCooldownRef.current[deckId] = 0;
        setAutomixNotice(`Error ${errorCode} en Deck ${deckId}, buscando siguiente pista...`);
        setTimeout(() => setAutomixNotice(null), 2600);

        void ensureInactiveDeckPreloaded(deckId, otherDeckState.track).then((replacement) => {
          if (!isAutomixRef.current) return;
          if (!replacement) {
            stopAutomix();
            setAutomixNotice(`Sin videos disponibles tras error ${errorCode}`);
            setTimeout(() => setAutomixNotice(null), 3500);
            return;
          }
          automixTransitionTimerRef.current = window.setTimeout(() => {
            automixTransitionTimerRef.current = null;
            if (!isAutomixRef.current) return;
            void startAutomixTransition(otherDeck, deckId, { fastFailover: true });
          }, 250);
        });
        return;
      }

      const isPrimaryActive =
        deckId === automixActiveDeckRef.current ||
        deckState.isPlaying ||
        (!otherDeckState.isPlaying && !automixTransitioningRef.current);

      if (isPrimaryActive) {
        setAutomixNotice(`Error ${errorCode} en YouTube → relevando al Deck ${otherDeck}`);
        setTimeout(() => setAutomixNotice(null), 2800);
        void startAutomixTransition(deckId, otherDeck, { fastFailover: true });
      } else {
        automixPreloadCooldownRef.current[deckId] = 0;
        void ensureInactiveDeckPreloaded(deckId, otherDeckState.track).then((replacement) => {
          if (replacement) {
            setAutomixNotice(`Pista en espera bloqueada (${errorCode}), reemplazada en Deck ${deckId}`);
            setTimeout(() => setAutomixNotice(null), 2600);
          }
        });
      }
    },
    [dispatch, ensureInactiveDeckPreloaded, getTrackKey, recordSessionPlayedTrack, startAutomixTransition, stopAutomix]
  );

  // Sync newly added songs from Queue, History, Search or Local folders into active Automix list
  useEffect(() => {
    if (!isAutomixActive || !isAutomixRef.current) return;
    const latestOrdered = buildOrderedAutomixList();
    const existingKeys = new Set(automixOrderedListRef.current.map((t) => getTrackKey(t)));
    for (const track of latestOrdered) {
      const k = getTrackKey(track);
      if (k && !existingKeys.has(k)) {
        existingKeys.add(k);
        automixOrderedListRef.current.push(track);
      }
    }
  }, [state.queue, state.history, customTracks, isAutomixActive, buildOrderedAutomixList, getTrackKey]);

  const activateAutomixEngine = useCallback(
    (syncRemote = true) => {
      if (isAutomixRef.current) return;

      const s = stateRef.current;
      const orderedList = buildOrderedAutomixList();

      setAutomixNotice(null);
      automixBlockedKeysRef.current = new Set();
      // Preserve session played keys & normalized titles so re-toggling Automix never repeats earlier songs
      automixFetchPromiseRef.current = null;
      automixConsecutiveErrorsRef.current = 0;
      automixPreloadCooldownRef.current = { A: 0, B: 0 };
      automixOrderedListRef.current = orderedList;
      automixCursorRef.current = 0;
      automixTransitioningRef.current = false;
      setIsAutomixTransitioning(false);
      isAutomixRef.current = true;
      setIsAutomixActive(true);
      if (syncRemote) {
        dispatch({ type: 'SET_AUTOMIX', enabled: true });
      }

      const aPlaying = s.deckA.isPlaying && Boolean(s.deckA.track);
      const bPlaying = s.deckB.isPlaying && Boolean(s.deckB.track);

      if (aPlaying || bPlaying) {
        const active: 'A' | 'B' =
          aPlaying && !bPlaying ? 'A' : !aPlaying && bPlaying ? 'B' : s.crossfader > 0 ? 'B' : 'A';
        const inactive: 'A' | 'B' = active === 'A' ? 'B' : 'A';
        automixActiveDeckRef.current = active;

        const activeState = active === 'A' ? s.deckA : s.deckB;
        const inactiveState = inactive === 'A' ? s.deckA : s.deckB;

        recordSessionPlayedTrack(activeState.track);

        automixLastPlayedPosRef.current = {
          deck: active,
          time: activeState.currentTime || 0,
          dur: activeState.duration || activeState.track?.duration || 0,
        };

        const desiredCross = active === 'A' ? -100 : 100;
        if (Math.abs(s.crossfader - desiredCross) > 25) {
          animateCrossfaderProgrammatic(desiredCross, 1200);
        }

        const activeSinger = extractClientSingerName(activeState.track);
        const activeSingerNorm = activeSinger
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();
        const activeGenreProfile = resolveTrackGenreProfile(activeState.track);
        const currentGenreProfile = automixActiveGenreRef.current
          ? detectGenreProfile('', automixActiveGenreRef.current)
          : null;
        const genreMismatch = Boolean(
          activeGenreProfile &&
            (!currentGenreProfile || activeGenreProfile.subgenreId !== currentGenreProfile.subgenreId)
        );
        const singerQueueReady =
          automixRelatedPoolRef.current.length >= 5 &&
          !genreMismatch &&
          (!activeSingerNorm || automixActiveSingerRef.current === activeSingerNorm);

        if (!doesDeckHoldFreshNextTrack(inactive, activeState.track)) {
          void ensureInactiveDeckPreloaded(inactive, activeState.track);
        } else {
          reserveAutomixTrack(inactiveState.track, activeSinger);
          if (!singerQueueReady) {
            void fetchRelatedAutomixTracks(activeState.track, undefined, {
              resetSingerQueue:
                genreMismatch ||
                Boolean(activeSingerNorm && activeSingerNorm !== automixActiveSingerRef.current),
            });
          }
        }
        return;
      }

      // Both decks idle: prefer an unplayed loaded deck, or pick / auto-discover a brand-new unseen track
      const aUnplayed = Boolean(s.deckA.track && !isTrackAlreadyPlayed(s.deckA.track));
      const bUnplayed = Boolean(s.deckB.track && !isTrackAlreadyPlayed(s.deckB.track));
      const startDeck: 'A' | 'B' =
        s.activeDeck === 'B'
          ? bUnplayed || !aUnplayed
            ? 'B'
            : 'A'
          : !aUnplayed && bUnplayed
          ? 'B'
          : 'A';
      const otherDeck: 'A' | 'B' = startDeck === 'A' ? 'B' : 'A';
      automixActiveDeckRef.current = startDeck;

      const candidateStartTrack = startDeck === 'A' ? s.deckA.track : s.deckB.track;
      const existingUnplayedTrack =
        candidateStartTrack && !isTrackAlreadyPlayed(candidateStartTrack) ? candidateStartTrack : null;
      const fallbackSeedTrack = s.deckA.track || s.deckB.track || null;

      const bootDeckAndCueNext = (startTrack: Track, needsMountDelay: boolean) => {
        if (!isAutomixRef.current) return;
        recordSessionPlayedTrack(startTrack);

        const targetCross = startDeck === 'A' ? -100 : 100;
        animateCrossfaderProgrammatic(targetCross, 600);

        const startPlaybackAndCueNext = () => {
          if (!isAutomixRef.current) return;
          dispatch({ type: 'PLAY_DECK', deck: startDeck });
          dispatch({ type: 'SET_ACTIVE_DECK', deck: startDeck });

          const otherState = otherDeck === 'A' ? stateRef.current.deckA : stateRef.current.deckB;
          if (otherState.track && doesDeckHoldFreshNextTrack(otherDeck, startTrack)) {
            reserveAutomixTrack(otherState.track);
            void fetchRelatedAutomixTracks(startTrack);
          } else {
            void ensureInactiveDeckPreloaded(otherDeck, startTrack);
          }
        };

        if (needsMountDelay) {
          window.setTimeout(startPlaybackAndCueNext, 200);
        } else {
          startPlaybackAndCueNext();
        }
      };

      if (existingUnplayedTrack) {
        bootDeckAndCueNext(existingUnplayedTrack, false);
        return;
      }

      const firstTrack = pickNextAutomixTrack(undefined, fallbackSeedTrack, { preferRelatedPool: true });
      if (firstTrack) {
        automixProgrammaticKeysRef.current[startDeck] = getTrackKey(firstTrack);
        dispatch({ type: 'LOAD_TRACK', deck: startDeck, track: firstTrack });
        dispatch({ type: 'ADD_TO_HISTORY', track: firstTrack, deck: startDeck });
        bootDeckAndCueNext(firstTrack, true);
        return;
      }

      // Empty decks or only already-played tracks: automatically discover fresh unseen songs
      setAutomixNotice('Automezcla: seleccionando siguiente tema nuevo...');
      void fetchRelatedAutomixTracks(fallbackSeedTrack).then(() => {
        if (!isAutomixRef.current) return;
        setAutomixNotice(null);
        const discoveredTrack = pickNextAutomixTrack(undefined, fallbackSeedTrack, { preferRelatedPool: true });
        if (!discoveredTrack) {
          stopAutomix();
          setAutomixNotice('No se pudo obtener música automática en este momento');
          setTimeout(() => setAutomixNotice(null), 3500);
          return;
        }
        automixProgrammaticKeysRef.current[startDeck] = getTrackKey(discoveredTrack);
        dispatch({ type: 'LOAD_TRACK', deck: startDeck, track: discoveredTrack });
        dispatch({ type: 'ADD_TO_HISTORY', track: discoveredTrack, deck: startDeck });
        bootDeckAndCueNext(discoveredTrack, true);
      });
    },
    [
      animateCrossfaderProgrammatic,
      buildOrderedAutomixList,
      dispatch,
      doesDeckHoldFreshNextTrack,
      ensureInactiveDeckPreloaded,
      extractClientSingerName,
      fetchRelatedAutomixTracks,
      getTrackKey,
      isTrackAlreadyPlayed,
      pickNextAutomixTrack,
      recordSessionPlayedTrack,
      reserveAutomixTrack,
      resolveTrackGenreProfile,
      stopAutomix,
    ]
  );

  // Build 20-35 song repertoire queue automatically whenever user loads a song by a singer on Deck A or Deck B
  useEffect(() => {
    if (currentView !== 'console') return;

    const inspectDeckTrack = (deck: 'A' | 'B', track: Track | null, isPlaying: boolean) => {
      if (!track) return;
      const key = getTrackKey(track);
      if (!key) return;

      if (isPlaying) {
        recordSessionPlayedTrack(track);
      } else {
        reserveAutomixTrack(track);
      }

      const isProgrammatic = automixProgrammaticKeysRef.current[deck] === key;
      const prevSeenKey = automixSeenDeckKeysRef.current[deck];
      automixSeenDeckKeysRef.current[deck] = key;

      if (isProgrammatic) {
        return;
      }

      const isNewManualLoad = key !== prevSeenKey;
      if (!isNewManualLoad && !isPlaying) return;

      const singer = extractClientSingerName(track);
      const singerNorm = singer
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

      const trackGenreProfile = resolveTrackGenreProfile(track);
      const currentGenreProfile = automixActiveGenreRef.current
        ? detectGenreProfile('', automixActiveGenreRef.current)
        : null;
      const genreChanged = Boolean(
        trackGenreProfile &&
          (!currentGenreProfile || trackGenreProfile.subgenreId !== currentGenreProfile.subgenreId)
      );
      const singerChanged = Boolean(singerNorm && singerNorm !== automixActiveSingerRef.current);

      if (singerChanged || genreChanged) {
        void fetchRelatedAutomixTracks(track, undefined, { resetSingerQueue: true }).then(() => {
          if (!isAutomixRef.current || automixTransitioningRef.current) return;
          const latest = stateRef.current;
          const otherDeck: 'A' | 'B' = deck === 'A' ? 'B' : 'A';
          const otherState = otherDeck === 'A' ? latest.deckA : latest.deckB;
          if (!otherState.isPlaying) {
            automixPreloadCooldownRef.current[otherDeck] = 0;
            const exclude = new Set<string>([key]);
            const nextFromNewSinger = pickNextAutomixTrack(exclude, track, { preferRelatedPool: true });
            if (nextFromNewSinger) {
              automixProgrammaticKeysRef.current[otherDeck] = getTrackKey(nextFromNewSinger);
              dispatch({ type: 'LOAD_TRACK', deck: otherDeck, track: nextFromNewSinger });
            }
          }
        });
      }
    };

    inspectDeckTrack('A', state.deckA.track, state.deckA.isPlaying);
    inspectDeckTrack('B', state.deckB.track, state.deckB.isPlaying);
  }, [
    currentView,
    dispatch,
    extractClientSingerName,
    fetchRelatedAutomixTracks,
    getTrackKey,
    pickNextAutomixTrack,
    recordSessionPlayedTrack,
    reserveAutomixTrack,
    resolveTrackGenreProfile,
    state.deckA.isPlaying,
    state.deckA.track,
    state.deckB.isPlaying,
    state.deckB.track,
  ]);

  const handleToggleAutomix = useCallback(() => {
    if (isAutomixRef.current) {
      stopAutomix(true);
      showConsoleNotice('Automezcla desactivada', 1800);
      return;
    }
    activateAutomixEngine(true);
    showConsoleNotice('Automezcla (5s) activada', 2000);
  }, [activateAutomixEngine, showConsoleNotice, stopAutomix]);

  const handleToggleAutoplay = useCallback(() => {
    const next = !isAutoplayRef.current;
    isAutoplayRef.current = next;
    setIsAutoplayActive(next);
    if (next) {
      const s = stateRef.current;
      [s.deckA, s.deckB, s.deckC, s.deckD].forEach((ds) => {
        if (ds?.track && (ds.isPlaying || (ds.currentTime || 0) > 0.5)) {
          recordSessionPlayedTrack(ds.track);
        }
      });
    }
    dispatch({ type: 'SET_AUTOPLAY', enabled: next });
    if (!next && programmaticFadeModeRef.current === 'autoplay') {
      programmaticFadeModeRef.current = null;
      if (crossfadeAnimationRef.current) {
        cancelAnimationFrame(crossfadeAnimationRef.current);
        crossfadeAnimationRef.current = null;
      }
      if (crossfadeIntervalRef.current !== null) {
        window.clearInterval(crossfadeIntervalRef.current);
        crossfadeIntervalRef.current = null;
      }
    }
    showConsoleNotice(next ? 'Autoplay activado (avance automático)' : 'Autoplay desactivado', 2000);
  }, [dispatch, recordSessionPlayedTrack, showConsoleNotice]);

  const pickNextAutoplayCandidate = useCallback(
    async (
      endedDeck: DeckId,
      endedTrack: Track | null
    ): Promise<
      | { kind: 'switch_deck'; targetDeck: 'A' | 'B'; track: Track }
      | { kind: 'load_track'; targetDeck: DeckId; track: Track; fromQueue?: boolean; genreLabel?: string }
      | null
    > => {
      const s = stateRef.current;
      const endedKey = getTrackKey(endedTrack);
      const excludeKeys = new Set<string>();
      if (endedKey) excludeKeys.add(endedKey);

      const isValidPlayable = (t: Track | null | undefined): t is Track => {
        if (!t) return false;
        const k = getTrackKey(t);
        if (
          !k ||
          excludeKeys.has(k) ||
          automixBlockedKeysRef.current.has(k) ||
          removedResultKeysRef.current.has(k)
        ) {
          return false;
        }
        return (t.source === 'youtube' && Boolean(t.videoId)) || (t.source === 'local' && Boolean(t.url));
      };

      // 1. Waiting queue has top priority for Autoplay, strictly skipping songs already played in session
      const queued = (s.queue || []).find(
        (q) =>
          !automixConsumedQueueIdsRef.current.has(q.id) &&
          isValidPlayable(q) &&
          !isTrackAlreadyPlayed(q)
      );
      if (queued) {
        automixConsumedQueueIdsRef.current.add(queued.id);
        dispatch({ type: 'REMOVE_QUEUE', trackId: queued.id });
        return { kind: 'load_track', targetDeck: endedDeck, track: queued, fromQueue: true };
      }

      // 2. If the alternate deck (A <-> B) has a fresh unplayed track loaded, advance to it smoothly
      if (endedDeck === 'A' || endedDeck === 'B') {
        const otherDeck: 'A' | 'B' = endedDeck === 'A' ? 'B' : 'A';
        const otherState = otherDeck === 'A' ? s.deckA : s.deckB;
        if (
          otherState.track &&
          !otherState.isPlaying &&
          (otherState.currentTime || 0) <= 1.5 &&
          isValidPlayable(otherState.track) &&
          !isTrackAlreadyPlayed(otherState.track)
        ) {
          return { kind: 'switch_deck', targetDeck: otherDeck, track: otherState.track };
        }
      }

      // 3. Next unplayed result from UnifiedSearchBar table (never repeat played songs)
      const results = availableResultsRef.current || [];
      if (results.length > 0) {
        const currentIdx = endedTrack
          ? results.findIndex(
              (r) =>
                (endedKey && getTrackKey(r) === endedKey) ||
                (endedTrack.id && r.id === endedTrack.id)
            )
          : -1;
        const orderedResults =
          currentIdx >= 0
            ? [...results.slice(currentIdx + 1), ...results.slice(0, currentIdx)]
            : results;
        const nextUnplayedResult = orderedResults.find(
          (r) => isValidPlayable(r) && !isTrackAlreadyPlayed(r)
        );
        if (nextUnplayedResult) {
          return { kind: 'load_track', targetDeck: endedDeck, track: nextUnplayedResult };
        }
      }

      // 4. Queue & search list finished: detect genre of last played track and continue seamlessly with other artists
      const referenceTrack = endedTrack || s.history?.[0] || null;
      const referenceProfile = resolveTrackGenreProfile(referenceTrack, referenceTrack?.genre);
      const referenceGenreLabel = referenceProfile?.displayLabel || referenceTrack?.genre || '';
      const referenceSinger = extractClientSingerName(referenceTrack);
      const currentActiveProfile = automixActiveGenreRef.current
        ? detectGenreProfile('', automixActiveGenreRef.current)
        : null;
      const genreChanged = Boolean(
        referenceProfile &&
          (!currentActiveProfile || referenceProfile.subgenreId !== currentActiveProfile.subgenreId)
      );

      automixOrderedListRef.current = buildOrderedAutomixList();
      let poolCandidate = !genreChanged
        ? pickNextAutomixTrack(excludeKeys, referenceTrack, {
            preferRelatedPool: true,
            preferDifferentArtistFrom: referenceSinger,
            requireDifferentArtist: Boolean(referenceSinger),
          })
        : null;

      if (!poolCandidate) {
        await fetchRelatedAutomixTracks(referenceTrack, excludeKeys, {
          resetSingerQueue: genreChanged,
          preferDiverseArtists: true,
        });
        if (!isAutoplayRef.current) return null;
        poolCandidate =
          pickNextAutomixTrack(excludeKeys, referenceTrack, {
            preferRelatedPool: true,
            preferDifferentArtistFrom: referenceSinger,
            requireDifferentArtist: Boolean(referenceSinger),
          }) ||
          pickNextAutomixTrack(excludeKeys, referenceTrack, {
            preferRelatedPool: true,
            preferDifferentArtistFrom: referenceSinger,
          });
      }

      if (poolCandidate && isValidPlayable(poolCandidate) && !isTrackAlreadyPlayed(poolCandidate)) {
        return {
          kind: 'load_track',
          targetDeck: endedDeck,
          track: poolCandidate,
          genreLabel: referenceGenreLabel,
        };
      }

      return null;
    },
    [
      buildOrderedAutomixList,
      dispatch,
      extractClientSingerName,
      fetchRelatedAutomixTracks,
      getTrackKey,
      isTrackAlreadyPlayed,
      pickNextAutomixTrack,
      resolveTrackGenreProfile,
    ]
  );

  const handleDeckTrackEnded = useCallback(
    async (endedDeck: DeckId) => {
      const s = stateRef.current;
      const endedDeckKey = getDeckKeyName(endedDeck);
      const endedState = s[endedDeckKey];
      const endedTrack = endedState?.track || null;
      const dedupeKey = `${endedDeck}:${endedTrack?.id || getTrackKey(endedTrack) || 'none'}`;
      const now = Date.now();
      if (lastAutoplayEndRef.current.key === dedupeKey && now - lastAutoplayEndRef.current.ts < 1200) {
        return;
      }
      lastAutoplayEndRef.current = { key: dedupeKey, ts: now };

      dispatch({ type: 'STOP_DECK', deck: endedDeck });
      if (endedTrack) {
        recordSessionPlayedTrack(endedTrack);
      }

      // If an Automix 5s crossfade is already bringing the other deck in, let it complete cleanly
      if (
        isAutomixRef.current &&
        automixTransitioningRef.current &&
        (endedDeck === 'A' || endedDeck === 'B') &&
        endedDeck !== automixActiveDeckRef.current
      ) {
        return;
      }

      // If Autoplay is OFF and Automix is ON, let Automix handle failover on A/B
      if (!isAutoplayRef.current) {
        if (isAutomixRef.current && !automixTransitioningRef.current && (endedDeck === 'A' || endedDeck === 'B')) {
          const nextDeck: 'A' | 'B' = endedDeck === 'A' ? 'B' : 'A';
          void startAutomixTransition(endedDeck, nextDeck, { fastFailover: true });
        }
        return;
      }

      // Autoplay is ON: advance automatically to next track (never rewinding YouTube)
      const picked = await pickNextAutoplayCandidate(endedDeck, endedTrack);
      if (!isAutoplayRef.current) return;

      if (!picked) {
        showConsoleNotice('Autoplay: no hay más pistas disponibles en cola o resultados', 3000);
        return;
      }

      if (picked.kind === 'switch_deck') {
        const targetCross = picked.targetDeck === 'B' ? 100 : -100;
        recordSessionPlayedTrack(picked.track);
        dispatch({ type: 'PLAY_DECK', deck: picked.targetDeck });
        dispatch({ type: 'ADD_TO_HISTORY', track: picked.track, deck: picked.targetDeck });
        dispatch({ type: 'SET_ACTIVE_DECK', deck: picked.targetDeck });
        animateCrossfaderProgrammatic(targetCross, 1100, undefined, 'autoplay');
        showConsoleNotice(`Autoplay: reproduciendo Deck ${picked.targetDeck} (${picked.track.title})`, 3000);
        return;
      }

      const freshTrack: Track = {
        ...picked.track,
        id: `${picked.track.id.replace(/-ap-\d+.*$/, '')}-ap-${Date.now()}`,
      };
      if (picked.targetDeck === 'A' || picked.targetDeck === 'B') {
        automixProgrammaticKeysRef.current[picked.targetDeck] = getTrackKey(freshTrack);
      }
      recordSessionPlayedTrack(freshTrack);
      dispatch({ type: 'LOAD_TRACK', deck: picked.targetDeck, track: freshTrack });
      dispatch({ type: 'ADD_TO_HISTORY', track: freshTrack, deck: picked.targetDeck });
      dispatch({ type: 'SET_ACTIVE_DECK', deck: picked.targetDeck });
      if (picked.targetDeck === 'A' && stateRef.current.crossfader > 35) {
        animateCrossfaderProgrammatic(-100, 600, undefined, 'autoplay');
      } else if (picked.targetDeck === 'B' && stateRef.current.crossfader < -35) {
        animateCrossfaderProgrammatic(100, 600, undefined, 'autoplay');
      }

      window.setTimeout(() => {
        if (!isAutoplayRef.current) return;
        dispatch({ type: 'PLAY_DECK', deck: picked.targetDeck });
      }, 180);

      showConsoleNotice(
        picked.genreLabel
          ? `Autoplay (${picked.genreLabel}): ${freshTrack.title}`
          : `Autoplay: siguiente pista (${freshTrack.title})`,
        3000
      );
    },
    [
      animateCrossfaderProgrammatic,
      dispatch,
      getTrackKey,
      pickNextAutoplayCandidate,
      recordSessionPlayedTrack,
      showConsoleNotice,
      startAutomixTransition,
    ]
  );

  // Deterministically keep desktop Automix engine aligned when toggled from Mobile Remote
  useEffect(() => {
    if (currentView !== 'console') return;
    if (state.automixActive && !isAutomixRef.current) {
      activateAutomixEngine(false);
    } else if (!state.automixActive && isAutomixRef.current) {
      stopAutomix(false);
    }
  }, [state.automixActive, currentView, activateAutomixEngine, stopAutomix]);

  // Deterministically keep desktop Autoplay flag aligned when toggled from Mobile Remote
  useEffect(() => {
    if (currentView !== 'console') return;
    const remoteAutoplay = Boolean(state.autoplayActive);
    if (remoteAutoplay === isAutoplayRef.current) return;
    isAutoplayRef.current = remoteAutoplay;
    setIsAutoplayActive(remoteAutoplay);
    if (remoteAutoplay) {
      const s = stateRef.current;
      [s.deckA, s.deckB, s.deckC, s.deckD].forEach((ds) => {
        if (ds?.track && (ds.isPlaying || (ds.currentTime || 0) > 0.5)) {
          recordSessionPlayedTrack(ds.track);
        }
      });
    } else if (programmaticFadeModeRef.current === 'autoplay') {
      programmaticFadeModeRef.current = null;
      if (crossfadeAnimationRef.current) {
        cancelAnimationFrame(crossfadeAnimationRef.current);
        crossfadeAnimationRef.current = null;
      }
      if (crossfadeIntervalRef.current !== null) {
        window.clearInterval(crossfadeIntervalRef.current);
        crossfadeIntervalRef.current = null;
      }
    }
  }, [state.autoplayActive, currentView]);

  // Handle remote "Next" button while Automix is active
  useEffect(() => {
    if (currentView !== 'console') return;
    const nonce = state.automixNextNonce || 0;
    if (nonce <= automixLastNextNonceRef.current) return;
    automixLastNextNonceRef.current = nonce;
    if (!isAutomixRef.current || automixTransitioningRef.current) return;

    const s = stateRef.current;
    const fromDeck: 'A' | 'B' =
      s.deckA.isPlaying && !s.deckB.isPlaying
        ? 'A'
        : s.deckB.isPlaying && !s.deckA.isPlaying
        ? 'B'
        : automixActiveDeckRef.current;
    const toDeck: 'A' | 'B' = fromDeck === 'A' ? 'B' : 'A';
    void startAutomixTransition(fromDeck, toDeck, { fastFailover: true });
  }, [state.automixNextNonce, currentView, startAutomixTransition]);

  const executeBeatMixToDeck = useCallback(
    (toDeck: 'A' | 'B') => {
      const fromDeck: 'A' | 'B' = toDeck === 'A' ? 'B' : 'A';
      if (isAutomixRef.current && !automixTransitioningRef.current) {
        void startAutomixTransition(fromDeck, toDeck, { fastFailover: false });
        return;
      }

      const s = stateRef.current;
      const targetState = toDeck === 'A' ? s.deckA : s.deckB;
      const otherState = fromDeck === 'A' ? s.deckA : s.deckB;
      if (targetState.track && !targetState.isPlaying) {
        if (otherState.track && otherState.isPlaying) {
          // Real DJ Beat-1 launch: lock incoming deck speed + seek to aligned Beat 1 before starting playback
          dispatch({ type: 'SYNC_DECK_BEAT', deck: toDeck, targetDeck: fromDeck });
        }
        dispatch({ type: 'PLAY_DECK', deck: toDeck });
        dispatch({ type: 'ADD_TO_HISTORY', track: targetState.track, deck: toDeck });
      }
      dispatch({ type: 'SET_ACTIVE_DECK', deck: toDeck });

      const targetCross = toDeck === 'A' ? -100 : 100;
      if (crossfadeAnimationRef.current) {
        cancelAnimationFrame(crossfadeAnimationRef.current);
      }
      const startValue = stateRef.current.crossfader;
      const distance = targetCross - startValue;
      const startTime = performance.now();
      const durationMs = 3200;

      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
        const currentValue = Math.round(startValue + distance * eased);
        dispatch({ type: 'SET_CROSSFADER', position: currentValue });
        if (progress < 1) {
          crossfadeAnimationRef.current = requestAnimationFrame(step);
        } else {
          crossfadeAnimationRef.current = null;
        }
      };

      crossfadeAnimationRef.current = requestAnimationFrame(step);
    },
    [dispatch, startAutomixTransition]
  );

  // Execute direct beat-sync mix triggered from either console or mobile remote
  useEffect(() => {
    if (currentView !== 'console') return;
    const nonce = state.beatMixNonce || 0;
    if (nonce <= lastBeatMixNonceRef.current) return;
    lastBeatMixNonceRef.current = nonce;
    const targetDeck: 'A' | 'B' = state.beatMixTargetDeck === 'A' ? 'A' : 'B';
    executeBeatMixToDeck(targetDeck);
  }, [state.beatMixNonce, state.beatMixTargetDeck, currentView, executeBeatMixToDeck]);

  useEffect(() => {
    if (!isAutomixActive) return;

    const timer = window.setInterval(() => {
      if (!isAutomixRef.current || automixTransitioningRef.current) return;

      const s = stateRef.current;

      // Clear single-shot trigger markers for decks whose track changed or stopped cleanly at 0
      (['A', 'B'] as const).forEach((d) => {
        const ds = d === 'A' ? s.deckA : s.deckB;
        const sig = ds.track ? `${d}:${ds.track.id}:${getTrackKey(ds.track)}` : '';
        const prevSig = automixLastTriggeredKeyRef.current[d];
        if (prevSig && (prevSig !== sig || (!ds.isPlaying && (ds.currentTime || 0) < 0.5))) {
          automixTriggeredTrackKeysRef.current.delete(prevSig);
          automixLastTriggeredKeyRef.current[d] = '';
        }
      });

      const aPlaying = s.deckA.isPlaying && Boolean(s.deckA.track);
      const bPlaying = s.deckB.isPlaying && Boolean(s.deckB.track);

      if (aPlaying || bPlaying) {
        const primary: 'A' | 'B' =
          aPlaying && !bPlaying ? 'A' : !aPlaying && bPlaying ? 'B' : s.crossfader > 0 ? 'B' : 'A';
        const secondary: 'A' | 'B' = primary === 'A' ? 'B' : 'A';
        automixActiveDeckRef.current = primary;

        const primaryDeck = primary === 'A' ? s.deckA : s.deckB;

        const cur = primaryDeck.currentTime || 0;
        const dur = primaryDeck.duration || primaryDeck.track?.duration || 0;

        if (cur > 2) {
          automixConsecutiveErrorsRef.current = 0;
        }

        automixLastPlayedPosRef.current = { deck: primary, time: cur, dur };

        if (!doesDeckHoldFreshNextTrack(secondary, primaryDeck.track) && !automixFetchPromiseRef.current) {
          void ensureInactiveDeckPreloaded(secondary, primaryDeck.track);
        } else if (automixRelatedPoolRef.current.length < 5 && !automixFetchPromiseRef.current) {
          // Proactively top up the singer's dynamic queue before it runs dry
          void fetchRelatedAutomixTracks(primaryDeck.track);
        }

        const remaining = dur - cur;
        const shouldCrossfadeSoon =
          (dur > 5 && cur >= 2 && remaining <= 5) ||
          (dur > 2 && dur <= 5 && cur >= 0.8 && remaining <= 1.5);

        if (shouldCrossfadeSoon && primaryDeck.track) {
          const triggerSig = `${primary}:${primaryDeck.track.id}:${getTrackKey(primaryDeck.track)}`;
          const now = Date.now();
          const alreadyTriggered = automixTriggeredTrackKeysRef.current.has(triggerSig);
          const inCooldown = now - automixLastTransitionAtRef.current < 3000;

          if (!alreadyTriggered && !inCooldown) {
            automixTriggeredTrackKeysRef.current.add(triggerSig);
            automixLastTriggeredKeyRef.current[primary] = triggerSig;
            void startAutomixTransition(primary, secondary);
          }
        }
      } else {
        // Check if active deck ended naturally (STOP_DECK resets currentTime to 0)
        const prev = automixLastPlayedPosRef.current;
        const prevDeckState = prev.deck === 'A' ? s.deckA : s.deckB;
        if (
          (prev.time > 1.5 && prevDeckState.currentTime === 0 && !prevDeckState.isPlaying) ||
          (prevDeckState.currentTime === 0 &&
            !prevDeckState.isPlaying &&
            prevDeckState.track &&
            isTrackAlreadyPlayed(prevDeckState.track))
        ) {
          const nextDeck: 'A' | 'B' = prev.deck === 'A' ? 'B' : 'A';
          void startAutomixTransition(prev.deck, nextDeck, { fastFailover: true });
        } else if (!s.deckA.track && !s.deckB.track && !automixFetchPromiseRef.current) {
          const firstTrack = pickNextAutomixTrack(undefined, null, { preferRelatedPool: true });
          if (firstTrack) {
            automixActiveDeckRef.current = 'A';
            automixProgrammaticKeysRef.current.A = getTrackKey(firstTrack);
            dispatch({ type: 'LOAD_TRACK', deck: 'A', track: firstTrack });
            recordSessionPlayedTrack(firstTrack);
            dispatch({ type: 'ADD_TO_HISTORY', track: firstTrack, deck: 'A' });
            animateCrossfaderProgrammatic(-100, 500, undefined, 'automix');
            window.setTimeout(() => {
              if (!isAutomixRef.current) return;
              dispatch({ type: 'PLAY_DECK', deck: 'A' });
              dispatch({ type: 'SET_ACTIVE_DECK', deck: 'A' });
              void ensureInactiveDeckPreloaded('B', firstTrack);
            }, 220);
          } else {
            void fetchRelatedAutomixTracks(null);
          }
        }
      }
    }, 350);

    return () => {
      window.clearInterval(timer);
    };
  }, [
    animateCrossfaderProgrammatic,
    dispatch,
    doesDeckHoldFreshNextTrack,
    ensureInactiveDeckPreloaded,
    fetchRelatedAutomixTracks,
    getTrackKey,
    isAutomixActive,
    isTrackAlreadyPlayed,
    pickNextAutomixTrack,
    recordSessionPlayedTrack,
    startAutomixTransition,
  ]);

  useEffect(() => {
    return () => {
      if (crossfadeIntervalRef.current !== null) {
        window.clearInterval(crossfadeIntervalRef.current);
      }
      if (automixPreloadTimerRef.current !== null) {
        window.clearTimeout(automixPreloadTimerRef.current);
      }
      if (automixTransitionTimerRef.current !== null) {
        window.clearTimeout(automixTransitionTimerRef.current);
      }
      if (automixNoticeTimerRef.current !== null) {
        window.clearTimeout(automixNoticeTimerRef.current);
      }
    };
  }, []);

  // Crossfader manual transition helper (cancels Automix immediately, leaves Autoplay independent)
  const animateCrossfaderTo = (targetValue: number, durationMs: number = 2000) => {
    if (isAutomixRef.current) {
      stopAutomix();
    } else {
      programmaticFadeModeRef.current = null;
      if (crossfadeAnimationRef.current) {
        cancelAnimationFrame(crossfadeAnimationRef.current);
        crossfadeAnimationRef.current = null;
      }
      if (crossfadeIntervalRef.current !== null) {
        window.clearInterval(crossfadeIntervalRef.current);
        crossfadeIntervalRef.current = null;
      }
    }

    const startValue = stateRef.current.crossfader;
    const distance = targetValue - startValue;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Smooth easeInOutQuad curve
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
      const currentValue = Math.round(startValue + distance * eased);

      dispatch({ type: 'SET_CROSSFADER', position: currentValue });

      if (progress < 1) {
        crossfadeAnimationRef.current = requestAnimationFrame(step);
      } else {
        crossfadeAnimationRef.current = null;
      }
    };

    crossfadeAnimationRef.current = requestAnimationFrame(step);
  };

  const focusUnifiedSearch = () => {
    const input = document.getElementById('unified-search-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleOpenLocalForDeck = (deck: DeckId) => {
    setTargetDeckForSearch(deck);
    const input = document.getElementById('input-local-panel-filter') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleOpenYouTubeForDeck = (deck: DeckId) => {
    setTargetDeckForSearch(deck);
    focusUnifiedSearch();
  };

  // If currently in mobile remote mode
  if (currentView === 'remote') {
    return (
      <RemoteControlView
        state={state}
        customTracks={customTracks}
        onAddCustomTracks={(tracks) => setCustomTracks((prev) => [...tracks, ...prev])}
      />
    );
  }

  // If currently in 2da pantalla / stage mode
  if (currentView === 'stage') {
    return (
      <StageDisplayView
        state={state}
        onExitStage={() => handleViewChange('console')}
        onSwitchToRemote={() => handleViewChange('remote')}
        onSelectDeck={(deck) => dispatch({ type: 'SET_ACTIVE_DECK', deck })}
        onToggleSecondScreen={() => dispatch({ type: 'TOGGLE_SECOND_SCREEN' })}
      />
    );
  }

  const resolveActiveProjectionDeck = (): DeckId => {
    const channelMode: ChannelMode = state.channelMode || 2;
    const deckC = state.deckC || createInitialDeckState();
    const deckD = state.deckD || createInitialDeckState();
    if (channelMode === 4 && deckD.isPlaying && !state.deckA.isPlaying && !state.deckB.isPlaying && !deckC.isPlaying) {
      return 'D';
    }
    if (channelMode >= 3 && deckC.isPlaying && !state.deckA.isPlaying && !state.deckB.isPlaying && !deckD.isPlaying) {
      return 'C';
    }
    let targetDeck: DeckId = state.activeDeck || 'A';
    if (state.deckA.isPlaying && !state.deckB.isPlaying) {
      targetDeck = 'A';
    } else if (state.deckB.isPlaying && !state.deckA.isPlaying) {
      targetDeck = 'B';
    } else if (state.deckA.isPlaying && state.deckB.isPlaying) {
      if (state.crossfader > 15) targetDeck = 'B';
      else if (state.crossfader < -15) targetDeck = 'A';
    } else {
      const targetState = state[getDeckKeyName(targetDeck)];
      if (!targetState?.track) {
        if (state.deckA.track) targetDeck = 'A';
        else if (state.deckB.track) targetDeck = 'B';
        else if (channelMode >= 3 && deckC.track) targetDeck = 'C';
        else if (channelMode === 4 && deckD.track) targetDeck = 'D';
      }
    }
    return targetDeck;
  };

  const openCleanProjectionWindow = (targetDeck: DeckId) => {
    dispatch({ type: 'SET_SECOND_SCREEN', enabled: true, deck: targetDeck });

    const params = new URLSearchParams();
    params.set('mode', 'stage');
    params.set('clean', '1');
    params.set('deck', targetDeck);
    params.set('muted', 'true');

    const stageUrl = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    const existingWin = tvProjectionWindowRef.current;
    const liveSnapshot = buildLiveProjectionSnapshot(targetDeck, true);
    void ensureSnapshotBlobUrlsAlive(liveSnapshot);

    if (existingWin && !existingWin.closed) {
      syncManager.broadcastSnapshot(liveSnapshot);
      pushStageProjection(existingWin, liveSnapshot, { forceResync: true, immediate: true });
      lastPushedStageBlobKeyRef.current = '';
      void proactivelyPushActiveBlobsToStage(existingWin, liveSnapshot);
      try {
        existingWin.focus();
      } catch {}
      return;
    }

    let openedWin = window.open(
      stageUrl,
      'dlmix_pro_tv_projection',
      'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no'
    );
    if (!openedWin) {
      openedWin = window.open(stageUrl, '_blank');
    }
    if (openedWin) {
      lastPushedStageBlobKeyRef.current = '';
      tvProjectionWindowRef.current = openedWin;
      syncManager.broadcastSnapshot(liveSnapshot);
      [150, 450, 1000].forEach((delayMs) => {
        window.setTimeout(() => {
          if (!openedWin || openedWin.closed) return;
          const freshSnapshot = buildLiveProjectionSnapshot(targetDeck, true);
          syncManager.broadcastSnapshot(freshSnapshot);
          pushStageProjection(openedWin, freshSnapshot, { forceResync: delayMs <= 450, immediate: true });
          if (delayMs >= 450) {
            lastPushedStageBlobKeyRef.current = '';
            void proactivelyPushActiveBlobsToStage(openedWin, freshSnapshot);
          }
        }, delayMs);
      });
      try {
        openedWin.focus();
      } catch {}
    }
  };

  const handleSendActiveToTV = () => {
    const targetDeck = resolveActiveProjectionDeck();
    openCleanProjectionWindow(targetDeck);
  };

  const channelMode: ChannelMode = state.channelMode || 2;
  const deckCState = state.deckC || createInitialDeckState();
  const deckDState = state.deckD || createInitialDeckState();
  const headphoneVolume = state.headphoneVolume ?? 85;
  const headphoneMix = state.headphoneMix ?? 50;
  const micEnabled = Boolean(state.micEnabled);
  const micVolume = state.micVolume ?? 80;
  const showPerformancePads = state.showPerformancePads !== false;

  // Decoupled live microphone audio routing (console only, zero effect on deck volumes/faders)
  useEffect(() => {
    if (currentView !== 'console') return;
    let cancelled = false;
    void setLiveMicrophoneState(micEnabled, micVolume).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setMicError(res.error || 'No se pudo activar el micrófono.');
        if (micEnabled) {
          setState((prev) => ({ ...prev, micEnabled: false }));
        }
      } else {
        setMicError(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentView, micEnabled, micVolume]);

  useEffect(() => {
    return () => {
      void setLiveMicrophoneState(false, 0);
    };
  }, []);

  const renderDeckPlayer = (deckId: DeckId) => {
    const dk = getDeckKeyName(deckId);
    const ds = state[dk] || createInitialDeckState();
    return (
      <DeckPlayer
        key={deckId}
        deckId={deckId}
        deckState={ds}
        masterVolume={state.masterVolume}
        crossfader={state.crossfader}
        headphoneVolume={headphoneVolume}
        headphoneMix={headphoneMix}
        headphoneSinkId={headphoneSinkId}
        showPerformancePads={showPerformancePads}
        onPlay={() => {
          dispatch({ type: 'PLAY_DECK', deck: deckId });
          if (ds.track) {
            dispatch({ type: 'ADD_TO_HISTORY', track: ds.track, deck: deckId });
          }
        }}
        onPause={() => dispatch({ type: 'PAUSE_DECK', deck: deckId })}
        onStop={() => dispatch({ type: 'STOP_DECK', deck: deckId })}
        onSeek={(time) => dispatch({ type: 'SEEK_DECK', deck: deckId, time })}
        onTimeUpdate={(d, time, dur) => dispatch({ type: 'SYNC_TIME', deck: d, currentTime: time, duration: dur })}
        onVolumeChange={(vol) => dispatch({ type: 'SET_DECK_VOLUME', deck: deckId, volume: vol })}
        onPitchChange={(pitch) => dispatch({ type: 'SET_PITCH', deck: deckId, pitch })}
        onSpeedChange={(speed) => dispatch({ type: 'SET_SPEED', deck: deckId, speed })}
        onVocalModeChange={(mode) => dispatch({ type: 'SET_DECK_VOCAL_MODE', deck: deckId, vocalMode: mode })}
        onSetMainCue={(time) => dispatch({ type: 'SET_DECK_MAIN_CUE', deck: deckId, time })}
        onSetHotCue={(padIndex, time) => dispatch({ type: 'SET_DECK_HOT_CUE', deck: deckId, padIndex, time })}
        onClearHotCue={(padIndex) => dispatch({ type: 'CLEAR_DECK_HOT_CUE', deck: deckId, padIndex })}
        onOpenSearch={() => handleOpenLocalForDeck(deckId)}
        onOpenYouTube={() => handleOpenYouTubeForDeck(deckId)}
        isAutomixActive={isAutomixActive}
        isAutoplayActive={isAutoplayActive}
        onTrackEnded={(d) => void handleDeckTrackEnded(d)}
        onDropTrack={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: deckId, track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: deckId });
        }}
        onDropFiles={(files) => {
          const imported = buildLocalTracksFromFiles(files);
          if (imported.length === 0) return;
          setCustomTracks((prev) => [...imported, ...prev]);
          dispatch({ type: 'LOAD_TRACK', deck: deckId, track: imported[0] });
          dispatch({ type: 'ADD_TO_HISTORY', track: imported[0], deck: deckId });
        }}
        onLocalMediaUrlResolved={handleLocalMediaUrlResolved}
        onVideoVisualReady={handleDeckVideoVisualReady}
        canSyncBeat={
          deckId === 'A' || deckId === 'B'
            ? Boolean(state.deckA.track && state.deckB.track)
            : Boolean(ds.track && (state.deckA.track || state.deckB.track))
        }
        isBeatSynced={
          deckId === 'A' || deckId === 'B'
            ? areDecksBeatAligned(state.deckA, state.deckB)
            : false
        }
        onSyncBeat={() => {
          if (deckId === 'A') {
            dispatch({ type: 'SYNC_DECK_BEAT', deck: 'A', targetDeck: 'B' });
          } else if (deckId === 'B') {
            dispatch({ type: 'SYNC_DECK_BEAT', deck: 'B', targetDeck: 'A' });
          } else {
            const refDeck = state.deckA.isPlaying || !state.deckB.track ? state.deckA : state.deckB;
            if (refDeck.track) {
              const ratio = getEffectiveBpm(refDeck) / Math.max(50, getNativeBpm(ds));
              const clampedSpeed = Math.max(0.72, Math.min(1.38, Math.round(ratio * 1000) / 1000));
              dispatch({ type: 'SET_SPEED', deck: deckId, speed: clampedSpeed });
            }
          }
        }}
        onPlaybackError={
          deckId === 'A' || deckId === 'B'
            ? (d, code, trk) => handleDeckPlaybackError(d === 'B' ? 'B' : 'A', code, trk)
            : undefined
        }
      />
    );
  };

  return (
    <div
      id="karaoke-pro-app"
      className={`min-h-screen ${
        channelMode === 2 ? 'lg:h-screen lg:max-h-screen lg:overflow-hidden' : 'lg:overflow-y-auto'
      } bg-[#0A0B0E] text-slate-300 flex flex-col selection:bg-cyan-500 selection:text-black font-sans`}
    >
      {/* App Header */}
      <Header
        state={state}
        onViewChange={handleViewChange}
        onOpenQR={() => setIsQRModalOpen(true)}
        onOpenSendToTV={handleSendActiveToTV}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleToggleConsoleFullscreen}
        channelMode={channelMode}
        onChannelModeChange={(mode) => dispatch({ type: 'SET_CHANNEL_MODE', channelMode: mode })}
        headphoneVolume={headphoneVolume}
        onHeadphoneVolumeChange={(vol) => dispatch({ type: 'SET_HEADPHONE_VOLUME', volume: vol })}
        headphoneMix={headphoneMix}
        onHeadphoneMixChange={(mix) => dispatch({ type: 'SET_HEADPHONE_MIX', mix })}
        onToggleHeadphoneCue={(deck) => dispatch({ type: 'SET_DECK_HEADPHONE_CUE', deck })}
        showPerformancePads={showPerformancePads}
        onToggleShowPerformancePads={() =>
          dispatch({ type: 'SET_SHOW_PERFORMANCE_PADS', enabled: !showPerformancePads })
        }
        headphoneSinkId={headphoneSinkId}
        onHeadphoneSinkIdChange={setHeadphoneSinkId}
      />

      {/* Main DJ Karaoke Console Workspace */}
      <main className="flex-1 lg:min-h-0 w-full px-2.5 sm:px-4 pt-1 pb-1.5 flex flex-col gap-1.5">
        {/* DJ Booth Row: Deck A (+ C) | Central Mixer Column | Deck B (+ D) */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_278px_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_316px_minmax(0,1fr)] gap-2 sm:gap-2.5 items-start lg:items-stretch lg:shrink-0">
          {/* Left Column: Deck A and (in 3CH/4CH mode) Deck C */}
          <div className="flex flex-col gap-2 min-w-0">
            {renderDeckPlayer('A')}
            {channelMode >= 3 && renderDeckPlayer('C')}
          </div>

          {/* Center DJ Column: MIXER CABINA */}
          <div className="flex flex-col min-h-0 lg:h-full">
            <CrossfaderSection
              crossfader={state.crossfader}
              channelMode={channelMode}
              masterVolume={state.masterVolume}
              deckAVolume={state.deckA.volume}
              deckBVolume={state.deckB.volume}
              deckCVolume={deckCState.volume}
              deckDVolume={deckDState.volume}
              deckAIsPlaying={state.deckA.isPlaying}
              deckBIsPlaying={state.deckB.isPlaying}
              deckCIsPlaying={deckCState.isPlaying}
              deckDIsPlaying={deckDState.isPlaying}
              deckAHeadphoneCue={Boolean(state.deckA.headphoneCue)}
              deckBHeadphoneCue={Boolean(state.deckB.headphoneCue)}
              deckCHeadphoneCue={Boolean(deckCState.headphoneCue)}
              deckDHeadphoneCue={Boolean(deckDState.headphoneCue)}
              isAutomixActive={isAutomixActive}
              isAutoplayActive={isAutoplayActive}
              isAutomixTransitioning={isAutomixTransitioning}
              automixNotice={automixNotice}
              isBeatAligned={areDecksBeatAligned(state.deckA, state.deckB)}
              onToggleAutomix={handleToggleAutomix}
              onToggleAutoplay={handleToggleAutoplay}
              onCrossfaderChange={(val) => {
                if (isAutomixRef.current) {
                  stopAutomix();
                } else {
                  programmaticFadeModeRef.current = null;
                  if (crossfadeAnimationRef.current) {
                    cancelAnimationFrame(crossfadeAnimationRef.current);
                    crossfadeAnimationRef.current = null;
                  }
                  if (crossfadeIntervalRef.current !== null) {
                    window.clearInterval(crossfadeIntervalRef.current);
                    crossfadeIntervalRef.current = null;
                  }
                }
                dispatch({ type: 'SET_CROSSFADER', position: val });
              }}
              onMasterVolumeChange={(val) => dispatch({ type: 'SET_MASTER_VOLUME', volume: val })}
              onDeckAVolumeChange={(vol) => dispatch({ type: 'SET_DECK_VOLUME', deck: 'A', volume: vol })}
              onDeckBVolumeChange={(vol) => dispatch({ type: 'SET_DECK_VOLUME', deck: 'B', volume: vol })}
              onDeckCVolumeChange={(vol) => dispatch({ type: 'SET_DECK_VOLUME', deck: 'C', volume: vol })}
              onDeckDVolumeChange={(vol) => dispatch({ type: 'SET_DECK_VOLUME', deck: 'D', volume: vol })}
              onToggleHeadphoneCue={(deck) => dispatch({ type: 'SET_DECK_HEADPHONE_CUE', deck })}
              onAutoFadeToA={() => animateCrossfaderTo(-100)}
              onAutoFadeToB={() => animateCrossfaderTo(100)}
              onCenterCrossfader={() => animateCrossfaderTo(0)}
            />
          </div>

          {/* Right Column: Deck B and (in 4CH mode) Deck D */}
          <div className="flex flex-col gap-2.5 min-w-0">
            {renderDeckPlayer('B')}
            {channelMode === 4 && renderDeckPlayer('D')}
          </div>
        </div>

        {/* Bottom Compact 3-Column Equal-Width DJ Library Workspace: Local Explorer | YouTube Search & Table | Queue Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 sm:gap-3 items-stretch lg:flex-1 lg:min-h-0">
          {/* Left: Compact Local Files & Folders Explorer */}
          <LocalBrowserPanel
            customTracks={customTracks}
            onAddCustomTracks={(tracks) => setCustomTracks((prev) => [...tracks, ...prev])}
            onRemoveCustomTrack={(trackId) =>
              setCustomTracks((prev) => prev.filter((t) => t.id !== trackId))
            }
            channelMode={channelMode}
            deckATrack={state.deckA.track}
            deckBTrack={state.deckB.track}
            deckAPlaying={state.deckA.isPlaying}
            deckBPlaying={state.deckB.isPlaying}
            onLoadDeckA={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
            }}
            onLoadDeckB={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
            }}
            onLoadDeckC={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
            }}
            onLoadDeckD={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
            }}
            onAddToQueue={(track) => {
              const uniqueTrack = state.queue.some((q) => q.id === track.id)
                ? { ...track, id: `${track.id}-q-${Date.now()}` }
                : track;
              dispatch({ type: 'ADD_QUEUE', track: uniqueTrack });
            }}
          />

          {/* Center: Compact YouTube Search Bar & Results Table */}
          <UnifiedSearchBar
            channelMode={channelMode}
            deckATrack={state.deckA.track}
            deckBTrack={state.deckB.track}
            deckAPlaying={state.deckA.isPlaying}
            deckBPlaying={state.deckB.isPlaying}
            activeGenre={
              (state.activeDeck === 'B'
                ? state.deckB.track?.genre
                : state.activeDeck === 'C'
                ? state.deckC?.track?.genre
                : state.activeDeck === 'D'
                ? state.deckD?.track?.genre
                : state.deckA.track?.genre) ||
              state.deckA.track?.genre ||
              state.deckB.track?.genre ||
              automixActiveGenreRef.current ||
              ''
            }
            onLoadDeckA={(track) => {
              const k = getTrackKey(track);
              if (k) removedResultKeysRef.current.delete(k);
              dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
            }}
            onLoadDeckB={(track) => {
              const k = getTrackKey(track);
              if (k) removedResultKeysRef.current.delete(k);
              dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
            }}
            onLoadDeckC={(track) => {
              const k = getTrackKey(track);
              if (k) removedResultKeysRef.current.delete(k);
              dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
            }}
            onLoadDeckD={(track) => {
              const k = getTrackKey(track);
              if (k) removedResultKeysRef.current.delete(k);
              dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
            }}
            onAddToQueue={(track) => {
              const k = getTrackKey(track);
              if (k) removedResultKeysRef.current.delete(k);
              const uniqueTrack = state.queue.some((q) => q.id === track.id)
                ? { ...track, id: `${track.id}-q-${Date.now()}` }
                : track;
              dispatch({ type: 'ADD_QUEUE', track: uniqueTrack });
            }}
            customTracks={customTracks}
            onAddCustomTracks={(tracks) => setCustomTracks((prev) => [...tracks, ...prev])}
            onSearchModeChange={(mode) => dispatch({ type: 'SET_YOUTUBE_SEARCH_MODE', mode })}
            onClearAllHistory={() => dispatch({ type: 'CLEAR_HISTORY' })}
            onAvailableResultsChange={(tracks) => {
              availableResultsRef.current = tracks;
            }}
            onRemoveResultTrack={(track) => {
              const k = getTrackKey(track);
              if (k) {
                removedResultKeysRef.current.add(k);
              }
              const matchesRemoved = (candidate: Track) => {
                const ck = getTrackKey(candidate);
                if (k && ck && ck === k) return true;
                if (track.videoId && candidate.videoId === track.videoId) return true;
                return Boolean(track.id && candidate.id === track.id);
              };
              availableResultsRef.current = availableResultsRef.current.filter(
                (t) => !matchesRemoved(t)
              );
              automixOrderedListRef.current = automixOrderedListRef.current.filter(
                (t) => !matchesRemoved(t)
              );
              automixRelatedPoolRef.current = automixRelatedPoolRef.current.filter(
                (t) => !matchesRemoved(t)
              );
            }}
          />

          {/* Right: Compact Waiting Queue & History Sidebar */}
          <QueueList
            queue={state.queue}
            history={state.history}
            channelMode={channelMode}
            deckATrack={state.deckA.track}
            deckBTrack={state.deckB.track}
            deckAPlaying={state.deckA.isPlaying}
            deckBPlaying={state.deckB.isPlaying}
            onPlayNextA={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
              dispatch({ type: 'REMOVE_QUEUE', trackId: track.id });
            }}
            onPlayNextB={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
              dispatch({ type: 'REMOVE_QUEUE', trackId: track.id });
            }}
            onPlayNextC={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
              dispatch({ type: 'REMOVE_QUEUE', trackId: track.id });
            }}
            onPlayNextD={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
              dispatch({ type: 'REMOVE_QUEUE', trackId: track.id });
            }}
            onRemove={(trackId) => dispatch({ type: 'REMOVE_QUEUE', trackId })}
            onMove={(from, to) => dispatch({ type: 'MOVE_QUEUE', fromIndex: from, toIndex: to })}
            onOpenLocal={() => {
              setTargetDeckForSearch('queue');
              setIsLocalModalOpen(true);
            }}
            onOpenYouTube={() => {
              setTargetDeckForSearch('queue');
              setIsYouTubeModalOpen(true);
            }}
            onOpenHistoryModal={() => setIsHistoryModalOpen(true)}
            onClearHistory={() => {
              dispatch({ type: 'CLEAR_HISTORY' });
              try {
                localStorage.removeItem(HISTORY_STORAGE_KEY);
              } catch (e) {}
            }}
            onLoadDeckA={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
            }}
            onLoadDeckB={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
            }}
            onLoadDeckC={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
            }}
            onLoadDeckD={(track) => {
              dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
              dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
            }}
            onAddToQueue={(track) => {
              const uniqueTrack = state.queue.some((q) => q.id === track.id)
                ? { ...track, id: `${track.id}-q-${Date.now()}` }
                : track;
              dispatch({ type: 'ADD_QUEUE', track: uniqueTrack });
            }}
            onRemoveFromHistory={(trackId, playedAt) => {
              dispatch({ type: 'REMOVE_FROM_HISTORY', trackId, playedAt });
            }}
          />
        </div>
      </main>

      {/* Elegant Dark Footer status bar anchored cleanly at bottom */}
      <footer
        id="console-footer"
        className="shrink-0 w-full min-h-7 bg-[#0D0E12] border-t border-white/5 px-3 sm:px-4 py-1 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500"
      >
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
            {tr('MOTOR DE CONSOLA ESTABLE', 'SYSTEM ENGINE STABLE')}
          </span>
          <span className="hidden md:inline border-l border-white/10 pl-3">
            {tr('SALIDA: HDMI 1 (1920x1080)', 'OUTPUT: HDMI 1 (1920x1080)')}
          </span>
        </div>

        <nav
          aria-label={tr('Ajustes y enlaces legales', 'Settings and legal links')}
          className="flex flex-wrap items-center gap-3 sm:gap-4 text-[10px] font-sans text-slate-400"
        >
          <button
            id="footer-btn-settings"
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            className="hover:text-cyan-300 transition-colors cursor-pointer"
          >
            {tr('Ajustes', 'Settings')}
          </button>
          <span className="text-white/15" aria-hidden="true">•</span>
          <button
            id="footer-btn-terms"
            type="button"
            onClick={() => {
              setLegalModalTab('terms');
              setIsLegalModalOpen(true);
            }}
            className="hover:text-cyan-300 transition-colors cursor-pointer"
          >
            {tr('Términos y Condiciones', 'Terms & Conditions')}
          </button>
          <span className="text-white/15" aria-hidden="true">•</span>
          <button
            id="footer-btn-privacy"
            type="button"
            onClick={() => {
              setLegalModalTab('privacy');
              setIsLegalModalOpen(true);
            }}
            className="hover:text-cyan-300 transition-colors cursor-pointer"
          >
            {tr('Política de Privacidad', 'Privacy Policy')}
          </button>
          <span className="hidden lg:inline font-mono text-[9.5px] text-slate-500 border-l border-white/10 pl-3 uppercase tracking-wider">
            {tr('Latencia: 12ms', 'Latency: 12ms')}
          </span>
        </nav>
      </footer>

      {/* QR Remote Modal */}
      <QRModal isOpen={isQRModalOpen} onClose={() => setIsQRModalOpen(false)} />

      {/* History Modal */}
      <HistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
        history={state.history || []}
        channelMode={channelMode}
        deckATrack={state.deckA.track}
        deckBTrack={state.deckB.track}
        deckAPlaying={state.deckA.isPlaying}
        deckBPlaying={state.deckB.isPlaying}
        onLoadDeckA={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
        }}
        onLoadDeckB={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
        }}
        onLoadDeckC={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
        }}
        onLoadDeckD={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
        }}
        onAddToQueue={(track) => dispatch({ type: 'ADD_QUEUE', track })}
        onClearHistory={() => {
          dispatch({ type: 'CLEAR_HISTORY' });
          try {
            localStorage.removeItem('karaoke_song_history');
          } catch (e) {}
        }}
        onRemoveFromHistory={(trackId, playedAt) => {
          dispatch({ type: 'REMOVE_FROM_HISTORY', trackId, playedAt });
        }}
      />

      {/* Local Video Karaoke Search Modal */}
      <LocalSearchModal
        isOpen={isLocalModalOpen}
        onClose={() => setIsLocalModalOpen(false)}
        channelMode={channelMode}
        deckATrack={state.deckA.track}
        deckBTrack={state.deckB.track}
        deckAPlaying={state.deckA.isPlaying}
        deckBPlaying={state.deckB.isPlaying}
        onLoadDeckA={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
        }}
        onLoadDeckB={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
        }}
        onLoadDeckC={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
        }}
        onLoadDeckD={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
        }}
        onAddToQueue={(track) => dispatch({ type: 'ADD_QUEUE', track })}
        customTracks={customTracks}
        onAddCustomTracks={(tracks) => setCustomTracks((prev) => [...tracks, ...prev])}
      />

      {/* YouTube Karaoke Search Modal */}
      <YouTubeSearchModal
        isOpen={isYouTubeModalOpen}
        onClose={() => setIsYouTubeModalOpen(false)}
        channelMode={channelMode}
        deckATrack={state.deckA.track}
        deckBTrack={state.deckB.track}
        deckAPlaying={state.deckA.isPlaying}
        deckBPlaying={state.deckB.isPlaying}
        activeGenre={
          (state.activeDeck === 'B'
            ? state.deckB.track?.genre
            : state.activeDeck === 'C'
            ? state.deckC?.track?.genre
            : state.activeDeck === 'D'
            ? state.deckD?.track?.genre
            : state.deckA.track?.genre) ||
          state.deckA.track?.genre ||
          state.deckB.track?.genre ||
          automixActiveGenreRef.current ||
          ''
        }
        onLoadDeckA={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'A', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'A' });
        }}
        onLoadDeckB={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'B', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'B' });
        }}
        onLoadDeckC={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'C', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'C' });
        }}
        onLoadDeckD={(track) => {
          dispatch({ type: 'LOAD_TRACK', deck: 'D', track });
          dispatch({ type: 'ADD_TO_HISTORY', track, deck: 'D' });
        }}
        onAddToQueue={(track) => dispatch({ type: 'ADD_QUEUE', track })}
        onSearchModeChange={(mode) => dispatch({ type: 'SET_YOUTUBE_SEARCH_MODE', mode })}
        onClearAllHistory={() => dispatch({ type: 'CLEAR_HISTORY' })}
      />

      {/* Settings & Persistence Modal */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        state={state}
        customTracks={customTracks}
        currentView={currentView}
        onViewChange={handleViewChange}
        onRestoreState={(restoredState, restoredTracks) => {
          setState((prev) => ({
            ...prev,
            ...restoredState,
            deckA: restoredState.deckA ? { ...prev.deckA, ...restoredState.deckA } : prev.deckA,
            deckB: restoredState.deckB ? { ...prev.deckB, ...restoredState.deckB } : prev.deckB,
            deckC: restoredState.deckC ? { ...(prev.deckC || createInitialDeckState()), ...restoredState.deckC } : prev.deckC,
            deckD: restoredState.deckD ? { ...(prev.deckD || createInitialDeckState()), ...restoredState.deckD } : prev.deckD,
          }));
          if (restoredTracks) {
            setCustomTracks(restoredTracks);
          }
          dispatch({ type: 'RESTORE_FULL_STATE', state: restoredState });
        }}
        onResetDefaults={() => {
          setState(DEFAULT_STATE);
          setCustomTracks([]);
          dispatch({ type: 'RESTORE_FULL_STATE', state: DEFAULT_STATE });
        }}
      />

      {/* Terms & Privacy Modal */}
      <LegalModal
        isOpen={isLegalModalOpen}
        initialTab={legalModalTab}
        onClose={() => setIsLegalModalOpen(false)}
      />
    </div>
  );
}
