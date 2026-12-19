import assert from "node:assert/strict";
import test from "node:test";
import { TRACKS, listSentenceIds, surfaceText } from "../js/data.js";
import { evaluateAttempt, splitEnglishDisplay } from "../js/diff.js";
import { exportScores, mergeScores, practiceQueue } from "../js/practice.js";
import { emptyProgress, recordAttempt } from "../js/storage.js";

test("all 24 conversation prompts score with their own text and readings", () => {
  const prompts = new Set();
  for (const track of TRACKS) {
    for (const lesson of track.lessons.slice(5)) {
      for (const sentence of lesson.sentences) {
        const text = surfaceText(sentence);
        prompts.add(text);
        assert.equal(evaluateAttempt(sentence, text).score, 100, sentence.id);
        if (track.id === "ja") {
          const reading = sentence.tokens.map((token) => token.r).join("");
          assert.equal(evaluateAttempt(sentence, reading).score, 100, sentence.id);
          assert.ok(sentence.tokens.some((token) => token.note));
        } else {
          const keys = splitEnglishDisplay(text).map((part) => part.key);
          const hints = Object.keys(sentence.hints);
          assert.ok(hints.length && hints.every((key) => keys.includes(key)), sentence.id);
        }
      }
    }
  }
  assert.equal(prompts.size, 24);
});

test("an 80-sentence backup feeds new lessons into practice, all 104 scores round-trip", () => {
  const attempt = { at: "2026-01-01T00:00:00.000Z", score: 90, source: "manual" };
  const old = TRACKS.flatMap((track) => listSentenceIds(track).slice(0, 40));
  const added = TRACKS.flatMap((track) => listSentenceIds(track).slice(40));
  let progress = emptyProgress();
  for (const id of old) progress = recordAttempt(progress, id, attempt);
  progress = mergeScores(emptyProgress(), exportScores(progress)).next;
  const fresh = practiceQueue(progress).filter((row) => !row.review);
  assert.deepEqual(fresh.map((row) => row.sentence.id), ["ja-6-01", "en-6-01"]);
  for (const id of added) progress = recordAttempt(progress, id, { ...attempt, score: 75 });
  const { next, count } = mergeScores(emptyProgress(), exportScores(progress));
  assert.equal(count, 104);
  assert.deepEqual(next.sentences, progress.sentences);
  assert.ok(practiceQueue(next).every((row) => row.review && added.includes(row.sentence.id)));
});
