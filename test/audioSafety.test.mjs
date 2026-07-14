import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("playback uses exactly one HTML audio element", async () => {
  const source = await readFile(new URL("../src/main.jsx", import.meta.url), "utf8");
  const audioConstructors = source.match(/new Audio\s*\(/g) ?? [];

  assert.equal(audioConstructors.length, 1);
  assert.doesNotMatch(source, /audioPoolRef|crossfadePlayers|activeAudioIndexRef/);
});

test("track changes stop the current audio before replacing its source", async () => {
  const source = await readFile(new URL("../src/main.jsx", import.meta.url), "utf8");
  const pausePosition = source.indexOf("audio.pause();", source.indexOf("async function playTrack"));
  const sourcePosition = source.indexOf("audio.src = mediaSourceFor(track);", source.indexOf("async function playTrack"));

  assert.ok(pausePosition > -1, "playTrack must pause the current audio");
  assert.ok(sourcePosition > pausePosition, "playTrack must pause before loading the next source");
});
