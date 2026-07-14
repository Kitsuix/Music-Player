import { createQueueEntry } from "./state.js";

export const queueTrackId = (entry) => typeof entry === "string" ? entry : entry?.trackId;

export function queueFromTracks(trackIds, source = "scope") {
  return trackIds.filter(Boolean).map((trackId) => createQueueEntry(trackId, source));
}

export function insertQueue(queue, trackId, position = "end") {
  const entry = createQueueEntry(trackId, position === "next" ? "play-next" : "manual");
  return position === "next" ? [entry, ...queue] : [...queue, entry];
}

export function moveQueue(queue, entryId, targetIndex) {
  const from = queue.findIndex((entry) => entry.id === entryId);
  if (from < 0) return queue;
  const bounded = Math.max(0, Math.min(queue.length - 1, targetIndex));
  const next = [...queue];
  const [entry] = next.splice(from, 1);
  next.splice(bounded, 0, entry);
  return next;
}

export function stableShuffle(trackIds, random = Math.random) {
  const result = [...trackIds];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}
