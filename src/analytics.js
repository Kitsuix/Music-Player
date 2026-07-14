export function qualifiesAsPlay(event, duration = 0) {
  return (event.listenedSeconds ?? 0) >= Math.min(30, Math.max(1, duration * 0.5));
}

export function listeningStats(events, library, rangeDays = 7, now = new Date()) {
  const cutoff = rangeDays === Infinity ? 0 : now.getTime() - rangeDays * 86400000;
  const filtered = events.filter((event) => !event.legacy && new Date(event.endedAt ?? event.startedAt).getTime() >= cutoff);
  const byTrack = new Map(library.map((track) => [track.id, track]));
  const days = new Map(), artists = new Map(), genres = new Map();
  let seconds = 0, plays = 0, skips = 0;
  for (const event of filtered) {
    const listened = event.listenedSeconds ?? 0;
    seconds += listened;
    if (event.reason === "skipped") skips++;
    const track = byTrack.get(event.trackId);
    if (track && qualifiesAsPlay(event, track.duration)) plays++;
    const day = String(event.endedAt ?? event.startedAt).slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + listened);
    if (track) {
      artists.set(track.artist, (artists.get(track.artist) ?? 0) + listened);
      if (track.genre) genres.set(track.genre, (genres.get(track.genre) ?? 0) + listened);
    }
  }
  const qualified = [...days].filter(([, value]) => value >= 600).map(([day]) => day).sort();
  let longestStreak = 0, streak = 0, prior = null;
  for (const day of qualified) {
    const date = new Date(`${day}T12:00:00`);
    streak = prior && (date - prior) / 86400000 === 1 ? streak + 1 : 1;
    longestStreak = Math.max(longestStreak, streak); prior = date;
  }
  const today = now.toISOString().slice(0, 10), yesterday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
  let currentStreak = qualified.includes(today) || qualified.includes(yesterday) ? streak : 0;
  const top = (map) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { seconds, plays, skips, days: [...days], favoriteArtists: top(artists), genres: top(genres), currentStreak, longestStreak };
}

export function createListeningEvent({ trackId, startedAt, listenedSeconds, reason, source }) {
  return { id: crypto.randomUUID(), trackId, startedAt, endedAt: new Date().toISOString(), listenedSeconds: Math.max(0, Math.round(listenedSeconds)), reason, source: source ?? "Library" };
}
