import assert from "node:assert/strict";
import test from "node:test";
import { TRACKS, listSentenceIds } from "../js/data.js";
import { exportScores, mergeScores, practiceQueue } from "../js/practice.js";
import { STORAGE_KEY, emptyProgress, loadProgress, saveProgress } from "../js/storage.js";

const original = TRACKS.flatMap(listSentenceIds);
const hidden = ["ja","en"].flatMap(track => [6,7,8].flatMap(lesson =>
  ["01","02","03","04"].map(n => [track,lesson,n].join("-"))));
const row = id => ({
  id, bestScore: 92,
  attempts: [{score:92,source:"recognition",at:"2026-01-01T00:00:00.000Z"}],
});
const file = ids => JSON.stringify({format:"pronounce.scores.v1", rows:ids.map(row)});

test("v9 retains all 104 scores while the practice queue shows only original lessons", () => {
  assert.equal(original.length, 80);
  const all = original.concat(hidden);
  const merged = mergeScores(emptyProgress(), file(all));
  assert.equal(merged.count, 104);
  const storage = new Map();
  const api = { getItem:key => storage.get(key), setItem:(key,val) => storage.set(key,val) };
  saveProgress(api, merged.next);
  const loaded = loadProgress(api);
  assert.equal(Object.keys(loaded.sentences).length, 104);
  assert.ok(practiceQueue(loaded).every(entry => original.includes(entry.sentence.id)));
  loaded.sentences["ja-8-04"].attempts[0].recognized = "private transcript";
  const json = exportScores(loaded);
  assert.doesNotMatch(json, /private|recognized/);
  assert.deepEqual(JSON.parse(json), JSON.parse(file(all)));
  assert.deepEqual(mergeScores(loaded,json).next, loaded);
});

test("no additional transfer IDs, partial invalid writes or invalid scores", () => {
  const data = mergeScores(emptyProgress(),file(["ja-8-04"])).next;
  const before = JSON.stringify(data);
  for (const id of ["ja-6-05", "en-9-01", "ja-7-1", "fr-6-01", "__proto__", "en-7-04\n", ["ja-6-01"]]) {
    assert.throws(() => mergeScores(data,file(["en-6-02", id])));
  }
  assert.throws(() => mergeScores(data,file(["en-6-01","en-6-01"])));
  assert.throws(() => mergeScores(data,file(["en-7-04"]).replace("92","101")));
  assert.equal(JSON.stringify(data),before);
});

test("a v8 English lesson bookmark falls back to English without overwriting the cursor", async () => {
  const stored = mergeScores(emptyProgress(), file(["en-6-01"])).next;
  stored.current = {trackId:"en", lessonId:"en-6", index:2};
  stored.lastTrack = "en";
  const events = {};
  const on = (name, fn) => { events[name] = fn; };
  const root = {classList:{add(){}}, innerHTML:"", querySelector:()=>({}), addEventListener:on};
  globalThis.localStorage = {
    getItem:key => key===STORAGE_KEY ? JSON.stringify(stored) : null,
    setItem(){ assert.fail("a fallback view must not save"); }
  };
  globalThis.document = {getElementById:id => id==="app" ? root : null, querySelector:()=>null};
  globalThis.window = {addEventListener:on, setInterval:()=>1, clearInterval(){}};
  globalThis.location = {hash:"#/practice/en/en-6/2"};
  Object.defineProperty(globalThis, "navigator", {configurable:true,value:{}});
  await import("../js/app.js");
  assert.match(document.title, /레슨/);
  assert.match(root.innerHTML, /data-track="en" data-lesson="en-1"/);
  assert.doesNotMatch(root.innerHTML, /data-lesson="en-6"/);
  location.hash="#/";
  events.hashchange();
  assert.match(root.innerHTML, /#\/practice\/en\/en-1\//);
});
