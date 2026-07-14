export const STORAGE_KEY = "local-music-player-state-v4";
export const PREVIOUS_STORAGE_KEY = "local-music-player-state-v3";
export const LEGACY_STORAGE_KEY = "local-music-player-state-v1";
export const STATE_VERSION = 4;

export const DEFAULT_SETTINGS = {
  confirmBeforeRemove: true,
  showQueueByDefault: true,
  compactRows: false,
  sidebarCollapsed: false,
  audioProfile: "balanced",
  qualityMode: "original",
  librarySort: "recent",
  theme: "dark",
  visualizerMode: "bars",
  visualizerSensitivity: 1,
  visualizerSmoothing: 0.78,
  colorTheme: "automatic",
  fixedAccent: "#2983fa",
  transitionMode: "crossfade",
  crossfadeSeconds: 4,
  crossfadeCurve: "equalPower",
  skipTransition: "fade",
  skipFadeMs: 320,
  playPauseFadeMs: 140,
  normalizationMode: "off",
  alwaysOnTop: false,
  launchMiniPlayer: false,
  rememberWindowMode: true,
  reducedEffects: false
};

export function createQueueEntry(trackId, source = "manual") {
  return { id: crypto.randomUUID(), trackId, source, addedAt: new Date().toISOString() };
}

export function migrateState(saved) {
  const value = saved && typeof saved === "object" ? saved : {};
  const queue = (value.queue ?? []).map((entry) =>
    typeof entry === "string" ? createQueueEntry(entry, "migration") : entry
  ).filter((entry) => entry?.id && entry?.trackId);
  const playback = {
    activeTrackId: null,
    position: 0,
    shuffle: false,
    repeat: "off",
    scope: null,
    ...(value.playback ?? {})
  };
  const listeningEvents = value.listeningEvents ?? (value.history ?? []).map((trackId, index) => ({ id: `legacy-${index}-${trackId}`, trackId, legacy: true, listenedSeconds: 0, reason: "legacy" }));
  return {
    version: STATE_VERSION,
    library: (value.library ?? []).map((track) => ({ availability: "unknown", ...track })),
    playlists: value.playlists ?? [{ id: crypto.randomUUID(), name: "Favorites", trackIds: [] }],
    smartPlaylists: value.smartPlaylists ?? [],
    trackOverrides: value.trackOverrides ?? {},
    listeningEvents,
    analysisCache: value.analysisCache ?? {},
    likedTrackIds: value.likedTrackIds ?? [],
    recentlyPlayed: value.recentlyPlayed ?? [],
    history: value.history ?? [],
    queue,
    playback,
    totalListeningSeconds: value.totalListeningSeconds ?? 0,
    indexStats: value.indexStats ?? null,
    volume: value.volume ?? 0.8,
    settings: { ...DEFAULT_SETTINGS, ...(value.settings ?? {}) }
  };
}

export function loadState(storage = localStorage) {
  try {
    const raw = storage.getItem(STORAGE_KEY) ?? storage.getItem(PREVIOUS_STORAGE_KEY) ?? storage.getItem(LEGACY_STORAGE_KEY);
    return migrateState(raw ? JSON.parse(raw) : null);
  } catch {
    return migrateState(null);
  }
}

export function saveState(state, storage = localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...state, version: STATE_VERSION }));
}
