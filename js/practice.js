import { TRACKS, findSentence, listSentenceIds } from "./data.js";
import { ATTEMPT_LIMIT } from "./storage.js";

export function practiceQueue(progress) {
  const pairs = TRACKS.map((track) => {
    const pool = listSentenceIds(track).map((id) => {
      const row = progress.sentences[id];
      const last = row?.attempts?.at(-1);
      return { id, score: last?.score ?? row?.bestScore, at: last?.at || "" };
    });
    const seen = pool.filter((r) => Number.isFinite(r.score))
      .sort((a, b) => a.score - b.score || a.at.localeCompare(b.at));
    const fresh = pool.filter((r) => !Number.isFinite(r.score));
    return [seen.shift() || fresh.shift(), fresh.shift() || seen.shift()];
  });
  return [0, 1].flatMap((i) => pairs.map((pair) => pair[i])).filter(Boolean)
    .map((item) => ({ ...findSentence(item.id), review: item.score != null }));
}

export function weekSummary(stats) {
  const days = stats.week.filter((day) => day.count > 0).length;
  return `최근 7일 중 ${days}일 연습 · 하루씩 합산한 문장 수 ${stats.weekTotal}개`;
}

function validScore(score) {
  return Number.isFinite(score) && score >= 0 && score <= 100;
}

// v9 shows the original 80 prompts. Preserve the v8 scores without adding
// those 24 prompts to lessons or the practice queue.
const scoreIds = new Set(TRACKS.flatMap(listSentenceIds));
for (const track of ["ja", "en"]) {
  for (const lesson of [6, 7, 8]) {
    for (const n of [1, 2, 3, 4]) scoreIds.add(track + "-" + lesson + "-0" + n);
  }
}

function normalized(row) {
  if (!scoreIds.has(row?.id) || !validScore(row.bestScore) ||
      !Array.isArray(row.attempts) || row.attempts.length > ATTEMPT_LIMIT) throw Error("row");
  const attempts = row.attempts.map(({ at, score, source }) => {
    if (!validScore(score) || score > row.bestScore || !["manual", "recognition"].includes(source) ||
        typeof at !== "string" || !Number.isFinite(Date.parse(at)) ||
        new Date(at).toISOString() !== at) throw Error("attempt");
    return { at, score, source };
  });
  return { id: row.id, bestScore: row.bestScore, attempts };
}

export function exportScores(progress) {
  const rows = Object.entries(progress.sentences)
    .filter(([id]) => scoreIds.has(id))
    .map(([id, record]) => normalized({ id, bestScore: record.bestScore, attempts: record.attempts || [] }));
  return JSON.stringify({ format: "pronounce.scores.v1", rows }, null, 2);
}

export function mergeScores(progress, json) {
  if (json.length > 512 * 1024) throw Error("size");
  const data = JSON.parse(json);
  if (data?.format !== "pronounce.scores.v1" || !Array.isArray(data.rows) ||
      !data.rows.length || data.rows.length > scoreIds.size) throw Error("format");
  const sentences = { ...progress.sentences };
  const seen = new Set();
  for (const raw of data.rows) {
    const row = normalized(raw);
    if (seen.has(row.id)) throw Error("duplicate");
    seen.add(row.id);
    const previous = sentences[row.id] || {};
    const merged = new Map();
    // The local copy wins ties so its recognition text stays available on this device.
    for (const a of [...row.attempts, ...(previous.attempts || [])]) {
      merged.set(JSON.stringify([a.at, a.score, a.source]), a);
    }
    sentences[row.id] = {
      ...previous,
      bestScore: Math.max(row.bestScore, previous.bestScore ?? 0),
      attempts: [...merged.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-ATTEMPT_LIMIT),
    };
  }
  return { next: { ...progress, sentences }, count: seen.size };
}
