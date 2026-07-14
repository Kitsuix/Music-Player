const moodGenres = { night:["ambient","lofi","jazz","classical"], energy:["dance","electronic","rock","metal","pop"], comfort:["acoustic","folk","soul","r&b","indie"] };

function signals(track, context) {
  const events = context.events.filter((event) => event.trackId === track.id);
  return { plays: events.filter((event) => event.reason === "completed").length, skips: events.filter((event) => event.reason === "skipped").length, liked: context.likedTrackIds.includes(track.id), daysOld: (Date.now() - new Date(track.dateAdded || 0).getTime()) / 86400000 };
}

function select(tracks, score, limit = 30) {
  const artists = new Map();
  return tracks.map((track) => ({ track, ...score(track) })).filter((item) => item.score > 0).sort((a,b) => b.score-a.score).filter((item) => { const artist = item.track.artist || "Unknown"; const count = artists.get(artist) ?? 0; if (count >= 3) return false; artists.set(artist,count+1); return true; }).slice(0,limit);
}

export function buildKitsuneMixes(tracks, context = {}) {
  const ctx = { events: context.events ?? [], likedTrackIds: context.likedTrackIds ?? [] };
  const genre = (track) => String(track.genre || "").toLowerCase();
  return [
    { id:"fresh", name:"Fresh Finds", items:select(tracks,(t)=>{const s=signals(t,ctx);return {score:s.daysOld < 30 ? 60-s.daysOld-s.skips*8 : 0, reason:"Recently added to your library"};}) },
    { id:"forgotten", name:"Forgotten Favorites", items:select(tracks,(t)=>{const s=signals(t,ctx);return {score:s.liked && s.plays < 2 ? 45-s.plays*10 : 0, reason:"Liked, but rarely played"};}) },
    { id:"night", name:"Late Night", items:select(tracks,(t)=>({score:moodGenres.night.some(g=>genre(t).includes(g))||t.mood==="night"?35:0,reason:"Calm late-night mood"})) },
    { id:"energy", name:"High Energy", items:select(tracks,(t)=>({score:moodGenres.energy.some(g=>genre(t).includes(g))||t.mood==="energy"?35:0,reason:"High-energy genre or mood"})) },
    { id:"comfort", name:"Comfort Tracks", items:select(tracks,(t)=>{const s=signals(t,ctx);return {score:(s.liked?25:0)+(moodGenres.comfort.some(g=>genre(t).includes(g))?20:0)+s.plays*2-s.skips*5,reason:"A familiar favorite"};}) }
  ];
}
