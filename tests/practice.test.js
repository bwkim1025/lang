import test from "node:test";
import assert from "node:assert/strict";
import { TRACKS, listSentenceIds } from "../js/data.js";
import { emptyProgress, recordAttempt } from "../js/storage.js";
import { buildStats } from "../js/stats.js";
import { practiceQueue, exportScores, mergeScores, weekSummary } from "../js/practice.js";

const [a, b] = TRACKS.map(listSentenceIds);
const sample = (day, score) => ({
  at: new Date(2026, 5, day, 12).toISOString(),
  score, source: "recognition", recognized: "private transcript",
});

test("two languages, last score rather than lifetime best, and no duplicate rows", () => {
  let p = emptyProgress();
  const first = practiceQueue(p);
  assert.deepEqual(first.map((r) => r.track.id), ["ja","en","ja","en"]);
  assert.ok(first.every((r) => !r.review));
  p = recordAttempt(p, a[1], sample(1, 100));
  p = recordAttempt(p, a[1], sample(2, 40));
  p = recordAttempt(p, a[2], sample(2, 70));
  p = recordAttempt(p, b[1], sample(2, 60));
  assert.deepEqual(practiceQueue(p).map((r) => r.sentence.id), [a[1], b[1], a[0], b[0]]);
  for (const id of a.concat(b)) p = recordAttempt(p, id, sample(3, 90));
  assert.equal(new Set(practiceQueue(p).map((r) => r.sentence.id)).size, 4);
  assert.ok(practiceQueue(p).every((r) => r.review));
});

test("weekly summary only reports counts and deduplicates each sentence per day", () => {
  let p = recordAttempt(emptyProgress(), a[0], sample(2, 40));
  p = recordAttempt(p, a[0], sample(2, 80));
  p = recordAttempt(p, b[0], sample(3, 80));
  const summary = weekSummary(buildStats(p, new Date(2026,5,5)));
  assert.equal(summary, "최근 7일 중 2일 연습 · 하루씩 합산한 문장 수 2개");
});

test("file uses a whitelist, supports round trip, and keeps device settings", () => {
  const source = recordAttempt(emptyProgress(), a[0], { ...sample(2, 80), blob: "private" });
  source.current = { trackId: "ja", index: 1 };
  source.sentences[a[0]].extra = "private";
  const text = exportScores(source);
  assert.doesNotMatch(text, /private|recognized|blob|current|extra/);
  const restored = mergeScores({ ...emptyProgress(), speed: 1 }, text);
  assert.equal(restored.count, 1);
  assert.equal(exportScores(restored.next), text);
  assert.equal(restored.next.speed, 1);
  assert.equal(restored.next.current, null);
  assert.deepEqual(mergeScores(source, text).next, source);
});

test("merge keeps latest five, lifetime best and existing texts", () => {
  let p = recordAttempt(emptyProgress(), b[0], sample(1, 100));
  for (let i = 2; i <= 5; i++) p = recordAttempt(p, b[0], sample(i, 65));
  const local = recordAttempt(emptyProgress(), b[0], sample(6, 60));
  const { next } = mergeScores(local, exportScores(p));
  const saved = next.sentences[b[0]];
  assert.equal(saved.bestScore, 100);
  assert.equal(saved.attempts.length, 5);
  assert.equal(saved.attempts.at(-1).recognized, "private transcript");
  assert.deepEqual(mergeScores(next, exportScores(p)).next, next);
  assert.equal(local.sentences[b[0]].attempts.length, 1);
});

test("invalid files cannot partly overwrite scores or inject HTML", () => {
  const p = recordAttempt(emptyProgress(), b[0], sample(2, 80));
  const input = exportScores(p);
  const item = JSON.parse(input).rows[0];
  const bad = ["not json", "x".repeat(512 * 1024 + 1), "{}", input.replace(".v1", ".v2"),
    input.replace(b[0], "__proto__"), input.replace("80", "999"), input.replace("T", "X"),
    input.replace("recognition", "<span>"), JSON.stringify({format:"pronounce.scores.v1", rows:[item,item]})];
  for (const value of bad) assert.throws(() => mergeScores(p, value));
  assert.equal(exportScores(p), input);
});
