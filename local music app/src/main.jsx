import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Album,
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Clock3,
  Database,
  Disc3,
  FolderPlus,
  Grid2X2,
  Heart,
  ImagePlus,
  Home,
  Library,
  ListPlus,
  ListMusic,
  Music2,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  TimerReset,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X
} from "lucide-react";
import "./styles.css";
import { loadState, saveState } from "./state.js";
import { insertQueue, moveQueue, queueFromTracks, queueTrackId, stableShuffle } from "./queue.js";
import { TitleBar } from "./components/TitleBar.jsx";
import { KitsuneLogo } from "./components/KitsuneLogo.jsx";
import { evaluateRules, findDuplicateGroups, recommendDuplicate, resolveTrack } from "./smartLibrary.js";
import { createListeningEvent, listeningStats } from "./analytics.js";
import { buildKitsuneMixes } from "./mixes.js";

const fallbackArtwork =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'%3E%3Crect width='200' height='200' fill='%23171717'/%3E%3Ccircle cx='100' cy='100' r='70' fill='%23282828'/%3E%3Ccircle cx='100' cy='100' r='22' fill='%231db954'/%3E%3Cpath d='M128 55v67.5a21 21 0 1 1-9-17.2V75l-43 8v49.5a21 21 0 1 1-9-17.2V68z' fill='%23f4f4f4'/%3E%3C/svg%3E";

function normalizeKey(value) {
  return String(value || "").trim().toLowerCase();
}

function getAlbumKey(track) {
  if (track.folderAlbumId) return `folder:${track.folderAlbumId}`;
  return `tags:${normalizeKey(track.album)}:${normalizeKey(track.albumArtist || track.artist)}`;
}

function displayArtists(trackOrAlbum) {
  return trackOrAlbum?.artists?.length ? trackOrAlbum.artists.join(", ") : trackOrAlbum?.artist || "Unknown Artist";
}

function fileUrlFromPath(filePath) {
  if (!filePath) return null;
  const normalized = filePath.replace(/\\/g, "/");
  if (/^[A-Za-z]:\//.test(normalized)) {
    const [drive, ...parts] = normalized.split("/");
    return `file:///${drive}/${parts.map(encodeURIComponent).join("/")}`;
  }
  const withSlash = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://${withSlash.split("/").map((part, index) => index === 0 ? part : encodeURIComponent(part)).join("/")}`;
}

function mediaSourceFor(track) {
  if (!track) return null;
  if (track.path) return fileUrlFromPath(track.path);
  return track.streamUrl;
}

function artworkSourceFor(item) {
  if (!item) return fallbackArtwork;
  if (item.artworkPath) return fileUrlFromPath(item.artworkPath);
  return item.artworkUrl || fallbackArtwork;
}

function buildAlbums(library) {
  const albums = new Map();
  for (const track of library) {
    const key = getAlbumKey(track);
    const existing = albums.get(key);
    if (!existing) {
      albums.set(key, {
        id: key,
        title: track.folderAlbumName || track.album || "Unknown Album",
        artist: track.albumArtist || track.artist || "Unknown Artist",
        artists: track.albumArtists?.length ? track.albumArtists : track.artists?.length ? track.artists : [track.albumArtist || track.artist || "Unknown Artist"],
        artworkUrl: track.artworkUrl,
        dateAdded: track.dateAdded,
        tracks: [track]
      });
    } else {
      existing.tracks.push(track);
      existing.artworkUrl ||= track.artworkUrl;
      if (new Date(track.dateAdded) > new Date(existing.dateAdded)) existing.dateAdded = track.dateAdded;
    }
  }

  return Array.from(albums.values())
    .map((album) => ({
      ...album,
      tracks: album.tracks.sort((a, b) => (a.trackNumber || 9999) - (b.trackNumber || 9999) || a.title.localeCompare(b.title))
    }))
    .sort((a, b) => new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime());
}

function formatDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return "0:00";
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = String(whole % 60).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(mins).padStart(2, "0")}:${secs}`;
  return `${mins}:${secs}`;
}

function formatDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function formatDateTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function sortTracks(tracks, sortBy) {
  const compareText = (left, right) => String(left || "").localeCompare(String(right || ""), undefined, { sensitivity: "base", numeric: true });
  const byTrackNumber = (left, right) => (left.trackNumber || Number.MAX_SAFE_INTEGER) - (right.trackNumber || Number.MAX_SAFE_INTEGER);
  const sorted = [...tracks];

  if (sortBy === "title") return sorted.sort((left, right) => compareText(left.title, right.title));
  if (sortBy === "artist") return sorted.sort((left, right) => compareText(left.artist, right.artist) || compareText(left.title, right.title));
  if (sortBy === "album") return sorted.sort((left, right) => compareText(left.album, right.album) || byTrackNumber(left, right) || compareText(left.title, right.title));
  if (sortBy === "duration") return sorted.sort((left, right) => (right.duration || 0) - (left.duration || 0) || compareText(left.title, right.title));
  return sorted.sort((left, right) => new Date(right.dateAdded || 0).getTime() - new Date(left.dateAdded || 0).getTime());
}

function App() {
  const audioRef = useRef(new Audio());
  const audioSourcesRef = useRef(new WeakSet());
  const crossfadeStartedRef = useRef(false);
  const transitionRef = useRef(0);
  const audioContextRef = useRef(null);
  const audioProfileNodeRef = useRef(null);
  const analyserRef = useRef(null);
  const playbackEventRef = useRef(null);
  const undoRef = useRef(null);
  const searchInputRef = useRef(null);
  const playbackScopeRef = useRef(null);
  const [state, setState] = useState(loadState);
  const [view, setView] = useState("home");
  const [search, setSearch] = useState("");
  const [activeTrackId, setActiveTrackId] = useState(() => loadState().playback.activeTrackId);
  const [isPlaying, setIsPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(() => loadState().playback.shuffle);
  const [repeat, setRepeat] = useState(() => loadState().playback.repeat);
  const [currentTime, setCurrentTime] = useState(() => loadState().playback.position);
  const [queueOpen, setQueueOpen] = useState(() => loadState().settings.showQueueByDefault);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(null);
  const [playlistDraft, setPlaylistDraft] = useState({ name: "", imagePath: null, imageUrl: null });
  const [playlistCreatorOpen, setPlaylistCreatorOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [playbackScope, setPlaybackScope] = useState(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [genreFilter, setGenreFilter] = useState("all");
  const [editingTrack, setEditingTrack] = useState(null);
  const [statsRange, setStatsRange] = useState(7);
  const [artAccent, setArtAccent] = useState("#2983fa");

  const { library: sourceLibrary, playlists, likedTrackIds, recentlyPlayed, queue, totalListeningSeconds, indexStats, volume, settings } = state;
  const library = useMemo(() => sourceLibrary.map((track) => resolveTrack(track, state.trackOverrides)), [sourceLibrary, state.trackOverrides]);
  const activeTrack = library.find((track) => track.id === activeTrackId) ?? null;
  const activePlaylist = playlists.find((playlist) => playlist.id === selectedPlaylistId) ?? null;
  const albums = useMemo(() => buildAlbums(library), [library]);
  const selectedAlbum = view.startsWith("album:") ? albums.find((album) => album.id === view.slice(6)) : null;
  const likedTracks = useMemo(() => likedTrackIds.map((id) => library.find((track) => track.id === id)).filter(Boolean), [likedTrackIds, library]);

  const filteredTracks = useMemo(() => {
    const query = search.trim().toLowerCase();
    const baseTracks = selectedAlbum
      ? selectedAlbum.tracks
      : view === "liked"
        ? likedTracks
        : activePlaylist
          ? activePlaylist.trackIds.map((id) => library.find((track) => track.id === id)).filter(Boolean)
          : library;
    return baseTracks.filter((track) =>
      (availabilityFilter === "all" || (availabilityFilter === "available" ? track.availability !== "missing" : track.availability === "missing")) &&
      (genreFilter === "all" || track.genre === genreFilter) &&
      (!query ||
      [track.title, track.artist, track.album, ...(track.artists ?? [])].some((field) => String(field).toLowerCase().includes(query))
      )
    );
  }, [activePlaylist, library, search, selectedAlbum, view, likedTracks, availabilityFilter, genreFilter]);

  const displayedTracks = useMemo(() => {
    if (selectedAlbum || activePlaylist) return filteredTracks;
    return sortTracks(filteredTracks, settings.librarySort);
  }, [activePlaylist, filteredTracks, selectedAlbum, settings.librarySort]);

  const addedFrequently = useMemo(() => {
    return [...library]
      .sort((a, b) => new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime())
      .slice(0, 8);
  }, [library]);

  useEffect(() => {
    saveState({ ...state, playback: { ...state.playback, activeTrackId, position: currentTime, shuffle, repeat, scope: playbackScope } });
  }, [state, activeTrackId, currentTime, shuffle, repeat, playbackScope]);

  useEffect(()=>{if(settings.launchMiniPlayer)window.musicAPI?.mini?.open?.();if(settings.alwaysOnTop)window.musicAPI?.mini?.setAlwaysOnTop?.(true);},[]);

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    const paths = library.map((track) => track.path).filter(Boolean);
    if (!paths.length || !window.musicAPI?.validatePaths) return;
    window.musicAPI.validatePaths(paths).then((results) => {
      setState((current) => ({ ...current, library: current.library.map((track) => ({
        ...track,
        availability: !track.path || results[track.path] ? "available" : "missing"
      })) }));
    }).catch(() => {});
  }, [library.length]);

  useEffect(() => {
    const audio = audioRef.current;
    audio.volume = volume;

    const onTime = () => {
      setCurrentTime(audio.currentTime || 0);
      const remaining=(audio.duration||0)-audio.currentTime;
      if(settings.transitionMode==="crossfade"&&settings.crossfadeSeconds>0&&!crossfadeStartedRef.current&&remaining>0&&remaining<=settings.crossfadeSeconds){crossfadeStartedRef.current=true;playNext(true,true);}
    };
    const onEnded = () => {
      if (crossfadeStartedRef.current && transitionRef.current !== 0) return;
      finishListeningEvent("completed");
      if (repeat === "one") {
        audio.currentTime = 0;
        resumePlayback();
        return;
      }
      playNext(repeat === "all", settings.transitionMode === "gapless" ? "gapless" : false);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
    };
  }, [repeat, volume, queue, activeTrackId, library, shuffle, filteredTracks, settings.transitionMode, settings.crossfadeSeconds]);

  useEffect(() => {
    const restored = state.playback;
    const track = library.find((item) => item.id === restored?.activeTrackId);
    if (!track || audioRef.current.src) return;
    audioRef.current.src = mediaSourceFor(track);
    audioRef.current.currentTime = Math.min(restored.position || 0, track.duration || Infinity);
    playbackScopeRef.current = restored.scope;
    setPlaybackScope(restored.scope);
  }, []);

  useEffect(() => {
    if (!window.musicAPI?.onMediaCommand) return undefined;
    return window.musicAPI.onMediaCommand((command) => {
      if (command === "play-pause") togglePlay();
      if (command === "next") playNext(true);
      if (command === "previous") playPrevious();
    });
  }, [activeTrackId, library, queue, repeat, shuffle]);

  useEffect(() => {
    if (!activeTrack || !window.musicAPI?.updateMediaState) return;
    window.musicAPI.updateMediaState({
      title: activeTrack.title,
      artist: displayArtists(activeTrack),
      album: activeTrack.album,
      artworkPath: activeTrack.artworkPath,
      isPlaying
    });
  }, [activeTrack, isPlaying]);

  useEffect(() => {
    if (transitionRef.current === 0) audioRef.current.volume = playbackVolumeFor(activeTrack);
  }, [volume, settings.normalizationMode, activeTrackId]);

  useEffect(() => {
    const audio = audioRef.current;
    audio.preload = settings.qualityMode === "fast" ? "auto" : settings.qualityMode === "memory" ? "none" : "metadata";
  }, [settings.qualityMode]);

  useEffect(() => {
    if (!isPlaying || !activeTrackId) return undefined;
    const timer = window.setInterval(() => {
      setState((current) => ({
        ...current,
        totalListeningSeconds: (current.totalListeningSeconds ?? 0) + 5
      }));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isPlaying, activeTrackId]);

  useEffect(() => {
    if (!window.musicAPI?.mini?.onCommand) return undefined;
    return window.musicAPI.mini.onCommand((command) => {
      if (command === "play-pause") togglePlay();
      if (command === "next") playNext(true);
      if (command === "previous") playPrevious();
      if (command === "like" && activeTrackId) toggleLike(activeTrackId);
    });
  }, [activeTrackId, library, isPlaying]);

  useEffect(() => {
    window.musicAPI?.mini?.publishState?.({ track: activeTrack, isPlaying, currentTime, duration: activeTrack?.duration || 0, volume, liked: !!activeTrackId && likedTrackIds.includes(activeTrackId) });
  }, [activeTrack, isPlaying, currentTime, volume, likedTrackIds]);

  useEffect(() => {
    if (settings.colorTheme !== "automatic" || !activeTrack) { setArtAccent(settings.colorTheme === "fixed" ? settings.fixedAccent : "#2983fa"); return undefined; }
    const image=new Image(); image.crossOrigin="anonymous"; image.src=artworkSourceFor(activeTrack);
    image.onload=()=>{try{const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");canvas.width=24;canvas.height=24;ctx.drawImage(image,0,0,24,24);const data=ctx.getImageData(0,0,24,24).data;let r=0,g=0,b=0,count=0;for(let i=0;i<data.length;i+=16){const max=Math.max(data[i],data[i+1],data[i+2]),min=Math.min(data[i],data[i+1],data[i+2]);if(max-min<22||max<45)continue;r+=data[i];g+=data[i+1];b+=data[i+2];count++;}if(count)setArtAccent(`rgb(${Math.round(r/count)},${Math.round(g/count)},${Math.round(b/count)})`);}catch{setArtAccent("#2983fa");}};
    image.onerror=()=>setArtAccent("#2983fa"); return()=>{image.onload=null;};
  },[activeTrack?.id,settings.colorTheme,settings.fixedAccent]);

  useEffect(() => {
    function handleKeyDown(event) {
      const target = event.target;
      const isTyping = target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setView("search");
        setSelectedPlaylistId(null);
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setCommandOpen((open) => !open);
        return;
      }
      if (event.key === "Escape") setCommandOpen(false);
      if (event.key === " " && !isTyping) {
        event.preventDefault();
        togglePlay();
      } else if (!isTyping && event.key === "ArrowRight") {
        event.preventDefault();
        setProgress(Math.min((audioRef.current.duration || 0), audioRef.current.currentTime + 5));
      } else if (!isTyping && event.key === "ArrowLeft") {
        event.preventDefault();
        setProgress(Math.max(0, audioRef.current.currentTime - 5));
      } else if (!isTyping && event.key.toLowerCase() === "q") {
        setQueueOpen((value) => !value);
      } else if (!isTyping && event.key.toLowerCase() === "s") {
        setShuffle((value) => !value);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTrack, library]);

  function mergeTracks(newTracks, nextIndexStats = null) {
    setState((current) => {
      const existing = new Map(current.library.map((track) => [track.id, track]));
      for (const track of newTracks) {
        existing.set(track.id, { ...existing.get(track.id), ...track, dateAdded: existing.get(track.id)?.dateAdded ?? track.dateAdded });
      }
      return { ...current, library: Array.from(existing.values()), indexStats: nextIndexStats ?? current.indexStats };
    });
  }

  async function importLibrary(kind) {
    if (isImporting) return;
    setIsImporting(true);
    const started = performance.now();
    try {
      const tracks = kind === "files" ? await window.musicAPI.importFiles() : await window.musicAPI.importFolder();
      if (!tracks.length) {
        setNotice({ tone: "quiet", text: "No new music was added." });
        return;
      }
      mergeTracks(tracks, {
        kind,
        count: tracks.length,
        elapsedMs: Math.round(performance.now() - started),
        completedAt: new Date().toISOString()
      });
      setNotice({ text: `${tracks.length} ${tracks.length === 1 ? "song" : "songs"} added to your library.` });
    } catch {
      setNotice({ tone: "error", text: "That import did not finish. Please try again." });
    } finally {
      setIsImporting(false);
    }
  }

  const importFiles = () => importLibrary("files");
  const importFolder = () => importLibrary("folder");

  function fadeAudio(targetVolume, duration = 180, token = transitionRef.current) {
    const audio = audioRef.current;
    const startVolume = audio.volume;
    const startedAt = performance.now();
    const fadeDuration = Math.max(1, duration);
    return new Promise((resolve) => {
      function step(now) {
        if (transitionRef.current !== token) {
          resolve();
          return;
        }
        const progress = Math.min(1, (now - startedAt) / fadeDuration);
        const equalPower = settings.crossfadeCurve === "equalPower";
        const shapedProgress = equalPower
          ? targetVolume >= startVolume ? Math.sin(progress * Math.PI / 2) : 1 - Math.cos(progress * Math.PI / 2)
          : progress;
        audio.volume = startVolume + (targetVolume - startVolume) * shapedProgress;
        if (progress < 1) window.requestAnimationFrame(step);
        else resolve();
      }
      window.requestAnimationFrame(step);
    });
  }

  function applySoundProfile(profile = settings.audioProfile, audio = audioRef.current) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    try {
      if (!audioContextRef.current) {
        const context = new AudioContext();
        const filter = context.createBiquadFilter();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = settings.visualizerSmoothing;
        filter.connect(analyser);
        analyser.connect(context.destination);
        audioContextRef.current = context;
        audioProfileNodeRef.current = filter;
        analyserRef.current = analyser;
      }
      if (!audioSourcesRef.current.has(audio)) {
        audioContextRef.current.createMediaElementSource(audio).connect(audioProfileNodeRef.current);
        audioSourcesRef.current.add(audio);
      }

      const presets = {
        balanced: { type: "peaking", frequency: 1200, gain: 0 },
        warm: { type: "lowshelf", frequency: 340, gain: 2.2 },
        bright: { type: "highshelf", frequency: 2800, gain: 2.2 },
        night: { type: "highshelf", frequency: 2400, gain: -2.5 }
      };
      const preset = presets[profile] || presets.balanced;
      const filter = audioProfileNodeRef.current;
      filter.type = preset.type;
      filter.frequency.value = preset.frequency;
      filter.gain.value = preset.gain;
      if (audioContextRef.current.state === "suspended") audioContextRef.current.resume().catch(() => {});
    } catch {
      // Browsers that do not permit an audio graph still play through the native element.
    }
  }

  function describePlaybackScope(tracks) {
    if (activePlaylist) return { kind: "Playlist", label: activePlaylist.name };
    if (selectedAlbum) return { kind: "Album", label: selectedAlbum.title };
    if (tracks.length && tracks.every((item) => getAlbumKey(item) === getAlbumKey(tracks[0]))) {
      return { kind: "Album", label: tracks[0].folderAlbumName || tracks[0].album || "Unknown Album" };
    }
    if (view === "search") return { kind: "Search", label: "Search results" };
    return { kind: "Library", label: "Your library" };
  }

  function beginPlaybackScope(sourceTracks) {
    const seen = new Set();
    const trackIds = sourceTracks.map((item) => item?.id).filter((id) => id && !seen.has(id) && seen.add(id));
    const scope = { ...describePlaybackScope(sourceTracks), trackIds };
    playbackScopeRef.current = scope;
    setPlaybackScope(scope);
    return scope;
  }

  function scopedTracks() {
    const trackIds = playbackScopeRef.current?.trackIds ?? [];
    return trackIds.map((id) => library.find((track) => track.id === id)).filter(Boolean);
  }

  function queueAfterTrack(tracks, trackId) {
    const trackIndex = tracks.findIndex((item) => item.id === trackId);
    return trackIndex < 0 ? [] : tracks.slice(trackIndex + 1).map((item) => item.id);
  }

  async function playTrack(track, sourceTracks = filteredTracks, options = {}) {
    if (!track) return;
    if (activeTrackId && playbackEventRef.current) finishListeningEvent(options.crossfade ? "completed" : "skipped");
    const source = sourceTracks.length ? sourceTracks : [track];
    const scopeTracks = options.keepScope ? scopedTracks() : source;
    const resolvedScope = scopeTracks.length ? scopeTracks : source;
    if (!options.keepScope) beginPlaybackScope(resolvedScope);
    const nextQueue = options.queueEntries ?? queueFromTracks(options.queueIds ?? queueAfterTrack(resolvedScope, track.id));
    const token = transitionRef.current + 1;
    transitionRef.current = token;
    const audio = audioRef.current;
    const wasPlaying = !audio.paused && !audio.ended;
    const fadeOutMs = options.crossfade
      ? settings.crossfadeSeconds * 1000
      : options.quickFade ? settings.skipFadeMs / 2 : 0;
    const fadeInMs = options.gapless
      ? 0
      : options.crossfade ? Math.min(600, settings.crossfadeSeconds * 250)
      : options.quickFade ? settings.skipFadeMs / 2 : 110;

    if (wasPlaying && fadeOutMs > 0) {
      await fadeAudio(0, fadeOutMs, token);
      if (transitionRef.current !== token) return;
    }

    audio.pause();
    if (transitionRef.current !== token) return;
    audio.src = mediaSourceFor(track);
    audio.currentTime = 0;
    audio.volume = fadeInMs > 0 ? 0 : playbackVolumeFor(track);
    crossfadeStartedRef.current = false;
    applySoundProfile(settings.audioProfile,audio);
    setActiveTrackId(track.id);
    setCurrentTime(0);
    playbackEventRef.current = { trackId: track.id, startedAt: new Date().toISOString(), source: playbackScopeRef.current?.kind ?? "Library" };
    setState((current) => ({
      ...current,
      queue: nextQueue.filter((entry) => queueTrackId(entry) !== track.id),
      recentlyPlayed: [track.id, ...current.recentlyPlayed.filter((id) => id !== track.id)].slice(0, 12)
      ,history: activeTrackId ? [activeTrackId, ...(current.history ?? [])].slice(0, 50) : current.history
    }));
    const targetVolume=playbackVolumeFor(track);
    try {
      await audio.play();
      if (transitionRef.current !== token) {
        audio.pause();
        return;
      }
      if (fadeInMs > 0) await fadeAudio(targetVolume, fadeInMs, token);
      else audio.volume = targetVolume;
    } catch {
      audio.pause();
      audio.volume = targetVolume;
      setNotice({ tone: "error", text: "This song could not be played. Its file may have moved." });
    } finally {
      if (transitionRef.current === token) transitionRef.current = 0;
    }
  }

  function playbackVolumeFor(track){
    if(!track||settings.normalizationMode==="off")return volume;
    const gain=settings.normalizationMode==="album"?track.albumGainDb:track.replayGainDb;
    if(!Number.isFinite(gain))return volume;
    return Math.min(1,volume*Math.pow(10,gain/20));
  }

  function finishListeningEvent(reason) {
    const session = playbackEventRef.current;
    if (!session) return;
    const event = createListeningEvent({ ...session, listenedSeconds: audioRef.current.currentTime || 0, reason });
    playbackEventRef.current = null;
    if (event.listenedSeconds < 1) return;
    setState((current) => ({ ...current, listeningEvents: [...(current.listeningEvents ?? []), event].slice(-10000) }));
  }

  function togglePlay() {
    if (!activeTrack) {
      if (library[0]) playTrack(library[0], library);
      else setNotice({ tone: "quiet", text: "Import music to start listening." });
      return;
    }
    if (audioRef.current.paused) resumePlayback();
    else if (settings.playPauseFadeMs > 0) {
      const token = transitionRef.current + 1;
      transitionRef.current = token;
      fadeAudio(0, settings.playPauseFadeMs, token).then(() => {
        if (transitionRef.current !== token) return;
        audioRef.current.pause();
        audioRef.current.volume = playbackVolumeFor(activeTrack);
        transitionRef.current = 0;
      });
    } else audioRef.current.pause();
  }

  function resumePlayback() {
    applySoundProfile();
    const targetVolume = playbackVolumeFor(activeTrack);
    const token = transitionRef.current + 1;
    transitionRef.current = token;
    if (settings.playPauseFadeMs > 0) audioRef.current.volume = 0;
    audioRef.current.play().then(() => fadeAudio(targetVolume, settings.playPauseFadeMs, token)).then(() => {
      if (transitionRef.current === token) transitionRef.current = 0;
    }).catch(() => {
      audioRef.current.volume = targetVolume;
      transitionRef.current = 0;
      setNotice({ tone: "error", text: "This song could not be played. Its file may have moved." });
    });
  }

  function playNext(allowWrap = true, transition = false) {
    const transitionOptions={crossfade:transition===true,gapless:transition==="gapless",quickFade:transition==="fade"};
    const context = scopedTracks();
    if (!context.length) return;
    const scopeIds = new Set(context.map((track) => track.id));
    const availableEntries = queue.filter((entry) => scopeIds.has(queueTrackId(entry)));
    const availableQueue = availableEntries.map((entry) => library.find((track) => track.id === queueTrackId(entry))).filter(Boolean);
    if (shuffle && context.length > 1) {
      const shuffledIds = stableShuffle(context.map((track) => track.id).filter((id) => id !== activeTrackId));
      const nextTrack = library.find((track) => track.id === shuffledIds[0]);
      playTrack(nextTrack, context, { keepScope: true, queueIds: shuffledIds.slice(1), ...transitionOptions });
      return;
    }
    if (availableQueue[0]) {
      playTrack(availableQueue[0], context, { keepScope: true, queueEntries: availableEntries.slice(1), ...transitionOptions });
      return;
    }
    const activeIndex = context.findIndex((track) => track.id === activeTrackId);
    const nextTrack = activeIndex >= 0 ? context[activeIndex + 1] : null;
    if (nextTrack) {
      playTrack(nextTrack, context, { keepScope: true, queueIds: queueAfterTrack(context, nextTrack.id), ...transitionOptions });
      return;
    }
    if (allowWrap && context[0]) playTrack(context[0], context, { keepScope: true, queueIds: queueAfterTrack(context, context[0].id), ...transitionOptions });
  }

  function playPrevious() {
    if (audioRef.current.currentTime > 4) {
      audioRef.current.currentTime = 0;
      return;
    }
    const context = scopedTracks();
    const activeIndex = context.findIndex((track) => track.id === activeTrackId);
    if (activeIndex > 0) {
      const previous = context[activeIndex - 1];
      playTrack(previous, context, { keepScope: true, queueIds: context.slice(activeIndex).map((track) => track.id) });
    }
  }

  function setProgress(value) {
    const next = Number(value);
    audioRef.current.currentTime = next;
    setCurrentTime(next);
  }

  async function choosePlaylistImage() {
    const image = await window.musicAPI.pickPlaylistImage();
    if (!image) return;
    setPlaylistDraft((draft) => ({ ...draft, imagePath: image.path, imageUrl: image.url }));
  }

  async function locateTrack(track) {
    const replacement = await window.musicAPI.locateAudio(track.path);
    if (!replacement) return;
    setState((current) => ({ ...current, library: current.library.map((item) => item.id === track.id
      ? { ...replacement, id: item.id, dateAdded: item.dateAdded, availability: "available", previousPath: item.path }
      : item) }));
    setNotice({ text: `Reconnected "${track.title}".` });
  }

  function createPlaylist() {
    const name = playlistDraft.name.trim();
    if (!name) return;
    setState((current) => ({
      ...current,
      playlists: [...current.playlists, { id: crypto.randomUUID(), name, imagePath: playlistDraft.imagePath, imageUrl: playlistDraft.imageUrl, trackIds: [] }]
    }));
    setPlaylistDraft({ name: "", imagePath: null, imageUrl: null });
    setPlaylistCreatorOpen(false);
  }

  function addToPlaylist(playlistId, trackId) {
    commitWithUndo((current) => ({
      ...current,
      playlists: current.playlists.map((playlist) =>
        playlist.id === playlistId && !playlist.trackIds.includes(trackId)
          ? { ...playlist, trackIds: [...playlist.trackIds, trackId] }
          : playlist
      )
    }), "Added to playlist.");
  }

  function removeFromPlaylist(playlistId, trackId) {
    commitWithUndo((current) => ({
      ...current,
      playlists: current.playlists.map((playlist) =>
        playlist.id === playlistId ? { ...playlist, trackIds: playlist.trackIds.filter((id) => id !== trackId) } : playlist
      )
    }), "Removed from playlist.");
  }

  function toggleLike(trackId) {
    setState((current) => {
      const liked = new Set(current.likedTrackIds ?? []);
      if (liked.has(trackId)) liked.delete(trackId);
      else liked.add(trackId);
      return { ...current, likedTrackIds: Array.from(liked) };
    });
  }

  function confirmRemoval(message) {
    return !settings.confirmBeforeRemove || window.confirm(message);
  }

  function removeTracks(trackIds, message = "Remove selected songs from the app library?") {
    const ids = new Set(trackIds);
    if (!ids.size || !confirmRemoval(message)) return;
    if (activeTrackId && ids.has(activeTrackId)) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      setActiveTrackId(null);
      setCurrentTime(0);
    }
    commitWithUndo((current) => ({
      ...current,
      library: current.library.filter((track) => !ids.has(track.id)),
      queue: current.queue.filter((entry) => !ids.has(queueTrackId(entry))),
      recentlyPlayed: current.recentlyPlayed.filter((id) => !ids.has(id)),
      likedTrackIds: current.likedTrackIds.filter((id) => !ids.has(id)),
      playlists: current.playlists.map((playlist) => ({
        ...playlist,
        trackIds: playlist.trackIds.filter((id) => !ids.has(id))
      }))
    }), "Removed from the app library.");
  }

  function removeAlbum(album) {
    removeTracks(album.tracks.map((track) => track.id), `Remove "${album.title}" and its ${album.tracks.length} songs from the app library?`);
    if (view === `album:${album.id}`) setView("albums");
  }

  function clearLibrary() {
    if (!confirmRemoval("Remove every song, album, queue item, and like from the app library? Your files will stay on disk.")) return;
    audioRef.current.pause();
    audioRef.current.removeAttribute("src");
    setActiveTrackId(null);
    setCurrentTime(0);
    setState((current) => ({
      ...current,
      library: [],
      queue: [],
      recentlyPlayed: [],
      likedTrackIds: [],
      totalListeningSeconds: 0,
      indexStats: null,
      playlists: current.playlists.map((playlist) => ({ ...playlist, trackIds: [] }))
    }));
    setView("home");
  }

  function updateSettings(nextSettings) {
    setState((current) => ({
      ...current,
      settings: { ...current.settings, ...nextSettings }
    }));
    if (Object.prototype.hasOwnProperty.call(nextSettings, "showQueueByDefault")) {
      setQueueOpen(nextSettings.showQueueByDefault);
    }
    if (Object.prototype.hasOwnProperty.call(nextSettings, "audioProfile")) {
      applySoundProfile(nextSettings.audioProfile);
    }
    if (Object.prototype.hasOwnProperty.call(nextSettings, "alwaysOnTop")) window.musicAPI?.mini?.setAlwaysOnTop?.(nextSettings.alwaysOnTop);
  }

  function saveTrackOverride(trackId, override) {
    commitWithUndo((current) => ({ ...current, trackOverrides: { ...current.trackOverrides, [trackId]: override } }), "Metadata override saved. Your audio file was not changed.");
    setEditingTrack(null);
  }

  function resetTrackOverride(trackId) {
    commitWithUndo((current) => { const next = { ...current.trackOverrides }; delete next[trackId]; return { ...current, trackOverrides: next }; }, "Original file metadata restored.");
    setEditingTrack(null);
  }

  function commitWithUndo(updater, text) {
    setState((current) => { undoRef.current=current; return updater(current); });
    setNotice({ text, undo:true });
  }

  function undoLastChange(){if(!undoRef.current)return;setState(undoRef.current);undoRef.current=null;setNotice({text:"Change undone."});}

  function moveQueueItem(entryId, targetIndex) {
    setState((current) => {
      return { ...current, queue: moveQueue(current.queue, entryId, targetIndex) };
    });
  }

  function clearQueue() {
    setState((current) => ({ ...current, queue: [] }));
  }

  function addToQueue(track, position = "end") {
    if (!track) return;
    if (track.id === activeTrackId) {
      setNotice({ tone: "quiet", text: "That song is already playing." });
      return;
    }
    const context = scopedTracks();
    if (activeTrackId && context.length && !context.some((item) => item.id === track.id)) {
      setNotice({ tone: "quiet", text: "Next up stays within the album or playlist you started." });
      return;
    }
    setState((current) => ({
      ...current,
      queue: insertQueue(current.queue, track.id, position)
    }));
    setQueueOpen(true);
    setNotice({ text: position === "next" ? `"${track.title}" will play next.` : `Added "${track.title}" to Later.` });
  }

  const progressMax = activeTrack?.duration || audioRef.current.duration || 0;
  const heroTrackIsActive = activeTrack && filteredTracks.some((track) => track.id === activeTrack.id);

  function handleHeroPlay() {
    if (isPlaying) {
      audioRef.current.pause();
      return;
    }
    if (activeTrack && heroTrackIsActive) {
      resumePlayback();
      return;
    }
    playTrack(displayedTracks[0], displayedTracks);
  }

  const genres = [...new Set(library.map((track) => track.genre).filter(Boolean))].sort();

  return (
    <div className={`app-frame theme-${settings.theme}${settings.reducedEffects ? " reduced-effects" : ""}`} style={{"--accent":artAccent}}>
    <TitleBar track={activeTrack} />
    <div className={`app-shell${settings.compactRows ? " compact-rows" : ""}${queueOpen ? "" : " no-queue"}${settings.sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <button
            className="brand-main"
            onClick={() => settings.sidebarCollapsed ? updateSettings({ sidebarCollapsed: false }) : setView("library")}
            title={settings.sidebarCollapsed ? "Expand sidebar" : "Open library"}
          >
            <div className="brand-mark"><KitsuneLogo size={28} /></div>
            <span>Library</span>
          </button>
          <button className="sidebar-toggle" onClick={() => updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed })} title={settings.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {settings.sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>

        <nav className="nav-group">
          <button className={view === "home" ? "active" : ""} onClick={() => { setView("home"); setSelectedPlaylistId(null); }}>
            <Home size={20} /> <span>Home</span>
          </button>
          <button className={view === "search" ? "active" : ""} onClick={() => { setView("search"); setSelectedPlaylistId(null); }}>
            <Search size={20} /> <span>Search</span>
          </button>
          <button className={view === "albums" ? "active" : ""} onClick={() => { setView("albums"); setSelectedPlaylistId(null); }}>
            <Grid2X2 size={20} /> <span>Albums</span>
          </button>
          <button className={view === "liked" ? "active" : ""} onClick={() => { setView("liked"); setSelectedPlaylistId(null); }}>
            <Heart size={20} /> <span>Liked Songs</span>
          </button>
          <button className={view === "now-playing" ? "active" : ""} onClick={() => { setView("now-playing"); setSelectedPlaylistId(null); }}>
            <Disc3 size={20} /> <span>Now Playing</span>
          </button>
          <button className={view === "smart" ? "active" : ""} onClick={() => { setView("smart"); setSelectedPlaylistId(null); }}>
            <Sparkles size={20} /> <span>Smart Library</span>
          </button>
          <button className={view === "health" ? "active" : ""} onClick={() => { setView("health"); setSelectedPlaylistId(null); }}>
            <Activity size={20} /> <span>Library Health</span>
          </button>
          <button className={view === "stats" ? "active" : ""} onClick={() => { setView("stats"); setSelectedPlaylistId(null); }}>
            <BarChart3 size={20} /> <span>Statistics</span>
          </button>
          <button className={view === "settings" ? "active" : ""} onClick={() => { setView("settings"); setSelectedPlaylistId(null); }}>
            <Settings size={20} /> <span>Settings</span>
          </button>
        </nav>

        <div className="playlist-header">
          <span>Playlists</span>
          <button className="icon-button" onClick={() => setPlaylistCreatorOpen((open) => !open)} title="Create playlist"><Plus size={18} /></button>
        </div>
        {playlistCreatorOpen && !settings.sidebarCollapsed && (
          <div className="playlist-creator">
            <button className="playlist-cover-picker" onClick={choosePlaylistImage} title="Choose playlist artwork">
              {playlistDraft.imageUrl ? <img src={playlistDraft.imageUrl} alt="" /> : <ImagePlus size={20} />}
            </button>
            <input
              value={playlistDraft.name}
              onChange={(event) => setPlaylistDraft((draft) => ({ ...draft, name: event.target.value }))}
              onKeyDown={(event) => { if (event.key === "Enter") createPlaylist(); }}
              placeholder="Playlist name"
            />
            <button className="creator-submit" onClick={createPlaylist} disabled={!playlistDraft.name.trim()} title="Save playlist">
              <Plus size={16} />
            </button>
          </div>
        )}
        <div className="playlist-list">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              className={selectedPlaylistId === playlist.id ? "playlist active" : "playlist"}
              onClick={() => { setSelectedPlaylistId(playlist.id); setView("library"); }}
            >
              {playlist.imageUrl ? <img className="playlist-thumb" src={playlist.imageUrl} alt="" /> : <ListMusic size={17} />}
              <span>{playlist.name}</span>
            </button>
          ))}
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div className="search-field">
            <Search size={18} />
            <input
              ref={searchInputRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search songs, artists, or albums"
              title="Press Ctrl+K to focus search"
            />
            {search && <button onClick={() => setSearch("")} title="Clear search"><X size={16} /></button>}
          </div>
          {!selectedAlbum && !activePlaylist && ["library", "liked", "search"].includes(view) && (
            <label className="sort-control" title="Sort the songs shown below">
              <SlidersHorizontal size={16} />
              <select value={settings.librarySort} onChange={(event) => updateSettings({ librarySort: event.target.value })}>
                <option value="recent">Recently added</option>
                <option value="title">Title</option>
                <option value="artist">Artist</option>
                <option value="album">Album</option>
                <option value="duration">Longest first</option>
              </select>
            </label>
          )}
          {["library", "liked", "search"].includes(view) && <div className="filter-controls">
            <select aria-label="Availability filter" value={availabilityFilter} onChange={(event) => setAvailabilityFilter(event.target.value)}><option value="all">All files</option><option value="available">Available</option><option value="missing">Missing</option></select>
            <select aria-label="Genre filter" value={genreFilter} onChange={(event) => setGenreFilter(event.target.value)}><option value="all">All genres</option>{genres.map((genre) => <option key={genre}>{genre}</option>)}</select>
          </div>}
          <div className="import-actions">
            <button onClick={importFiles} disabled={isImporting}><Upload size={18} /> {isImporting ? "Importing…" : "Import Files"}</button>
            <button className="primary" onClick={importFolder} disabled={isImporting}><FolderPlus size={18} /> {isImporting ? "Importing…" : "Import Folder"}</button>
          </div>
        </header>

        <section className="hero-strip">
          <div>
            <p>{selectedAlbum ? "Auto Album" : activePlaylist ? "Playlist" : view === "settings" ? "Control Center" : view === "liked" ? "Collection" : view === "albums" ? "Album Wall" : view === "search" ? "Search" : "Local Library"}</p>
            <h1>{selectedAlbum?.title ?? activePlaylist?.name ?? (view === "settings" ? "Settings" : view === "liked" ? "Liked Songs" : view === "albums" ? "Albums" : view === "home" ? "Library" : "Your Library")}</h1>
          </div>
          {view !== "settings" && (
            <button className="hero-play" onClick={handleHeroPlay} disabled={!filteredTracks.length && !activeTrack}>
              {isPlaying ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
              {isPlaying ? "Pause" : activeTrack && heroTrackIsActive ? "Resume" : "Play"}
            </button>
          )}
        </section>

        {view === "home" && (
          <section className="dashboard">
            <div className="insight-grid">
              <div className="insight-card featured">
                <Sparkles size={22} />
                <div>
                  <strong>Smart local indexing</strong>
                  <span>Folder imports become albums automatically, with metadata and artwork preserved.</span>
                </div>
              </div>
              <div className="insight-card">
                <Disc3 size={22} />
                <div>
                  <strong>{albums.length}</strong>
                  <span>Albums</span>
                </div>
              </div>
              <div className="insight-card">
                <Heart size={22} />
                <div>
                  <strong>{likedTrackIds.length}</strong>
                  <span>Liked tracks</span>
                </div>
              </div>
              <div className="insight-card">
                <ListMusic size={22} />
                <div>
                  <strong>{queue.length}</strong>
                  <span>Queued next</span>
                </div>
              </div>
            </div>
            <AlbumWall title="Albums from your folders" albums={albums.slice(0, 8)} onOpen={(album) => { setView(`album:${album.id}`); setSelectedPlaylistId(null); }} onPlay={(album) => playTrack(album.tracks[0], album.tracks)} onRemove={removeAlbum} />
            <Shelf title="Recently Played" tracks={recentlyPlayed.map((id) => library.find((track) => track.id === id)).filter(Boolean)} onPlay={playTrack} />
            <Shelf title="Added Frequently" tracks={addedFrequently} onPlay={playTrack} />
          </section>
        )}

        {view === "now-playing" ? (
          <ImmersiveNowPlaying track={activeTrack} currentTime={currentTime} duration={progressMax} isPlaying={isPlaying} queueLength={queue.length} onSeek={setProgress} analyser={analyserRef.current} settings={settings} />
        ) : view === "smart" ? (
          <SmartLibrary library={library} likedTrackIds={likedTrackIds} history={state.history} events={state.listeningEvents} smartPlaylists={state.smartPlaylists} onSave={(item) => setState((current) => ({...current,smartPlaylists:[...(current.smartPlaylists ?? []),item]}))} onPlay={playTrack} />
        ) : view === "health" ? (
          <LibraryHealth library={library} onEdit={setEditingTrack} onRemove={(track) => removeTracks([track.id], `Remove "${track.title}" from the app library?`)} />
        ) : view === "stats" ? (
          <StatisticsPage library={library} events={state.listeningEvents} legacySeconds={totalListeningSeconds} range={statsRange} onRange={setStatsRange} />
        ) : view === "settings" ? (
          <ModernSettingsPage
            library={library}
            albums={albums}
            playlists={playlists}
            likedTrackIds={likedTrackIds}
            totalListeningSeconds={totalListeningSeconds}
            indexStats={indexStats}
            settings={settings}
            onUpdateSettings={updateSettings}
            onClearLibrary={clearLibrary}
          />
        ) : view === "albums" ? (
          <AlbumWall title="All Albums" albums={albums} onOpen={(album) => { setView(`album:${album.id}`); setSelectedPlaylistId(null); }} onPlay={(album) => playTrack(album.tracks[0], album.tracks)} onRemove={removeAlbum} />
        ) : view === "search" ? (
          <SearchPage
            query={search}
            tracks={displayedTracks}
            albums={albums}
            playlists={playlists}
            activeTrackId={activeTrackId}
            likedTrackIds={likedTrackIds}
            onOpenAlbum={(album) => { setView(`album:${album.id}`); setSelectedPlaylistId(null); }}
            onPlay={playTrack}
            onToggleLike={toggleLike}
            onRemoveTrack={(track) => removeTracks([track.id], `Remove "${track.title}" from the app library?`)}
            onAddToPlaylist={addToPlaylist}
            onRemoveFromPlaylist={removeFromPlaylist}
            onAddToQueue={addToQueue}
            onLocateTrack={locateTrack}
            onEdit={setEditingTrack}
          />
        ) : view === "home" ? null : (
          <TrackTable
            tracks={displayedTracks}
            playlists={playlists}
            activePlaylist={activePlaylist}
            activeTrackId={activeTrackId}
            likedTrackIds={likedTrackIds}
            onPlay={playTrack}
            onToggleLike={toggleLike}
            onRemoveTrack={(track) => removeTracks([track.id], `Remove "${track.title}" from the app library?`)}
            onAddToPlaylist={addToPlaylist}
            onRemoveFromPlaylist={removeFromPlaylist}
            onAddToQueue={addToQueue}
            onLocateTrack={locateTrack}
            onEdit={setEditingTrack}
          />
        )}
      </main>

      {queueOpen && (
        <aside className="queue-panel">
          <div className="side-now-playing">
            <img src={artworkSourceFor(activeTrack)} alt="" />
            <div>
              <span>Now playing</span>
              <strong>{activeTrack?.title ?? "Nothing playing"}</strong>
              <small>{activeTrack ? displayArtists(activeTrack) : "Choose a song from your library"}</small>
            </div>
          </div>
          <div className="side-imports">
            <button onClick={importFiles} disabled={isImporting}><Upload size={16} /> Files</button>
            <button onClick={importFolder} disabled={isImporting}><FolderPlus size={16} /> Folder</button>
          </div>
          <div className="queue-heading">
            <div>
              <h2>Queue</h2>
              <span>{queue.length} upcoming</span>
            </div>
            <button className="icon-button" onClick={clearQueue} title="Clear queue" disabled={!queue.length}><Trash2 size={17} /></button>
          </div>
          <div className="queue-section-label">Playing now</div>
          {activeTrack && <button className="queue-now" onClick={() => setProgress(0)}>{activeTrack.title}<small>{formatDuration(currentTime)} elapsed</small></button>}
          <div className="queue-section-label">Next up</div>
          <div className="queue-list">
            {queue.map((entry, index) => {
              const track = library.find((item) => item.id === queueTrackId(entry));
              if (!track) return null;
              return (
                <div className="queue-row" key={entry.id} draggable onDragStart={(event) => event.dataTransfer.setData("text/queue-entry", entry.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => moveQueueItem(event.dataTransfer.getData("text/queue-entry"), index)}>
                  <img src={artworkSourceFor(track)} alt="" />
                  <div>
                    <strong>{track.title}</strong>
                    <span>{displayArtists(track)}</span>
                  </div>
                  <div className="queue-actions">
                    <button onClick={() => moveQueueItem(entry.id, index - 1)} title="Move up"><ChevronUp size={15} /></button>
                    <button onClick={() => moveQueueItem(entry.id, index + 1)} title="Move down"><ChevronDown size={15} /></button>
                    <button onClick={() => setState((current) => ({ ...current, queue: current.queue.filter((item) => item.id !== entry.id) }))} title="Remove"><X size={15} /></button>
                  </div>
                </div>
              );
            })}
            {!queue.length && <p className="empty-note">Choose Play next or Add to end from a song.</p>}
          </div>
          {!!state.history?.length && <><div className="queue-section-label">History</div><div className="history-list">{state.history.slice(0, 5).map((id, index) => { const track = library.find((item) => item.id === id); return track ? <button key={`${id}-${index}`} onClick={() => playTrack(track, scopedTracks().length ? scopedTracks() : library)}><SkipBack size={13} />{track.title}</button> : null; })}</div></>}
        </aside>
      )}

      <footer className="player">
        <div className="now-playing">
          <img src={artworkSourceFor(activeTrack)} alt="" />
          <div>
            <strong>{activeTrack?.title ?? "Nothing playing"}</strong>
            <span>{activeTrack ? displayArtists(activeTrack) : "Import music to start listening"}</span>
            {activeTrack && playbackScope && (
              <small className="playback-origin"><Disc3 size={12} /> {playbackScope.kind} · {playbackScope.label} · {playbackScope.trackIds.length} tracks</small>
            )}
          </div>
          <button
            className={activeTrack && likedTrackIds.includes(activeTrack.id) ? "icon-button liked" : "icon-button"}
            title="Like track"
            onClick={() => activeTrack && toggleLike(activeTrack.id)}
            disabled={!activeTrack}
          >
            <Heart size={18} fill={activeTrack && likedTrackIds.includes(activeTrack.id) ? "currentColor" : "none"} />
          </button>
        </div>

        <div className="transport">
          <div className="transport-buttons">
            <button className={shuffle ? "enabled" : ""} onClick={() => setShuffle((value) => !value)} title="Shuffle"><Shuffle size={18} /></button>
            <button onClick={playPrevious} title="Previous"><SkipBack size={21} /></button>
            <button className="play-button" onClick={togglePlay} title={isPlaying ? "Pause" : "Play"}>
              {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
            </button>
            <button onClick={() => playNext(true, settings.skipTransition === "fade" ? "fade" : false)} title="Next"><SkipForward size={21} /></button>
            <button className={repeat !== "off" ? "enabled" : ""} onClick={() => setRepeat(repeat === "off" ? "all" : repeat === "all" ? "one" : "off")} title={`Repeat: ${repeat}`} aria-label={`Repeat mode: ${repeat}`}>
              <Repeat size={18} />
              {repeat === "one" && <small>1</small>}
            </button>
          </div>
          <div className="progress-row">
            <span>{formatDuration(currentTime)}</span>
            <input type="range" min="0" max={progressMax || 0} step="1" value={clamp(currentTime, 0, progressMax || 0)} onChange={(event) => setProgress(event.target.value)} />
            <span>-{formatDuration(Math.max(0, progressMax - currentTime))}</span>
          </div>
        </div>

        <div className="volume">
          <button className="icon-button" onClick={() => setQueueOpen((value) => !value)} title="Toggle queue"><ListMusic size={18} /></button>
          <Volume2 size={18} />
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(event) => setState((current) => ({ ...current, volume: Number(event.target.value) }))}
          />
        </div>
      </footer>

      {notice && <div className={`app-notice${notice.tone ? ` ${notice.tone}` : ""}`} role="status"><span>{notice.text}</span>{notice.undo&&<button onClick={undoLastChange}>Undo</button>}</div>}
      {editingTrack && <MetadataEditor track={editingTrack} onClose={() => setEditingTrack(null)} onSave={saveTrackOverride} onReset={resetTrackOverride} />}
    </div>
    {commandOpen && <CommandPalette onClose={() => setCommandOpen(false)} actions={[
      ["Open library", () => setView("library")], ["Open Now Playing", () => setView("now-playing")], ["Open Smart Library", () => setView("smart")],
      [isPlaying ? "Pause" : "Play", togglePlay], ["Import files", importFiles], ["Import folder", importFolder], ["Toggle queue", () => setQueueOpen((value) => !value)]
    ]} />}
    </div>
  );
}

function AudioVisualizer({ analyser, mode, isPlaying, sensitivity, reducedEffects }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analyser || !isPlaying || reducedEffects) return undefined;
    const context = canvas.getContext("2d"), frequency = new Uint8Array(analyser.frequencyBinCount), waveform = new Uint8Array(analyser.fftSize);
    let frame;
    const draw = () => {
      if (!document.hidden) {
        const ratio=window.devicePixelRatio||1,width=canvas.clientWidth,height=canvas.clientHeight;
        if(canvas.width!==width*ratio){canvas.width=width*ratio;canvas.height=height*ratio;} context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,width,height);
        const accent=getComputedStyle(canvas).getPropertyValue("--accent")||"#2983fa";context.fillStyle=accent;context.strokeStyle=accent;context.lineWidth=2;
        if(mode==="waveform"){analyser.getByteTimeDomainData(waveform);context.beginPath();waveform.forEach((v,i)=>{const x=i/(waveform.length-1)*width,y=height/2+(v-128)/128*height*.42*sensitivity;i?context.lineTo(x,y):context.moveTo(x,y);});context.stroke();}
        else { analyser.getByteFrequencyData(frequency); const bins=48;
          if(mode==="circular"){const cx=width/2,cy=height/2,r=Math.min(width,height)*.18;for(let i=0;i<bins;i++){const a=i/bins*Math.PI*2-Math.PI/2,v=frequency[i]/255*height*.26*sensitivity;context.beginPath();context.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);context.lineTo(cx+Math.cos(a)*(r+v),cy+Math.sin(a)*(r+v));context.stroke();}}
          else if(mode==="ambient"){const avg=frequency.slice(0,64).reduce((a,b)=>a+b,0)/64/255,g=context.createRadialGradient(width/2,height/2,0,width/2,height/2,width*.55);g.addColorStop(0,`rgba(41,131,250,${avg*.75})`);g.addColorStop(1,"transparent");context.fillStyle=g;context.fillRect(0,0,width,height);}
          else {const gap=3,bw=(width-gap*(bins-1))/bins;for(let i=0;i<bins;i++){const v=Math.max(2,frequency[i]/255*height*.9*sensitivity);context.fillRect(i*(bw+gap),height-v,bw,v);}}
        }
      } frame=requestAnimationFrame(draw);
    }; draw(); return()=>cancelAnimationFrame(frame);
  },[analyser,mode,isPlaying,sensitivity,reducedEffects]);
  return <canvas ref={canvasRef} className={`audio-visualizer mode-${mode}`} aria-label={`${mode} audio visualizer`}/>;
}

function ImmersiveNowPlaying({ track, currentTime, duration, isPlaying, queueLength, onSeek, analyser, settings }) {
  if (!track) return <section className="immersive-empty"><KitsuneLogo size={92} /><h2>Nothing playing yet</h2><p>Choose a song to open the immersive listening view.</p></section>;
  return <section className="immersive-player">
    <div className="immersive-art"><div className="artwork-glow" style={{ backgroundImage: `url(${artworkSourceFor(track)})` }} /><img src={artworkSourceFor(track)} alt={`${track.album} cover`} /></div>
    <div className="immersive-copy"><span className="eyebrow">Now playing</span><h2>{track.title}</h2><h3>{displayArtists(track)}</h3><p>{track.album}{track.year ? ` · ${track.year}` : ""}{track.genre ? ` · ${track.genre}` : ""}</p>
      <AudioVisualizer analyser={analyser} mode={settings.visualizerMode} isPlaying={isPlaying} sensitivity={settings.visualizerSensitivity} reducedEffects={settings.reducedEffects}/>
      <div className="waveform-seek"><input type="range" min="0" max={duration || 0} value={clamp(currentTime, 0, duration || 0)} onChange={(event) => onSeek(event.target.value)} /><div><span>{formatDuration(currentTime)}</span><span>-{formatDuration(Math.max(0, duration - currentTime))}</span></div></div>
      <div className="now-playing-status"><span>{isPlaying ? "Playing" : "Paused"}</span><span>{queueLength ? `${queueLength} up next` : "Queue is clear"}</span></div>
    </div>
  </section>;
}

function SmartLibrary({ library, likedTrackIds, history, events, smartPlaylists, onSave, onPlay }) {
  const duplicates = useMemo(() => findDuplicateGroups(library), [library]);
  const mixes=useMemo(()=>buildKitsuneMixes(library,{events,likedTrackIds}),[library,events,likedTrackIds]);
  const [draft,setDraft]=useState({name:"",field:"genre",value:"",match:"all",rules:[]});
  const addRule=()=>{if(!draft.value.trim())return;setDraft({...draft,value:"",rules:[...draft.rules,{field:draft.field,operator:"contains",value:draft.value.trim()}]});};
  const preview=evaluateRules(library,{match:draft.match,rules:draft.rules},{likedTrackIds,history});
  const save=()=>{if(!draft.name.trim()||!draft.rules.length)return;onSave({id:crypto.randomUUID(),name:draft.name.trim(),match:draft.match,rules:draft.rules,sort:"recent",limit:100});setDraft({name:"",field:"genre",value:"",match:"all",rules:[]});};
  return <section className="smart-page"><div className="smart-heading"><div><span className="eyebrow">Local intelligence</span><h2>Kitsune Mixes & Smart Playlists</h2><p>Explainable mixes that improve with your listening history.</p></div><KitsuneLogo size={64} variant="filled"/></div><div className="smart-grid">{mixes.map(mix=><article key={mix.id}><Sparkles size={21}/><h3>{mix.name}</h3><p>{mix.items[0]?.reason||"Listen and curate your library to shape this mix."}</p><strong>{mix.items.length} songs</strong><button disabled={!mix.items.length} onClick={()=>onPlay(mix.items[0].track,mix.items.map(i=>i.track))}><Play size={15}/> Play</button></article>)}<article className={duplicates.length?"warning":""}><Database size={21}/><h3>Duplicate review</h3><p>Open Library Health to compare and clean duplicate copies safely.</p><strong>{duplicates.length} groups</strong></article></div><div className="smart-builder"><h3>Create smart playlist · {preview.length} matching songs</h3><input placeholder="Playlist name" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/><select value={draft.match} onChange={e=>setDraft({...draft,match:e.target.value})}><option value="all">Match all rules</option><option value="any">Match any rule</option></select><select value={draft.field} onChange={e=>setDraft({...draft,field:e.target.value})}><option value="genre">Genre</option><option value="artist">Artist</option><option value="album">Album</option><option value="mood">Mood</option></select><input placeholder="Contains…" value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}/><button onClick={addRule}>Add rule</button><div className="rule-chips">{draft.rules.map((rule,index)=><button key={index} onClick={()=>setDraft({...draft,rules:draft.rules.filter((_,i)=>i!==index)})}>{rule.field}: {rule.value} ×</button>)}</div><button onClick={save}>Save playlist</button></div><div className="smart-grid">{(smartPlaylists??[]).map(item=>{const tracks=evaluateRules(library,item,{likedTrackIds,history});return <article key={item.id}><ListMusic size={21}/><h3>{item.name}</h3><p>{item.match==="any"?"Matches any rule":"Matches every rule"}</p><strong>{tracks.length} songs</strong><button disabled={!tracks.length} onClick={()=>onPlay(tracks[0],tracks)}>Play</button></article>})}</div></section>;
}

function CommandPalette({ actions, onClose }) {
  const [query, setQuery] = useState("");
  const filtered = actions.filter(([label]) => label.toLowerCase().includes(query.toLowerCase()));
  return <div className="command-backdrop" onMouseDown={onClose}><section className="command-palette" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(event) => event.stopPropagation()}><div><Search size={18} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Type a command…" /></div>{filtered.map(([label, action]) => <button key={label} onClick={() => { action(); onClose(); }}>{label}<kbd>Enter</kbd></button>)}<small>Ctrl P to open · Esc to close</small></section></div>;
}
function Shelf({ title, tracks, onPlay }) {
  if (!tracks.length) return null;
  return (
    <section className="shelf">
      <h2>{title}</h2>
      <div className="shelf-grid">
        {tracks.map((track) => (
          <button key={track.id} className="album-card" onClick={() => onPlay(track, tracks)}>
            <img src={artworkSourceFor(track)} alt="" />
            <strong>{track.title}</strong>
            <span>{displayArtists(track)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function AlbumWall({ title, albums, onOpen, onPlay, onRemove }) {
  if (!albums.length) {
    return (
      <section className="album-wall">
        <h2>{title}</h2>
        <div className="empty-library compact">
          <Disc3 size={44} />
          <h2>No albums yet</h2>
          <p>Import a folder and it will appear here as an album automatically.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="album-wall">
      <h2>{title}</h2>
      <div className="album-wall-grid">
        {albums.map((album) => (
          <article className="collection-card" key={album.id}>
            <button className="collection-art" onClick={() => onOpen(album)} title={`Open ${album.title}`}>
              <img src={artworkSourceFor(album)} alt="" />
              <span>{album.tracks.length} tracks</span>
            </button>
            <div className="collection-meta">
              <button onClick={() => onOpen(album)}>{album.title}</button>
              <span>{displayArtists(album)}</span>
            </div>
            <button className="mini-play" onClick={() => onPlay(album)} title={`Play ${album.title}`}>
              <Play size={17} fill="currentColor" />
            </button>
            <button className="mini-remove" onClick={() => onRemove(album)} title={`Remove ${album.title}`}>
              <Trash2 size={16} />
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

function SearchPage({ query, tracks, albums, playlists, activeTrackId, likedTrackIds, onOpenAlbum, onPlay, onToggleLike, onRemoveTrack, onAddToPlaylist, onRemoveFromPlaylist, onAddToQueue, onLocateTrack, onEdit }) {
  const normalizedQuery = query.trim().toLowerCase();
  const artistNames = Array.from(new Set(tracks.flatMap((track) => track.artists?.length ? track.artists : [track.artist]).filter(Boolean))).slice(0, 12);
  const matchedAlbums = normalizedQuery
    ? albums.filter((album) =>
        [album.title, album.artist, ...(album.artists ?? [])].some((field) => String(field).toLowerCase().includes(normalizedQuery))
      ).slice(0, 6)
    : albums.slice(0, 6);

  return (
    <section className="search-page">
      <div className="search-summary">
        <div>
          <h2>{query.trim() ? `${tracks.length} results` : "Start typing to search your library"}</h2>
          <p>Search checks song titles, album names, and every separated artist on each track.</p>
        </div>
        <div className="search-counts">
          <span><strong>{artistNames.length}</strong> artists</span>
          <span><strong>{matchedAlbums.length}</strong> albums</span>
          <span><strong>{tracks.length}</strong> songs</span>
        </div>
      </div>

      <div className="search-sections">
        <section>
          <h3>Artists</h3>
          <div className="artist-chip-list">
            {artistNames.map((artist) => <span key={artist}>{artist}</span>)}
            {!artistNames.length && <p className="empty-note">Matching artists will appear here.</p>}
          </div>
        </section>
        <section>
          <h3>Album Matches</h3>
          <div className="mini-album-list">
            {matchedAlbums.map((album) => (
              <button key={album.id} onClick={() => onOpenAlbum(album)}>
                <img src={artworkSourceFor(album)} alt="" />
                <span>
                  <strong>{album.title}</strong>
                  <small>{displayArtists(album)}</small>
                </span>
              </button>
            ))}
            {!matchedAlbums.length && <p className="empty-note">Matching albums will appear here.</p>}
          </div>
        </section>
      </div>

      <TrackTable
        tracks={tracks}
        playlists={playlists}
        activePlaylist={null}
        activeTrackId={activeTrackId}
        likedTrackIds={likedTrackIds}
        onPlay={onPlay}
        onToggleLike={onToggleLike}
        onRemoveTrack={onRemoveTrack}
        onAddToPlaylist={onAddToPlaylist}
        onRemoveFromPlaylist={onRemoveFromPlaylist}
        onAddToQueue={onAddToQueue}
        onLocateTrack={onLocateTrack}
        onEdit={onEdit}
      />
    </section>
  );
}

function ModernSettingsPage({ library, albums, playlists, likedTrackIds, totalListeningSeconds, indexStats, settings, onUpdateSettings, onClearLibrary }) {
  const totalDuration = library.reduce((sum, track) => sum + (track.duration || 0), 0);
  const importedFolders = new Set(library.map((track) => track.folderRoot).filter(Boolean)).size;
  const indexCompleted = indexStats?.completedAt ? formatDateTime(indexStats.completedAt) : "Never";
  const indexElapsed = indexStats?.elapsedMs ? `${(indexStats.elapsedMs / 1000).toFixed(1)}s` : "0.0s";
  const behaviorOptions = [
    ["confirmBeforeRemove", "Confirm before removing", "Files on disk are never deleted."],
    ["showQueueByDefault", "Open queue on launch", "Keep Up Next visible beside the library."],
    ["compactRows", "Compact song rows", "Fit more of large libraries on screen."],
    ["sidebarCollapsed", "Use compact sidebar", "Start with the icon rail."],
    ["alwaysOnTop", "Keep window on top", "Keep playback controls above other apps."],
    ["launchMiniPlayer", "Launch Mini Player", "Open the focused controller on startup."]
  ];

  return <section className="settings-page modern-settings">
    <header className="settings-hero">
      <div className="settings-hero-icon"><SlidersHorizontal size={25} /></div>
      <div><span className="eyebrow">Listening control center</span><h2>Make Kitsune feel like yours</h2><p>Tune every handoff, surface, and playback detail. Changes are saved automatically.</p></div>
      <div className="settings-health"><span><i /> Local only</span><span>{library.length} songs indexed</span></div>
    </header>

    <nav className="settings-section-nav" aria-label="Settings sections">
      <a href="#settings-transitions"><TimerReset size={15} /> Playback</a>
      <a href="#settings-sound"><Volume2 size={15} /> Sound</a>
      <a href="#settings-appearance"><Monitor size={15} /> Appearance</a>
      <a href="#settings-behavior"><ShieldCheck size={15} /> Behavior</a>
      <a href="#settings-library"><Database size={15} /> Library</a>
    </nav>

    <div className="settings-grid settings-grid-modern">
      <article id="settings-transitions" className="settings-panel transition-panel settings-wide">
        <div className="settings-title"><TimerReset size={22} /><div><h2>Playback transitions</h2><p>Every mode now guarantees that only one song is audible at a time.</p></div><span className="live-badge">Single audio</span></div>
        <div className="transition-modes" role="group" aria-label="Song transition mode">
          {[["crossfade","Smooth fade","Fade out, then start the next song"],["gapless","Gapless","Switch immediately at track end"],["off","Clean cut","Use a standard track change"]].map(([value,title,copy])=><button type="button" key={value} className={settings.transitionMode===value?"selected":""} onClick={()=>onUpdateSettings({transitionMode:value})}><strong>{title}</strong><small>{copy}</small></button>)}
        </div>
        <div className={`transition-controls${settings.transitionMode!=="crossfade"?" is-muted":""}`}>
          <label className="range-setting"><span><strong>Fade-out length</strong><small>The next song waits until this fade finishes.</small></span><output>{settings.crossfadeSeconds}s</output><input disabled={settings.transitionMode!=="crossfade"} type="range" min="1" max="12" value={settings.crossfadeSeconds} onChange={e=>onUpdateSettings({crossfadeSeconds:Number(e.target.value)})}/></label>
          <label className="setting-row select-row"><span><strong>Fade curve</strong><small>Choose a natural or evenly paced volume fade.</small></span><select disabled={settings.transitionMode!=="crossfade"} value={settings.crossfadeCurve} onChange={e=>onUpdateSettings({crossfadeCurve:e.target.value})}><option value="equalPower">Natural</option><option value="linear">Linear</option></select></label>
        </div>
        <div className="transition-subgrid">
          <label className="setting-row select-row"><span><strong>When skipping</strong><small>Use a quick handoff when you press Next.</small></span><select value={settings.skipTransition} onChange={e=>onUpdateSettings({skipTransition:e.target.value})}><option value="fade">Quick fade</option><option value="instant">Instant</option></select></label>
          <label className="range-setting compact"><span><strong>Play / pause softness</strong><small>Avoid sudden starts and stops.</small></span><output>{settings.playPauseFadeMs === 0 ? "Off" : `${settings.playPauseFadeMs}ms`}</output><input type="range" min="0" max="400" step="20" value={settings.playPauseFadeMs} onChange={e=>onUpdateSettings({playPauseFadeMs:Number(e.target.value)})}/></label>
        </div>
      </article>

      <article id="settings-sound" className="settings-panel">
        <div className="settings-title"><Volume2 size={22} /><div><h2>Sound</h2><p>Shape playback without touching your files.</p></div></div>
        <label className="setting-row select-row"><span><strong>Sound profile</strong><small>Gently shape the tone for the room or time of day.</small></span><select value={settings.audioProfile} onChange={e=>onUpdateSettings({audioProfile:e.target.value})}><option value="balanced">Balanced</option><option value="warm">Warm</option><option value="bright">Bright</option><option value="night">Night</option></select></label>
        <label className="setting-row select-row"><span><strong>Volume leveling</strong><small>Match tracks or preserve an album's dynamics.</small></span><select value={settings.normalizationMode} onChange={e=>onUpdateSettings({normalizationMode:e.target.value})}><option value="off">Off</option><option value="track">Per track</option><option value="album">Per album</option></select></label>
        <label className="setting-row select-row"><span><strong>Loading priority</strong><small>Original is the best everyday default.</small></span><select value={settings.qualityMode} onChange={e=>onUpdateSettings({qualityMode:e.target.value})}><option value="original">Original quality</option><option value="fast">Fast start</option><option value="memory">Lower memory</option></select></label>
      </article>

      <article id="settings-appearance" className="settings-panel">
        <div className="settings-title"><Monitor size={22} /><div><h2>Appearance</h2><p>A calmer player by day or an immersive one at night.</p></div></div>
        <div className="theme-choice" role="group" aria-label="Color theme"><button type="button" className={settings.theme==="dark"?"selected":""} onClick={()=>onUpdateSettings({theme:"dark"})}>Dark</button><button type="button" className={settings.theme==="light"?"selected":""} onClick={()=>onUpdateSettings({theme:"light"})}>Light</button></div>
        <label className="setting-row select-row"><span><strong>Now Playing visualizer</strong><small>Pick the motion style in the listening view.</small></span><select value={settings.visualizerMode} onChange={e=>onUpdateSettings({visualizerMode:e.target.value})}><option value="bars">Spectrum bars</option><option value="circular">Circular spectrum</option><option value="waveform">Waveform</option><option value="ambient">Ambient glow</option></select></label>
        <label className="range-setting compact"><span><strong>Visualizer energy</strong><small>How strongly it reacts to music.</small></span><output>{Math.round(settings.visualizerSensitivity*100)}%</output><input type="range" min="0.5" max="2" step="0.1" value={settings.visualizerSensitivity} onChange={e=>onUpdateSettings({visualizerSensitivity:Number(e.target.value)})}/></label>
        <label className="setting-row select-row"><span><strong>Accent source</strong><small>Use album artwork or a consistent color.</small></span><select value={settings.colorTheme} onChange={e=>onUpdateSettings({colorTheme:e.target.value})}><option value="automatic">Album artwork</option><option value="blue">Kitsune blue</option><option value="fixed">Custom color</option></select></label>
        {settings.colorTheme==="fixed"&&<label className="color-setting"><span><strong>Custom accent</strong><small>{settings.fixedAccent}</small></span><input type="color" value={settings.fixedAccent} onChange={e=>onUpdateSettings({fixedAccent:e.target.value})}/></label>}
        <label className="setting-row"><span><strong>Reduce visual effects</strong><small>Disable animation and artwork glow.</small></span><input type="checkbox" checked={settings.reducedEffects} onChange={e=>onUpdateSettings({reducedEffects:e.target.checked})}/></label>
      </article>

      <article id="settings-behavior" className="settings-panel">
        <div className="settings-title"><ShieldCheck size={22} /><div><h2>App behavior</h2><p>Set up the workspace you want every day.</p></div></div>
        {behaviorOptions.map(([key,title,copy])=><label className="setting-row" key={key}><span><strong>{title}</strong><small>{copy}</small></span><input type="checkbox" checked={settings[key]} onChange={e=>onUpdateSettings({[key]:e.target.checked})}/></label>)}
        <button className="secondary-button" onClick={()=>window.musicAPI?.mini?.open?.()}>Open Mini Player</button>
      </article>

      <article id="settings-library" className="settings-panel library-data-panel">
        <div className="settings-title"><Database size={22} /><div><h2>Library data</h2><p>Your collection stays on this device. Removing it here never deletes audio files.</p></div></div>
        <div className="settings-stats"><span><strong>{library.length}</strong> songs</span><span><strong>{albums.length}</strong> albums</span><span><strong>{playlists.length}</strong> playlists</span><span><strong>{likedTrackIds.length}</strong> liked</span><span><strong>{importedFolders}</strong> folders</span><span><strong>{formatDuration(totalDuration)}</strong> music</span><span><strong>{formatDuration(totalListeningSeconds)}</strong> listened</span><span><strong>{indexElapsed}</strong> scan time</span><span className="stat-wide"><strong>{indexCompleted}</strong> last indexed</span></div>
        <div className="settings-footer"><div className="shortcut-reference"><strong>Keyboard</strong><span><kbd>Space</kbd> Play / pause</span><span><kbd>←</kbd><kbd>→</kbd> Seek</span><span><kbd>Q</kbd> Queue</span><span><kbd>Ctrl K</kbd> Search</span></div><button className="danger-button" onClick={onClearLibrary} disabled={!library.length}><Trash2 size={18} /> Clear App Library</button></div>
      </article>
    </div>
  </section>;
}

function SettingsPage({ library, albums, playlists, likedTrackIds, totalListeningSeconds, indexStats, settings, onUpdateSettings, onClearLibrary }) {
  const totalDuration = library.reduce((sum, track) => sum + (track.duration || 0), 0);
  const importedFolders = new Set(library.map((track) => track.folderRoot).filter(Boolean)).size;
  const indexCompleted = indexStats?.completedAt ? formatDateTime(indexStats.completedAt) : "Never";
  const indexElapsed = indexStats?.elapsedMs ? `${(indexStats.elapsedMs / 1000).toFixed(1)}s` : "0.0s";

  return (
    <section className="settings-page">
      <div className="settings-grid">
        <div className="settings-panel">
          <div className="settings-title">
            <ShieldCheck size={22} />
            <div>
              <h2>Library Safety</h2>
              <p>Remove actions only clean the app library. They never delete music files from disk.</p>
            </div>
          </div>
          <label className="setting-row">
            <span>
              <strong>Confirm before removing</strong>
              <small>Ask before removing songs, albums, or the full app library.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.confirmBeforeRemove}
              onChange={(event) => onUpdateSettings({ confirmBeforeRemove: event.target.checked })}
            />
          </label>
          <label className="setting-row">
            <span>
              <strong>Open queue by default</strong>
              <small>Keep the next-up panel visible when the app starts.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.showQueueByDefault}
              onChange={(event) => onUpdateSettings({ showQueueByDefault: event.target.checked })}
            />
          </label>
          <label className="setting-row">
            <span>
              <strong>Compact library rows</strong>
              <small>Show denser song rows for large collections.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.compactRows}
              onChange={(event) => onUpdateSettings({ compactRows: event.target.checked })}
            />
          </label>
          <label className="setting-row">
            <span>
              <strong>Collapse sidebar</strong>
              <small>Show navigation as an icon rail and use playlist covers as playlist buttons.</small>
            </span>
            <input
              type="checkbox"
              checked={settings.sidebarCollapsed}
              onChange={(event) => onUpdateSettings({ sidebarCollapsed: event.target.checked })}
            />
          </label>
        </div>

        <div className="settings-panel">
          <div className="settings-title">
            <Database size={22} />
            <div>
              <h2>Library Data</h2>
              <p>Current local index and cleanup tools.</p>
            </div>
          </div>
          <div className="settings-stats">
            <span><strong>{library.length}</strong> songs</span>
            <span><strong>{albums.length}</strong> albums</span>
            <span><strong>{playlists.length}</strong> playlists</span>
            <span><strong>{likedTrackIds.length}</strong> liked</span>
            <span><strong>{importedFolders}</strong> folders</span>
            <span><strong>{formatDuration(totalDuration)}</strong> music length</span>
            <span><strong>{formatDuration(totalListeningSeconds)}</strong> listened</span>
            <span><strong>{indexElapsed}</strong> last index</span>
            <span><strong>{indexCompleted}</strong> indexed on</span>
          </div>
          <button className="danger-button" onClick={onClearLibrary} disabled={!library.length}>
            <Trash2 size={18} /> Clear App Library
          </button>
        </div>

        <div className="settings-panel">
          <div className="settings-title">
            <Volume2 size={22} />
            <div>
              <h2>Audio</h2>
              <p>Choose a listening profile and how aggressively the app should prepare local files.</p>
            </div>
          </div>
          <label className="setting-row select-row">
            <span>
              <strong>Music type</strong>
              <small>Balanced is neutral. Warm softens the feel. Bright favors detail.</small>
            </span>
            <select
              value={settings.audioProfile}
              onChange={(event) => onUpdateSettings({ audioProfile: event.target.value })}
            >
              <option value="balanced">Balanced</option>
              <option value="warm">Warm</option>
              <option value="bright">Bright</option>
              <option value="night">Night</option>
            </select>
          </label>
          <label className="setting-row select-row">
            <span>
              <strong>Quality mode</strong>
              <small>Original keeps source quality. Fast start prioritizes quicker loading.</small>
            </span>
            <select
              value={settings.qualityMode}
              onChange={(event) => onUpdateSettings({ qualityMode: event.target.value })}
            >
              <option value="original">Original quality</option>
              <option value="fast">Fast start</option>
              <option value="memory">Lower memory</option>
            </select>
          </label>
          <label className="setting-row select-row">
            <span><strong>Theme</strong><small>Use the dark player or a brighter daytime surface.</small></span>
            <select value={settings.theme} onChange={(event) => onUpdateSettings({ theme: event.target.value })}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label className="setting-row select-row"><span><strong>Visualizer</strong><small>Choose the real-time Now Playing display.</small></span><select value={settings.visualizerMode} onChange={e=>onUpdateSettings({visualizerMode:e.target.value})}><option value="bars">Bars</option><option value="circular">Circular spectrum</option><option value="waveform">Waveform</option><option value="ambient">Ambient glow</option></select></label>
          <label className="setting-row select-row"><span><strong>Now Playing colors</strong><small>Use album artwork colors or the Kitsune blue theme.</small></span><select value={settings.colorTheme} onChange={e=>onUpdateSettings({colorTheme:e.target.value})}><option value="automatic">Automatic artwork</option><option value="blue">App blue</option><option value="fixed">Fixed color</option></select></label>
          <label className="setting-row select-row"><span><strong>Visualizer sensitivity</strong><small>Adjust how strongly the display reacts.</small></span><input type="range" min="0.5" max="2" step="0.1" value={settings.visualizerSensitivity} onChange={e=>onUpdateSettings({visualizerSensitivity:Number(e.target.value)})}/></label>
          <label className="setting-row select-row"><span><strong>Crossfade</strong><small>Blend adjacent songs from 0 to 12 seconds.</small></span><input type="range" min="0" max="12" value={settings.crossfadeSeconds} onChange={e=>onUpdateSettings({crossfadeSeconds:Number(e.target.value)})}/></label>
          <label className="setting-row select-row"><span><strong>Normalization</strong><small>Prepare consistent playback volume without changing files.</small></span><select value={settings.normalizationMode} onChange={e=>onUpdateSettings({normalizationMode:e.target.value})}><option value="off">Off</option><option value="track">Track</option><option value="album">Album</option></select></label>
          <label className="setting-row"><span><strong>Reduced visual effects</strong><small>Stop animated visualizers and expensive glow effects.</small></span><input type="checkbox" checked={settings.reducedEffects} onChange={e=>onUpdateSettings({reducedEffects:e.target.checked})}/></label>
          <label className="setting-row"><span><strong>Always on top</strong><small>Keep the player above other windows.</small></span><input type="checkbox" checked={settings.alwaysOnTop} onChange={e=>onUpdateSettings({alwaysOnTop:e.target.checked})}/></label>
          <label className="setting-row"><span><strong>Launch Mini Player</strong><small>Open the compact controller when Kitsune starts.</small></span><input type="checkbox" checked={settings.launchMiniPlayer} onChange={e=>onUpdateSettings({launchMiniPlayer:e.target.checked})}/></label>
          <button className="secondary-button" onClick={()=>window.musicAPI?.mini?.open?.()}>Open Mini Player</button>
          <div className="shortcut-reference">
            <strong>Keyboard shortcuts</strong>
            <span><kbd>Space</kbd> Play/pause</span><span><kbd>←</kbd><kbd>→</kbd> Seek 5 seconds</span>
            <span><kbd>Q</kbd> Queue</span><span><kbd>S</kbd> Shuffle</span><span><kbd>Ctrl K</kbd> Search</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function MetadataEditor({ track, onClose, onSave, onReset }) {
  const [draft,setDraft]=useState({title:track.title||"",artist:displayArtists(track),album:track.album||"",albumArtist:track.albumArtist||"",year:track.year||"",genre:track.genre||"",trackNumber:track.trackNumber||"",discNumber:track.discNumber||"",mood:track.mood||"",artworkPath:track.artworkPath||"",artworkUrl:track.artworkUrl||""});
  const fields=[["title","Title"],["artist","Artists (comma separated)"],["album","Album"],["albumArtist","Album artist"],["year","Year"],["genre","Genre"],["trackNumber","Track number"],["discNumber","Disc number"],["mood","Mood"]];
  const chooseArtwork=async()=>{const image=await window.musicAPI?.pickPlaylistImage?.();if(image)setDraft({...draft,artworkPath:image.path,artworkUrl:image.url});};
  return <div className="modal-backdrop" onMouseDown={onClose}><section className="metadata-editor" onMouseDown={e=>e.stopPropagation()}><header><div><span className="eyebrow">App-only metadata</span><h2>Edit {track.title}</h2></div><button onClick={onClose}><X/></button></header><div className="metadata-grid">{fields.map(([key,label])=><label key={key}><span>{label}</span><input value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}</div><button className="secondary-button" onClick={chooseArtwork}><ImagePlus size={16}/> Choose artwork override</button><p>Your original music file will not be modified.</p><footer><button className="danger-button" onClick={()=>onReset(track.id)}>Reset to file metadata</button><button onClick={()=>onSave(track.id,draft)}>Save overrides</button></footer></section></div>;
}

function LibraryHealth({ library, onEdit, onRemove }) {
  const missing=library.filter(t=>t.availability==="missing"), artwork=library.filter(t=>!t.artworkPath&&!t.artworkUrl), incomplete=library.filter(t=>(t.metadataCompleteness??0)<4), duplicates=findDuplicateGroups(library);
  return <section className="health-page"><div className="page-heading"><span className="eyebrow">Safe local cleanup</span><h2>Library Health</h2><p>Review issues without touching source audio files.</p></div><div className="health-summary"><article><strong>{missing.length}</strong><span>Missing files</span></article><article><strong>{artwork.length}</strong><span>Missing artwork</span></article><article><strong>{incomplete.length}</strong><span>Incomplete metadata</span></article><article><strong>{duplicates.length}</strong><span>Duplicate groups</span></article></div>{duplicates.map((group,index)=>{const preferred=recommendDuplicate(group);return <section className="duplicate-group" key={index}><h3>Duplicate group {index+1}</h3>{group.map(track=><div key={track.id}><span><strong>{track.title}</strong><small>{track.path}{track.id===preferred?.id?" · Recommended copy":""}</small></span><button onClick={()=>onEdit(track)}><Pencil size={15}/> Edit</button>{track.id!==preferred?.id&&<button onClick={()=>onRemove(track)}><Trash2 size={15}/> Remove from app</button>}</div>)}</section>})}{!duplicates.length&&<p className="empty-note">No duplicate groups found. Your library looks tidy.</p>}</section>;
}

function StatisticsPage({ library, events, legacySeconds, range, onRange }) {
  const stats=useMemo(()=>listeningStats(events??[],library,range),[events,library,range]);
  return <section className="stats-page"><div className="page-heading"><span className="eyebrow">Private and on-device</span><h2>Listening Statistics</h2><select value={range} onChange={e=>onRange(e.target.value==="all"?Infinity:Number(e.target.value))}><option value={7}>7 days</option><option value={30}>30 days</option><option value={365}>12 months</option><option value="all">All time</option></select></div><div className="health-summary"><article><strong>{formatDuration(stats.seconds)}</strong><span>Listening time</span></article><article><strong>{stats.plays}</strong><span>Qualified plays</span></article><article><strong>{stats.skips}</strong><span>Skips</span></article><article><strong>{stats.currentStreak}</strong><span>Day streak</span></article></div><div className="stats-columns"><article><h3>Favorite artists</h3>{stats.favoriteArtists.map(([name,seconds])=><p key={name}><strong>{name||"Unknown"}</strong><span>{formatDuration(seconds)}</span></p>)}</article><article><h3>Top genres</h3>{stats.genres.map(([name,seconds])=><p key={name}><strong>{name}</strong><span>{formatDuration(seconds)}</span></p>)}</article><article><h3>Summary</h3><p><strong>Longest streak</strong><span>{stats.longestStreak} days</span></p><p><strong>Legacy listening total</strong><span>{formatDuration(legacySeconds)}</span></p></article></div></section>;
}

function TrackTable({ tracks, playlists, activePlaylist, activeTrackId, likedTrackIds, onPlay, onToggleLike, onRemoveTrack, onAddToPlaylist, onRemoveFromPlaylist, onAddToQueue, onLocateTrack, onEdit }) {
  const [addPanelTrackId, setAddPanelTrackId] = useState(null);
  const addablePlaylists = playlists.filter((playlist) => !["favorites", "liked songs"].includes(playlist.name.trim().toLowerCase()));

  function addAndClose(playlistId, trackId) {
    onAddToPlaylist(playlistId, trackId);
    setAddPanelTrackId(null);
  }

  return (
    <section className="table-wrap">
      <div className="table-head">
        <span>#</span>
        <span>Title</span>
        <span>Album</span>
        <span>Date Added</span>
        <span className="actions-heading"><Clock3 size={16} /> Actions</span>
      </div>
      <div className="track-list">
        {tracks.map((track, index) => (
          <div key={track.id} className={`${activeTrackId === track.id ? "track-row playing" : "track-row"}${track.availability === "missing" ? " unavailable" : ""}`} onDoubleClick={() => track.availability !== "missing" && onPlay(track, tracks)}>
            <button className="row-index" onClick={() => track.availability !== "missing" && onPlay(track, tracks)} title={track.availability === "missing" ? "File unavailable" : "Play"}>
              <span>{index + 1}</span>
              <Play size={16} fill="currentColor" />
            </button>
            <div className="track-title">
              <img src={artworkSourceFor(track)} alt="" />
              <div>
                <strong>{track.title}</strong>
                <span>{track.availability === "missing" ? "File unavailable — locate it to reconnect" : displayArtists(track)}</span>
              </div>
            </div>
            <span className="muted album-name"><Album size={15} /> {track.album}</span>
            <span className="muted">{formatDate(track.dateAdded)}</span>
            <div className="duration-cell">
              <button
                className={likedTrackIds.includes(track.id) ? "liked" : ""}
                onClick={() => onToggleLike(track.id)}
                title={likedTrackIds.includes(track.id) ? "Unlike" : "Like"}
              >
                <Heart size={15} fill={likedTrackIds.includes(track.id) ? "currentColor" : "none"} />
              </button>
              <span>{formatDuration(track.duration)}</span>
              {onEdit && <button onClick={() => onEdit(track)} title="Edit app metadata"><Pencil size={15}/></button>}
              {activePlaylist ? (
                <button className="playlist-remove-action" onClick={() => onRemoveFromPlaylist(activePlaylist.id, track.id)} title="Remove from playlist"><Trash2 size={15} /></button>
              ) : (
                <>
                  {track.availability === "missing" ? <button onClick={() => onLocateTrack(track)} title="Locate file"><FolderPlus size={15} /></button> : <>
                    <button onClick={() => onAddToQueue(track, "next")} title="Play next"><SkipForward size={15} /></button>
                    <button onClick={() => onAddToQueue(track, "end")} title="Add to end"><ListPlus size={15} /></button>
                  </>}
                  <button onClick={() => onRemoveTrack(track)} title="Remove from app library"><Trash2 size={15} /></button>
                  <div className="add-playlist-wrap">
                    <button
                      className={addPanelTrackId === track.id ? "add-playlist-trigger open" : "add-playlist-trigger"}
                      onClick={() => setAddPanelTrackId((id) => id === track.id ? null : track.id)}
                      title="Add to playlist"
                    >
                      <Plus size={15} />
                    </button>
                    {addPanelTrackId === track.id && (
                      <div className="add-playlist-panel">
                        <div className="add-panel-title">
                          <strong>Add to playlist</strong>
                          <button onClick={() => setAddPanelTrackId(null)} title="Close"><X size={14} /></button>
                        </div>
                        <div className="add-panel-list">
                          {addablePlaylists.map((playlist) => {
                            const alreadyAdded = playlist.trackIds.includes(track.id);
                            return (
                              <button
                                key={playlist.id}
                                className={alreadyAdded ? "added" : ""}
                                disabled={alreadyAdded}
                                onClick={() => addAndClose(playlist.id, track.id)}
                              >
                                <span className="playlist-option-art">
                                  {playlist.imageUrl ? <img src={playlist.imageUrl} alt="" /> : <ListMusic size={18} />}
                                </span>
                                <span className="playlist-option-copy">
                                  <strong>{playlist.name}</strong>
                                  <small>{alreadyAdded ? "Added" : `${playlist.trackIds.length} songs`}</small>
                                </span>
                              </button>
                            );
                          })}
                          {!addablePlaylists.length && (
                            <p className="add-empty-note">Create a playlist first. Use the heart button for liked songs.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
        {!tracks.length && (
          <div className="empty-library">
            <Music2 size={48} />
            <h2>No tracks found</h2>
            <p>Import files or a folder, then use search to filter your local library.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function MiniPlayer() {
  const [playback,setPlayback]=useState(null);
  useEffect(()=>window.musicAPI?.mini?.onState?.(setPlayback),[]);
  const command=(value)=>window.musicAPI?.mini?.command?.(value);
  return <main className="mini-player"><img src={artworkSourceFor(playback?.track)} alt=""/><div className="mini-copy"><strong>{playback?.track?.title||"Nothing playing"}</strong><span>{playback?.track?displayArtists(playback.track):"Kitsune Music Player"}</span><progress max={playback?.duration||1} value={playback?.currentTime||0}/><div><button onClick={()=>command("previous")}><SkipBack/></button><button className="mini-play" onClick={()=>command("play-pause")}>{playback?.isPlaying?<Pause/>:<Play/>}</button><button onClick={()=>command("next")}><SkipForward/></button><button className={playback?.liked?"liked":""} onClick={()=>command("like")}><Heart fill={playback?.liked?"currentColor":"none"}/></button></div></div><button className="mini-close" onClick={()=>window.musicAPI?.mini?.close?.()}><X/></button></main>;
}

const miniMode=new URLSearchParams(window.location.search).get("mini")==="1";
createRoot(document.getElementById("root")).render(miniMode?<MiniPlayer/>:<App/>);
