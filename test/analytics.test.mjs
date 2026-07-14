import test from "node:test";
import assert from "node:assert/strict";
import { listeningStats, qualifiesAsPlay } from "../src/analytics.js";
import { buildKitsuneMixes } from "../src/mixes.js";

test("play qualification and weekly statistics", () => {
  assert.equal(qualifiesAsPlay({listenedSeconds:30},200), true);
  const now = new Date("2026-07-10T12:00:00Z");
  const events = [{trackId:"1",startedAt:"2026-07-10T10:00:00Z",endedAt:"2026-07-10T10:12:00Z",listenedSeconds:720,reason:"completed"}];
  const stats = listeningStats(events,[{id:"1",artist:"Kitsu",genre:"Ambient",duration:180}],7,now);
  assert.equal(stats.plays,1); assert.equal(stats.currentStreak,1); assert.equal(stats.favoriteArtists[0][0],"Kitsu");
});

test("mixes explain results and cap each artist", () => {
  const tracks = Array.from({length:6},(_,i)=>({id:String(i),title:`Song ${i}`,artist:"Kitsu",genre:"Ambient",dateAdded:"2026-07-09"}));
  const mix = buildKitsuneMixes(tracks,{events:[],likedTrackIds:[]}).find((item)=>item.id==="fresh");
  assert.equal(mix.items.length,3); assert.ok(mix.items.every((item)=>item.reason));
});
