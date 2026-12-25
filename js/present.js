// 화면에 보여 줄 값을 계산하는 순수 함수 모음. DOM은 건드리지 않습니다.
import { splitEnglishDisplay } from "./diff.js";
import { getLesson, getTrack } from "./data.js";
import { normalizeKana } from "./kana.js";
import { dayKey, resumeIndex } from "./stats.js";

/* 화면 설정: 연습 기록(pronounce.progress.v1)과 따로 두는 새 키 */
export const PREFS_KEY = "pronounce.ui.v1";
export const THEMES = ["auto", "light", "dark"];

export function cleanPrefs(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const places = {};
  if (source.places && typeof source.places === "object") {
    for (const [trackId, place] of Object.entries(source.places)) {
      const lesson = getLesson(getTrack(trackId), place?.lessonId);
      if (!lesson || !Number.isInteger(place.index)) continue;
      if (place.index < 0 || place.index >= lesson.sentences.length) continue;
      places[trackId] = { lessonId: lesson.id, index: place.index };
    }
  }
  return {
    theme: THEMES.includes(source.theme) ? source.theme : "auto",
    noRecognition: source.noRecognition === true,
    places,
  };
}

export function loadPrefs(storage) {
  try { return cleanPrefs(JSON.parse(storage.getItem(PREFS_KEY) || "null")); } catch { return cleanPrefs(null); }
}

export function savePrefs(storage, prefs) {
  const next = cleanPrefs(prefs);
  try { storage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* 화면은 유지합니다. */ }
  return next;
}

/* 언어마다 이어서 할 자리. 지금 언어는 연습 기록의 current, 다른 언어는 마지막으로 본 자리, 없으면 첫 레슨의 남은 문장 */
export function placeFor(track, progress, prefs) {
  const current = progress?.current;
  if (current?.trackId === track.id) {
    const lesson = getLesson(track, current.lessonId);
    if (lesson) {
      const index = Math.min(Math.max(Number(current.index) || 0, 0), lesson.sentences.length - 1);
      return { track, lesson, index };
    }
  }
  const saved = prefs?.places?.[track.id];
  const savedLesson = saved ? getLesson(track, saved.lessonId) : null;
  if (savedLesson) return { track, lesson: savedLesson, index: saved.index };
  const lesson = track.lessons[0];
  return { track, lesson, index: resumeIndex(lesson, progress) };
}

/* 문장을 눌러 볼 수 있는 낱말로 나눈다. status는 채점 결과(targetPieces)에서만 온다. */
export function sentenceUnits(sentence, evaluation = null) {
  const pieces = evaluation?.targetPieces || [];
  let at = 0;
  if (sentence.tokens) {
    return sentence.tokens.map((token, index) => {
      const text = token.t || "";
      const unit = {
        kind: normalizeKana(token.r || text) ? "word" : "mark",
        text,
        reading: token.r && token.r !== text ? token.r : "",
        note: token.note || "",
        status: pieces[index]?.status || "neutral",
        at,
      };
      at += text.length;
      return unit;
    });
  }
  const units = [];
  splitEnglishDisplay(sentence.text).forEach((part, index) => {
    const base = at;
    at += part.raw.length;
    if (part.type === "word") {
      units.push({
        kind: "word",
        text: part.raw,
        reading: "",
        note: sentence.hints?.[part.key] || "",
        status: pieces[index]?.status || "neutral",
        at: base,
      });
      return;
    }
    let offset = base;
    for (const bit of part.raw.split(/(\s+)/)) {
      if (!bit) continue;
      units.push({ kind: /^\s+$/.test(bit) ? "space" : "mark", text: bit, reading: "", note: "", status: "neutral", at: offset });
      offset += bit.length;
    }
  });
  return units;
}

/* 일본어 문장을 줄이 바뀌어도 되는 덩어리로 묶는다. 한자와 뒤따르는 가나(痛+いですか)는 떨어지지 않는다. */
const STANDALONE = /^(ください|ありま|いくら|あっち|まだ|また|もう)/;
export function phraseGroups(units) {
  const groups = [];
  let prefix = false;
  units.forEach((unit, index) => {
    const opens = !groups.length || (unit.reading ? !prefix : unit.text === "お" || STANDALONE.test(unit.text));
    if (opens) groups.push([index]);
    else groups[groups.length - 1].push(index);
    prefix = unit.text === "お";
  });
  return groups;
}

/* 음성 합성이 알려 준 글자 위치가 몇 번째 낱말인지 */
export function unitAt(units, charIndex) {
  let found = -1;
  units.forEach((unit, index) => { if (unit.kind === "word" && unit.at <= charIndex) found = index; });
  return found;
}

/* 고칠 점마다 어느 낱말 이야기인지 찾는다. 못 찾으면 설명만 남긴다. */
export function hintRows(sentence, evaluation) {
  const units = sentenceUnits(sentence, evaluation).filter((unit) => unit.status === "bad" || unit.status === "miss");
  return (evaluation?.hints || []).map((text) => {
    const unit = units.find((item) => item.note && item.note === text);
    return unit ? { text, word: unit.text, status: unit.status } : { text, word: "", status: "" };
  });
}

/* 물결 띠에서 어긋난 낱말이 차지하는 자리(0~1) */
export function waveMarks(units) {
  const words = units.filter((unit) => unit.kind === "word");
  const weight = (unit) => Math.max(1, (unit.reading || unit.text).length);
  const total = words.reduce((sum, unit) => sum + weight(unit), 0) || 1;
  let sum = 0;
  return words.map((unit) => {
    const from = sum / total;
    sum += weight(unit);
    return { from, to: sum / total, status: unit.status };
  });
}

export function waveShape(count, seed = 0) {
  return Array.from({ length: count }, (_, index) => Math.round(16 + 80 * Math.abs(Math.sin(index * 0.42 + seed) * Math.cos(index * 0.17 + seed * 0.3))));
}

/* 녹음한 소리의 실제 크기를 막대 높이(%)로 */
export function peakBars(samples, count) {
  if (!samples?.length || count < 1) return [];
  const step = samples.length / count;
  const peaks = Array.from({ length: count }, (_, index) => {
    let top = 0;
    const end = Math.min(samples.length, Math.ceil((index + 1) * step));
    for (let at = Math.floor(index * step); at < end; at += 1) top = Math.max(top, Math.abs(samples[at]));
    return top;
  });
  const max = Math.max(...peaks);
  return peaks.map((peak) => (max > 0.004 ? Math.max(6, Math.round((peak / max) * 100)) : 6));
}

/* 달력 */
export function monthOf(key) {
  const [year, month] = String(key).split("-").map(Number);
  return { year, month };
}

export function shiftMonth({ year, month }, delta) {
  const date = new Date(year, month - 1 + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

export function monthGrid({ year, month }, counts, now = new Date()) {
  const today = dayKey(now);
  const days = new Date(year, month, 0).getDate();
  return {
    year,
    month,
    lead: new Date(year, month - 1, 1).getDay(),
    days: Array.from({ length: days }, (_, index) => {
      const key = dayKey(new Date(year, month - 1, index + 1));
      return { day: index + 1, key, count: counts.get(key) || 0, today: key === today, future: key > today };
    }),
  };
}

/* 그날 연습한 문장. 같은 문장은 그날 마지막 기록 하나만, 새것부터 */
export function attemptsOn(attempts, key) {
  const latest = new Map();
  for (const attempt of attempts) {
    if (dayKey(attempt.at) !== key) continue;
    latest.delete(attempt.sentenceId);
    latest.set(attempt.sentenceId, attempt);
  }
  return [...latest.values()].reverse();
}

/* 자주 틀리는 소리를 크게 보여 줄 글자 */
export function soundGlyph(sound) {
  const id = String(sound?.id || "");
  if (/[\u3040-\u30ff]/.test(id)) return { lang: "ja", text: id.slice(-1) };
  return { lang: "en", text: id };
}
