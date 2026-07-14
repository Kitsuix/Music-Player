import test from "node:test";
import assert from "node:assert/strict";
import { duplicateKey, evaluateRules, findDuplicateGroups, recommendDuplicate, resolveTrack } from "../src/smartLibrary.js";

const tracks = [
  { id:"1", title:"Moon", artist:"Kitsu", album:"Night", genre:"Ambient", duration:180, year:2025, availability:"available", dateAdded:"2026-07-01" },
  { id:"2", title:"Moon!", artist:"Kitsu", album:"Single", genre:"Ambient", duration:181, year:2026, availability:"available", dateAdded:"2026-07-02" },
  { id:"3", title:"Dawn", artist:"Fox", genre:"Pop", duration:220, availability:"missing", dateAdded:"2025-01-01" }
];

test("smart rules combine fields and user context", () => {
  assert.deepEqual(evaluateRules(tracks, [{ field:"genre", operator:"equals", value:"ambient" }, { field:"liked", operator:"is", value:true }], { likedTrackIds:["1"] }).map((track)=>track.id), ["1"]);
});

test("duplicate key normalizes punctuation and duration tolerance", () => {
  assert.equal(duplicateKey(tracks[0]), duplicateKey(tracks[1]));
  assert.equal(findDuplicateGroups(tracks).length, 1);
});

test("availability rules identify missing files", () => {
  assert.deepEqual(evaluateRules(tracks, [{ field:"available", operator:"is", value:false }]).map((track)=>track.id), ["3"]);
});

test("nested any/all rules and metadata overrides", () => {
  const group = { match:"all", rules:[{ match:"any", rules:[{field:"genre",operator:"equals",value:"pop"},{field:"liked",operator:"is",value:true}] },{field:"available",operator:"is",value:true}] };
  assert.deepEqual(evaluateRules(tracks, group, {likedTrackIds:["1"]}).map((track)=>track.id), ["1"]);
  assert.equal(resolveTrack(tracks[0], {"1":{title:"Moonlight"}}).title, "Moonlight");
  assert.equal(recommendDuplicate([{...tracks[0],metadataCompleteness:3},{...tracks[1],metadataCompleteness:6}]).id,"2");
});
