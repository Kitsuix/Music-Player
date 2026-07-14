import test from "node:test";
import assert from "node:assert/strict";
import { migrateState, STATE_VERSION } from "../src/state.js";
import { insertQueue, moveQueue, queueTrackId, stableShuffle } from "../src/queue.js";

test("migrates v1 state without changing track or playlist ids", () => {
  const migrated = migrateState({ library: [{ id: "track-1", path: "song.mp3" }], playlists: [{ id: "list-1", name: "Mix", trackIds: ["track-1"] }], queue: ["track-1"] });
  assert.equal(migrated.version, STATE_VERSION);
  assert.equal(migrated.library[0].id, "track-1");
  assert.equal(migrated.playlists[0].id, "list-1");
  assert.equal(queueTrackId(migrated.queue[0]), "track-1");
  assert.deepEqual(migrated.trackOverrides, {});
  assert.deepEqual(migrated.listeningEvents, []);
  assert.equal(migrated.settings.crossfadeSeconds, 4);
  assert.equal(migrated.settings.transitionMode, "crossfade");
  assert.equal(migrated.settings.crossfadeCurve, "equalPower");
});

test("queue permits duplicates and reorders by entry id", () => {
  let queue = insertQueue([], "track-1");
  queue = insertQueue(queue, "track-1", "next");
  assert.equal(queue.length, 2);
  const moved = moveQueue(queue, queue[0].id, 1);
  assert.equal(moved[1].id, queue[0].id);
});

test("stable shuffle visits every supplied track exactly once", () => {
  const shuffled = stableShuffle(["a", "b", "c", "d"], () => 0.25);
  assert.deepEqual([...shuffled].sort(), ["a", "b", "c", "d"]);
});
