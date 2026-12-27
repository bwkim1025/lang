import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { TRACKS, surfaceText } from "../js/data.js";
import { evaluateAttempt } from "../js/diff.js";
import {
  PREFS_KEY,
  attemptsOn,
  cleanPrefs,
  dateLabel,
  dayTitle,
  followToday,
  hintRows,
  loadPrefs,
  monthGrid,
  monthOf,
  peakBars,
  phraseGroups,
  placeFor,
  relativeTime,
  savePrefs,
  sentenceUnits,
  shiftMonth,
  shownScore,
  soundGlyph,
  unitAt,
  waveMarks,
} from "../js/present.js";
import { buildStats } from "../js/stats.js";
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
  assert.deepEqual(text(JA.lessons[4].sentences[7]), ["分かりました。", "もう一度", "お願いします。"]);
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

/* ── 실제 기록에서 생기는 날짜 문제 ── */
test("dates outside this year carry their year", () => {
  const now = new Date(2027, 0, 5, 9, 0);
  assert.equal(dateLabel(new Date(2027, 0, 4, 22, 0), now), "1월 4일");
  assert.equal(dateLabel(new Date(2026, 0, 5, 8, 0), now), "2026년 1월 5일"); // 꼭 1년 전 같은 날짜
  assert.equal(dateLabel(new Date(2026, 11, 31, 23, 40).toISOString(), now), "2026년 12월 31일");
  assert.equal(dateLabel(undefined, now), "");
  assert.equal(dateLabel("not a date", now), "");
  assert.equal(dayTitle("2027-01-01", now), "1월 1일 금요일");
  assert.equal(dayTitle("2026-12-31", now), "2026년 12월 31일 목요일");
  assert.equal(dayTitle("2026-12-27", new Date(2026, 11, 27)), "12월 27일 일요일");
});

test("how long ago a record was, across midnight and the new year", () => {
  const now = new Date(2027, 0, 1, 0, 10);
  const ago = (ms) => new Date(now.getTime() - ms).toISOString();
  assert.equal(relativeTime(ago(20 * 1000), now), "방금");
  assert.equal(relativeTime(ago(5 * 60000), now), "5분 전");
  assert.equal(relativeTime(ago(30 * 60000), now), "30분 전"); // 지난해 12월 31일 23:40
  assert.equal(relativeTime(ago(11 * 3600000), now), "11시간 전");
  assert.equal(relativeTime(new Date(2026, 11, 30, 23, 0), now), "2026년 12월 30일");
  assert.equal(relativeTime(new Date(2026, 11, 31, 0, 5), now), "어제");
  assert.equal(relativeTime(new Date(2026, 0, 1, 0, 10), now), "2026년 1월 1일");
  assert.equal(relativeTime(new Date(2027, 5, 1), now), "6월 1일"); // 기기 시계가 앞서 있던 기록
  assert.equal(relativeTime(new Date(2028, 5, 1), now), "2028년 6월 1일");
  assert.equal(relativeTime(new Date(2027, 0, 5, 12, 0), new Date(2027, 0, 9, 9, 0)), "1월 5일");
  for (const missing of [undefined, null, "", "not a date", {}]) assert.equal(relativeTime(missing, now), "");
  assert.equal(relativeTime(now.getTime() - 3 * 60000, now), "3분 전"); // 숫자로 남은 시각
});

test("scores on screen stay whole numbers from 0 to 100", () => {
  assert.equal(shownScore(87), 87);
  assert.equal(shownScore(0), 0);
  assert.equal(shownScore(86.6), 87);
  assert.equal(shownScore(140), 100);
  assert.equal(shownScore(-5), 0);
  for (const none of [undefined, null, "95", NaN, Infinity, {}]) assert.equal(shownScore(none), null);
});

test("the chosen day follows today past midnight unless it was picked", () => {
  const eve = new Date(2026, 11, 31, 23, 59);
  const newYear = new Date(2027, 0, 1, 0, 1);
  const first = followToday({ today: "", day: "", month: null }, eve);
  assert.deepEqual(first, { today: "2026-12-31", day: "2026-12-31", month: { year: 2026, month: 12 } });
  assert.equal(followToday(first, eve), first);
  assert.deepEqual(followToday(first, newYear), { today: "2027-01-01", day: "2027-01-01", month: { year: 2027, month: 1 } });
  const picked = { today: "2026-12-31", day: "2026-12-24", month: { year: 2026, month: 12 } };
  assert.deepEqual(followToday(picked, newYear), { today: "2027-01-01", day: "2026-12-24", month: { year: 2026, month: 12 } });
  const browsing = { today: "2026-12-31", day: "2026-12-31", month: { year: 2026, month: 10 } };
  assert.deepEqual(followToday(browsing, newYear), { today: "2027-01-01", day: "2027-01-01", month: { year: 2026, month: 10 } });
});

test("calendar and streak across the turn of the year", () => {
  const counts = new Map([["2026-12-30", 2], ["2026-12-31", 3], ["2027-01-01", 1]]);
  const jan = monthGrid({ year: 2027, month: 1 }, counts, new Date(2027, 0, 1, 0, 10));
  assert.equal(jan.lead, 5); // 2027-01-01은 금요일
  assert.equal(jan.days.length, 31);
  assert.ok(jan.days[0].today && !jan.days[0].future && jan.days[1].future);
  const dec = monthGrid({ year: 2026, month: 12 }, counts, new Date(2027, 0, 1, 0, 10));
  assert.ok(dec.days.every((day) => !day.future && !day.today));
  assert.equal(dec.days[30].count, 3);
  assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth({ year: 2027, month: 1 }, -1), { year: 2026, month: 12 });
  assert.deepEqual(shiftMonth({ year: 2027, month: 1 }, -12), { year: 2026, month: 1 });
});

test("streak, week and fortnight keep counting over the new year", () => {
  const at = (year, month, day, hour, minute = 0) => new Date(year, month - 1, day, hour, minute).toISOString();
  const sentences = {};
  for (let day = 22; day <= 31; day += 1) {
    const id = `ja-1-0${(day % 8) + 1}`;
    sentences[id] = { bestScore: 90, attempts: [...(sentences[id]?.attempts || []), { at: at(2026, 12, day, 21), score: 90, source: "manual" }] };
  }
  sentences["ja-2-01"] = { bestScore: 95, attempts: [{ at: at(2026, 12, 31, 23, 40), score: 95, source: "manual" }, { at: at(2027, 1, 1, 0, 5), score: 88, source: "manual" }] };
  const eve = buildStats({ sentences }, new Date(2026, 11, 31, 23, 50));
  assert.equal(eve.todayLabel, "12월 31일 (목)");
  assert.equal(eve.todayCount, 2);
  const stats = buildStats({ sentences }, new Date(2027, 0, 1, 0, 10));
  assert.equal(stats.todayLabel, "1월 1일 (금)");
  assert.equal(stats.todayCount, 1);
  assert.equal(stats.streak, 11);
  assert.deepEqual(stats.week.map((day) => day.key), ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
  assert.deepEqual(stats.fortnight.map((day) => day.label), ["19", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "30", "31", "1"]);
  assert.equal(stats.fortnight.at(-1).today, true);
  assert.equal(stats.weekTotal, 8);
  const later = buildStats({ sentences }, new Date(2027, 0, 5, 9, 0));
  assert.equal(later.streak, 0);
  assert.equal(later.todayCount, 0);
  assert.equal(later.weekTotal, 4);
});
