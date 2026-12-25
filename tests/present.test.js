import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { TRACKS, surfaceText } from "../js/data.js";
import { evaluateAttempt } from "../js/diff.js";
import {
  PREFS_KEY, attemptsOn, cleanPrefs, hintRows, loadPrefs, monthGrid, monthOf, peakBars, phraseGroups,
  placeFor, savePrefs, sentenceUnits, shiftMonth, soundGlyph, unitAt, waveMarks,
} from "../js/present.js";
import { STORAGE_KEY, emptyProgress } from "../js/storage.js";

const [JA, EN] = TRACKS;
const all = TRACKS.flatMap((track) => track.lessons.flatMap((lesson) => lesson.sentences));
const coffee = JA.lessons[1].sentences[1];

test("the big sentence never drops or changes a character", () => {
  for (const sentence of all) {
    const units = sentenceUnits(sentence);
    assert.equal(units.map((unit) => unit.text).join(""), surfaceText(sentence));
    for (const unit of units) assert.equal(surfaceText(sentence).slice(unit.at, unit.at + unit.text.length), unit.text);
  }
});

test("line groups keep kanji and the kana that follows together", () => {
  for (const sentence of JA.lessons.flatMap((lesson) => lesson.sentences)) {
    const units = sentenceUnits(sentence);
    assert.deepEqual(phraseGroups(units).flat(), units.map((_, index) => index));
  }
  const text = (sentence) => { const units = sentenceUnits(sentence); return phraseGroups(units).map((group) => group.map((index) => units[index].text).join("")); };
  assert.deepEqual(text(coffee), ["コーヒーを", "一杯", "ください。"]);
  assert.deepEqual(text(JA.lessons[2].sentences[0]), ["どこが", "痛いですか。"]);
  assert.deepEqual(text(JA.lessons[0].sentences[4]).at(-1), "お願いします。");
});

test("word colours come only from the scoring result", () => {
  assert.ok(sentenceUnits(coffee).every((unit) => unit.status === "neutral"));
  const evaluation = evaluateAttempt(coffee, "こひを一杯ください");
  const units = sentenceUnits(coffee, evaluation);
  assert.deepEqual(units.map((unit) => unit.status), evaluation.targetPieces.map((piece) => piece.status));
  const english = EN.lessons[0].sentences[0];
  const result = evaluateAttempt(english, "write the light is red");
  const words = sentenceUnits(english, result).filter((unit) => unit.kind === "word");
  assert.deepEqual(words.map((unit) => unit.status), result.targetPieces.filter((piece) => piece.key).map((piece) => piece.status));
  const marks = waveMarks(units);
  assert.equal(marks[0].from, 0);
  assert.ok(Math.abs(marks.at(-1).to - 1) < 1e-9);
});

test("every hint is shown, with its word when the word is known", () => {
  const evaluation = evaluateAttempt(coffee, "こひを一杯ください");
  const rows = hintRows(coffee, evaluation);
  assert.deepEqual(rows.map((row) => row.text), evaluation.hints);
  assert.equal(rows[0].word, "コーヒー");
  assert.equal(hintRows(coffee, { hints: ["다른 설명"] })[0].word, "");
});

test("speech boundary positions map to words", () => {
  const units = sentenceUnits(EN.lessons[0].sentences[0]);
  assert.equal(units[unitAt(units, 0)].text, "Right");
  assert.equal(units[unitAt(units, 7)].text, "the");
  assert.equal(unitAt([], 3), -1);
});

test("screen settings live under their own key and survive bad values", () => {
  assert.notEqual(PREFS_KEY, STORAGE_KEY);
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  savePrefs(storage, { theme: "dark", noRecognition: true, places: { ja: { lessonId: "ja-3", index: 4 }, en: { lessonId: "nope", index: 1 } } });
  assert.deepEqual([...store.keys()], [PREFS_KEY]);
  assert.deepEqual(loadPrefs(storage), { theme: "dark", noRecognition: true, places: { ja: { lessonId: "ja-3", index: 4 } } });
  store.set(PREFS_KEY, "{bad");
  assert.deepEqual(loadPrefs(storage), cleanPrefs(null));
  assert.equal(cleanPrefs({ theme: "pink" }).theme, "auto");
});

test("each language resumes where it was left", () => {
  const progress = { ...emptyProgress(), current: { trackId: "ja", lessonId: "ja-2", index: 99 } };
  assert.equal(placeFor(JA, progress, cleanPrefs(null)).index, 7);
  assert.equal(placeFor(EN, progress, cleanPrefs(null)).lesson.id, "en-1");
  assert.equal(placeFor(EN, progress, cleanPrefs({ places: { en: { lessonId: "en-4", index: 2 } } })).lesson.id, "en-4");
});

test("the calendar matches the real month and hides days to come", () => {
  const now = new Date(2026, 11, 25, 9);
  const grid = monthGrid({ year: 2026, month: 12 }, new Map([["2026-12-24", 3]]), now);
  assert.equal(grid.lead, new Date(2026, 11, 1).getDay());
  assert.equal(grid.days.length, 31);
  assert.equal(grid.days[23].count, 3);
  assert.ok(grid.days[24].today && !grid.days[24].future && grid.days[25].future);
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.deepEqual(monthOf("2026-12-05"), { year: 2026, month: 12 });
  assert.equal(monthGrid({ year: 2028, month: 2 }, new Map(), now).days.length, 29);
});

test("a day lists each sentence once with that day's last score", () => {
  const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
  const attempts = [
    { sentenceId: "a", at: at(24, 8), score: 50 }, { sentenceId: "b", at: at(24, 9), score: 70 },
    { sentenceId: "a", at: at(24, 10), score: 90 }, { sentenceId: "c", at: at(25, 1), score: 10 },
  ];
  assert.deepEqual(attemptsOn(attempts, "2026-12-24").map((item) => [item.sentenceId, item.score]), [["a", 90], ["b", 70]]);
  assert.deepEqual(attemptsOn(attempts, "2026-12-01"), []);
});

test("recorded sound becomes bounded bars", () => {
  const samples = Float32Array.from({ length: 1000 }, (_, index) => (index < 500 ? 0.1 : 0.5));
  const bars = peakBars(samples, 10);
  assert.equal(bars.length, 10);
  assert.ok(bars[0] < bars[9] && bars.every((height) => height >= 6 && height <= 100));
  assert.ok(peakBars(new Float32Array(100), 4).every((height) => height === 6));
  assert.deepEqual(peakBars(null, 4), []);
});

test("sound glyphs keep their language", () => {
  assert.deepEqual(soundGlyph({ id: "작은 っ" }), { lang: "ja", text: "っ" });
  assert.deepEqual(soundGlyph({ id: "장음 ー" }), { lang: "ja", text: "ー" });
  assert.deepEqual(soundGlyph({ id: "th" }), { lang: "en", text: "th" });
});

test("the shipped screens carry no sample wording and no outside address", () => {
  for (const file of ["js/app.js", "js/views.js", "js/present.js", "css/app.css", "index.html"]) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /예시|시안이라/);
    assert.doesNotMatch(text, /https?:\/\//);
  }
});
