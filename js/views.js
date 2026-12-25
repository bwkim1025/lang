// 화면을 그리는 곳. 기록·채점·녹음은 건드리지 않고 app.js가 넘긴 상태(s)만 읽습니다.
import { TRACKS, findSentence, listSentenceIds, neighborSentence, surfaceText } from "./data.js";
import { manualLabel } from "./diff.js";
import { attemptsOn, hintRows, monthGrid, monthOf, phraseGroups, placeFor, sentenceUnits, soundGlyph, waveMarks, waveShape } from "./present.js";
import { lessonsHash, practiceHash, statsHash, trackHash } from "./route.js";
import { activityByDay, buildStats, listAttempts, mistakeSounds, resumeIndex, reviewSentences } from "./stats.js";
import { summarize } from "./storage.js";

const RATINGS = [
  { score: 100, label: "잘함", note: "다음 문장으로" },
  { score: 75, label: "보통", note: "나중에 복습" },
  { score: 40, label: "다시", note: "한 번 더" },
];
const RATED = { 100: "잘함으로 남겼어요", 75: "보통으로 남겼어요", 40: "다시로 남겼어요" };
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const ICONS = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor"/>',
  ear: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13.5" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="13.5" width="4.5" height="6.5" rx="1.6"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  prev: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>',
  next: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
  home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10v9.5h11V10"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  chart: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  save: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14"/>',
};

export function icon(name) {
  return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

export function clock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function relativeTime(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const delta = Date.now() - then;
  if (delta < 60000) return "방금";
  if (delta < 3600000) return `${Math.floor(delta / 60000)}분 전`;
  if (delta < 86400000) return `${Math.floor(delta / 3600000)}시간 전`;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const key = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  if (key(new Date(iso)) === key(yesterday)) return "어제";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(new Date(iso));
}

/* ── 작은 조각 ── */
const isBusy = (ui) => ui.phase === "preparing" || ui.phase === "recording" || ui.phase === "processing";
const isPlaying = (ui) => ui.phase === "speaking" || ui.clipOn;
const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);
const tone = (score) => (score >= 80 ? "hi" : score < 70 ? "low" : "mid");
const bestOf = (s, id) => {
  const best = s.progress.sentences?.[id]?.bestScore;
  return typeof best === "number" ? best : null;
};
const lessonSum = (s, lesson) => summarize(lesson.sentences.map((sentence) => sentence.id), s.progress);
const trackSum = (s, track) => summarize(listSentenceIds(track), s.progress);
const mark = (track) => `<span class="lm" lang="${track.id}" role="img" aria-label="${esc(track.title)}">${track.id === "ja" ? "あ" : "A"}</span>`;
const badge = (score) => (score == null ? '<span class="sc no">아직</span>' : `<span class="sc ${tone(score)} num">${score}</span>`);
const attemptBadge = (attempt) => (attempt.source === "manual"
  ? `<span class="sc self ${attempt.score >= 90 ? "hi" : attempt.score < 60 ? "low" : "mid"}">${esc(manualLabel(attempt.score))}</span>`
  : badge(attempt.score));
const bar = (width) => `<span class="bar"><i style="width:${width}%"></i></span>`;
const go = `<span class="go">${icon("play")}</span>`;
const foot = '<p class="foot">기록은 이 기기에만 저장돼요. 녹음한 소리는 새로고침하면 사라져요.</p>';
const gear = (cls = "") => `<button class="hb tap ${cls}" type="button" data-action="settings" aria-label="설정">${icon("gear")}</button>`;
const average = (value) => (value == null ? "평균 없음" : `평균 ${value}점`);

function row(track, lesson, index, sub, right) {
  const sentence = lesson.sentences[index];
  return `<a class="rw tap" href="${practiceHash(track.id, lesson.id, index)}">${mark(track)}<span class="sm"><b class="${track.id}" lang="${track.id}">${esc(surfaceText(sentence))}</b><small>${esc(sub ?? sentence.meaning)}</small></span>${right ?? ""}</a>`;
}

function numberedRows(s, track, lesson, current = -1) {
  return lesson.sentences.map((sentence, index) => `<a class="rw tap${index === current ? " cur" : ""}" ${index === current ? 'aria-current="true"' : ""} href="${practiceHash(track.id, lesson.id, index)}"><span class="nu num">${index + 1}</span><span class="sm"><b class="${track.id}" lang="${track.id}">${esc(surfaceText(sentence))}</b><small>${esc(sentence.meaning)}</small></span>${badge(bestOf(s, sentence.id))}</a>`).join("");
}

const placeRows = (s) => TRACKS.map((track) => {
  const { lesson, index } = placeFor(track, s.progress, s.prefs);
  return row(track, lesson, index, `${lesson.title} ${index + 1}/${lesson.sentences.length}`, go);
}).join("");

/* ── 큰 문장: 첫 화면과 연습 화면이 같이 쓴다 ── */
const evaluationOf = (s, sentence) => (s.ui.result?.sentenceId === sentence.id ? s.ui.result.evaluation : null);

function sentenceHtml(track, units, tap, selected) {
  const cls = (unit, index) => `${unit.note ? " hint" : ""}${unit.status === "bad" ? " bad" : unit.status === "miss" ? " miss" : ""}${index === selected ? " on" : ""}`;
  const wrap = (unit, index, kind, body) => (unit.note && tap
    ? `<button type="button" class="${kind}${cls(unit, index)}" data-action="tip" data-unit="${index}" data-u="${index}" aria-pressed="${index === selected}">${body}</button>`
    : `<span class="${kind}${cls(unit, index)}" data-u="${index}">${body}</span>`);
  if (track.id !== "ja") {
    const out = [];
    units.forEach((unit, index) => {
      if (unit.kind === "space") out.push(" ");
      else if (unit.kind === "mark" && out.length && out[out.length - 1] !== " ") out[out.length - 1] = out[out.length - 1].replace(/<\/(span|button)>$/, (end) => `<i class="pn">${esc(unit.text)}</i>${end}`);
      else out.push(wrap(unit, index, "w", esc(unit.text)));
    });
    return out.join("");
  }
  const body = (unit) => (unit.reading ? `<ruby>${esc(unit.text)}<rt>${esc(unit.reading)}</rt></ruby>` : esc(unit.text).replace(/(.)(?=ください)/, "$1<wbr>"));
  return phraseGroups(units).map((group) => `<span class="u">${group.map((index) => wrap(units[index], index, "k", body(units[index]))).join("")}</span>`).join("");
}

function targetHtml(s, model, tap) {
  const { track, sentence } = model;
  const evaluation = evaluationOf(s, sentence);
  const units = sentenceUnits(sentence, evaluation?.manual ? null : evaluation);
  return `<div class="tgw" id="stage"><p class="tg target ${track.id}" id="tg" lang="${track.id}">${sentenceHtml(track, units, tap, s.ui.tip)}</p></div>`;
}

function liveHtml(s, model) {
  const { ui } = s;
  if (ui.phase === "preparing") return '<div class="live" id="live" aria-live="polite"><span>마이크 연결을 기다리고 있어요</span></div>';
  if (ui.phase === "recording") return `<div class="live" id="live"><span class="rdot"></span><b class="num" id="live-time">${clock(Date.now() - ui.startedAt)}</b><span role="status">듣고 있어요</span></div>`;
  if (ui.phase === "processing") return '<div class="live" id="live" aria-live="polite"><span>결과를 정리하고 있어요</span></div>';
  if (ui.error) return `<div class="live err" id="live" role="alert"><span>${esc(ui.error)}</span></div>`;
  const evaluation = evaluationOf(s, model.sentence);
  let text = "";
  if (isPlaying(ui)) text = ui.altAfter || ui.altClip ? "모델과 내 녹음을 번갈아 들어요" : ui.clipOn ? "내 녹음을 듣고 있어요" : "잘 듣고 따라 말해 보세요";
  else if (evaluation?.manual) text = RATED[evaluation.score] || "점수를 남겼어요";
  else if (evaluation) return `<div class="live" id="live" role="status"><b class="big num" id="score">${evaluation.score}<small>점</small></b><span class="say">${esc(evaluation.label)}</span></div>`;
  else if (s.selfMode) text = s.clip ? "번갈아 듣고 점수를 골라 주세요" : "듣고 나서 녹음해 비교해 보세요";
  else {
    const best = bestOf(s, model.sentence.id);
    text = best == null ? "듣고, 크게 따라 말해 보세요" : `지금까지 최고 ${best}점`;
  }
  return `<div class="live" id="live" aria-live="polite"><span>${esc(text)}</span></div>`;
}

function micHtml(s) {
  const { phase } = s.ui;
  const listening = phase === "recording";
  const label = phase === "preparing" ? "취소" : listening ? "다 말했어요" : phase === "processing" ? "잠시만요" : s.selfMode ? "녹음하기" : "말하기";
  const action = isBusy(s.ui) ? "stop-take" : s.selfMode ? "record" : "speak";
  return `<button class="mic speak tap${listening ? " rec" : ""}" id="mic" type="button" data-action="${action}" aria-pressed="${listening}" ${phase === "processing" ? "disabled" : ""}><span class="mc">${icon(listening || phase === "preparing" ? "stop" : "mic")}</span><em>${label}</em></button>`;
}

function earHtml(s) {
  const on = isPlaying(s.ui);
  return `<button class="rb tap" id="ear" type="button" data-action="${on ? "stop-speak" : "listen"}" aria-pressed="${on}" ${isBusy(s.ui) ? "disabled" : ""}><span>${icon(on ? "x" : "ear")}</span><em>${on ? "멈추기" : "듣기"}</em></button>`;
}

const wave = '<div class="wave" id="wave" aria-hidden="true"></div>';

export function waveHtml(s, model, count) {
  const evaluation = evaluationOf(s, model.sentence);
  const marks = evaluation && !evaluation.manual ? waveMarks(sentenceUnits(model.sentence, evaluation)) : null;
  const bars = waveShape(count, seedOf(model)).map((height, index) => {
    const at = (index + 0.5) / count;
    const hit = marks?.find((item) => at >= item.from && at < item.to);
    const cls = hit && (hit.status === "bad" || hit.status === "miss") ? hit.status : "";
    return `<i class="${cls}" style="--h:${height}%;--d:${-(index % 11) * 85}ms"></i>`;
  }).join("");
  const state = { preparing: "prep", recording: "rec", processing: "proc" }[s.ui.phase] || (isPlaying(s.ui) ? "play" : marks || s.clip ? "done" : "");
  return { cls: `wave ${state}`.trim(), html: bars };
}

const seedOf = (model) => (model.track.id === "en" ? 7 : 0) + model.lesson.level * 3 + model.index;

/* ── 틀 ── */
const NAV = [["home", "홈", "home"], ["lessons", "레슨", "list"], ["practice", "연습", "mic"], ["stats", "기록", "chart"]];

function shell(s, active, body) {
  const place = s.place;
  const href = { home: "#/", lessons: trackHash(s.progress.lastTrack || "ja"), practice: practiceHash(place.track.id, place.lesson.id, place.index), stats: statsHash() };
  const links = (cls) => NAV.map(([id, label, name]) => `<a class="${cls} tap" href="${href[id]}" ${id === active ? 'aria-current="page"' : ""}>${icon(name)}${label}</a>`).join("");
  const tracks = TRACKS.map((track) => {
    const at = placeFor(track, s.progress, s.prefs);
    const sum = trackSum(s, track);
    return `<a class="r-tr tap" href="${practiceHash(track.id, at.lesson.id, at.index)}">${mark(track)}<span><b>${esc(track.title)}</b>${bar(percent(sum.practiced, sum.total))}</span><small class="num">${sum.practiced}/${sum.total}</small></a>`;
  }).join("");
  return `<div class="app" data-screen="${active}"><nav class="rail" aria-label="화면 이동"><a class="brand" href="#/"><img src="./icons/icon-192.png" alt="" width="36" height="36">땡이네 발음 연습</a>${links("nv")}<div class="r-live"><div class="r-trs"><h2>이어서</h2>${tracks}</div><div class="r-tools"><button class="tap" type="button" data-action="settings">${icon("gear")}설정</button><button class="tap" type="button" data-action="theme-flip">${icon(s.dark ? "sun" : "moon")}${s.dark ? "밝게" : "어둡게"}</button></div></div></nav><main class="main" id="main" tabindex="-1">${body}</main></div><nav class="tabbar" aria-label="화면 이동">${links("tab")}</nav>`;
}

/* ── 홈 ── */
function langSeg(s, track, link) {
  return `<div class="lseg" role="group" aria-label="언어">${TRACKS.map((item) => {
    const on = item.id === track.id;
    const body = `${mark(item)}${link ? esc(item.title) : ""}`;
    return link
      ? `<a class="tap${on ? " on" : ""}" href="${lessonsHash(item.id)}" ${on ? 'aria-current="true"' : ""}>${body}</a>`
      : `<button class="tap${on ? " on" : ""}" type="button" data-action="lang" data-track="${item.id}" aria-pressed="${on}">${body}</button>`;
  }).join("")}</div>`;
}

function soundTiles(sounds) {
  if (!sounds.length) return '<div class="h-snd none"><h2>자주 틀리는 소리</h2><p>말하기를 하면 자주 틀린 소리가 여기 모여요.</p></div>';
  return `<a class="h-snd tap" href="${statsHash()}"><h2>자주 틀리는 소리</h2><span>${sounds.map((sound) => {
    const glyph = soundGlyph(sound);
    return `<b class="${glyph.lang}" lang="${glyph.lang}" style="--n:${Math.max(2, glyph.text.length)}">${esc(glyph.text)}</b>`;
  }).join("")}</span></a>`;
}

function hero(s, model, stats) {
  const { track, lesson, index, sentence } = model;
  const { ui } = s;
  const next = neighborSentence(track, lesson.id, index, 1);
  const evaluation = evaluationOf(s, sentence);
  const more = !isBusy(ui) && !isPlaying(ui) && ((evaluation && !evaluation.manual) || ui.offerManual)
    ? `<a class="h-more tap" href="${practiceHash(track.id, lesson.id, index)}">${ui.offerManual ? "연습 화면에서 스스로 점수 남기기" : evaluation.hints?.length ? "고칠 소리 보기" : "연습 화면에서 이어서"}</a>` : "";
  const days = stats.week.map((day) => `<span class="${day.count ? "on" : ""}${day.today ? " td" : ""}" aria-label="${day.label}요일 ${day.count}문장"><i></i>${day.today ? "오늘" : day.label}</span>`).join("");
  return `<section class="hero" aria-label="오늘 연습"><div class="hbar"><h1 class="brand"><img src="./icons/icon-192.png" alt="" width="30" height="30">땡이네 발음 연습</h1>${gear()}</div>
  <div class="h-main"><div class="h-eye"><span class="h-l"><b>이어서</b><span class="el">${esc(lesson.title)}</span><i class="num">${index + 1}/${lesson.sentences.length}</i></span>${langSeg(s, track, false)}</div>${targetHtml(s, model, false)}<p class="mean">${esc(sentence.meaning)}</p>
  <div class="ctl">${earHtml(s)}${micHtml(s)}<button class="rb tap" type="button" data-action="next-here" ${next && !isBusy(ui) ? "" : "disabled"}><span>${icon("next")}</span><em>다음</em></button></div>${liveHtml(s, model)}${more}</div>${wave}
  <div class="h-side"><div class="h-st"><span>오늘</span><b class="num">${stats.todayCount}<small>문장</small></b></div><div class="h-st"><span>연속</span><b class="num">${stats.streak}<small>일</small></b></div><div class="h-st"><span>최근 7일</span><b class="num">${stats.weekTotal}<small>문장</small></b></div><div class="h-days">${days}</div>${s.wide ? `${soundTiles(mistakeSounds(s.progress))}<div class="h-res"><h2>이어서 하기</h2>${placeRows(s)}</div>` : ""}</div></section>`;
}

function lessonSteps(s, { track, lesson, index }) {
  const sum = lessonSum(s, lesson);
  const cells = lesson.sentences.map((sentence, at) => {
    const best = bestOf(s, sentence.id);
    return `<button class="tap ${best == null ? "no" : tone(best)}${at === index ? " cur" : ""}" type="button" data-action="place" data-track="${track.id}" data-lesson="${lesson.id}" data-index="${at}" ${at === index ? 'aria-current="true"' : ""} aria-label="${at + 1}번째 문장${best == null ? "" : ` ${best}점`}"><i>${at + 1}</i><b class="num">${best == null ? "·" : best}</b></button>`;
  }).join("");
  return `<section class="steps"><div class="sec-h"><h2>${esc(lesson.title)}</h2><small class="num">${sum.practiced ? `${sum.practiced}/${sum.total} 했고 ${average(sum.average)}` : "아직 시작 전이에요"}</small><a class="more tap" href="${lessonsHash(track.id, lesson.id)}">레슨 보기</a></div><div class="cells">${cells}</div></section>`;
}

function reviewCard(s) {
  const rows = reviewSentences(s.progress, Infinity);
  const size = s.wide ? 6 : 4;
  const shown = s.ui.moreReview ? rows : rows.slice(0, size);
  const list = shown.map((item) => row(item.track, item.lesson, item.index, null, badge(item.bestScore))).join("");
  const more = rows.length > size ? `<button class="mbtn tap" type="button" data-action="more-review" aria-expanded="${Boolean(s.ui.moreReview)}">${s.ui.moreReview ? "줄여 보기" : `${rows.length - size}개 더 보기`}</button>` : "";
  return `<section class="card pad" id="review"><div class="sec-h"><h2>다시 볼 문장</h2><small class="num">${rows.length ? `90점 아래 ${rows.length}개` : ""}</small></div>${rows.length ? `<div class="list">${list}</div>${more}` : '<p class="emp">복습할 문장이 없어요. 말하기를 하면 점수가 낮은 문장이 여기 모여요.</p>'}</section>`;
}

function languageCards(s) {
  return `<div class="two">${TRACKS.map((track) => {
    const sum = trackSum(s, track);
    return `<a class="card lc tap" href="${lessonsHash(track.id)}"><span class="lc-h">${mark(track)}<b>${esc(track.title)}</b></span><span class="lc-n num"><b>${sum.practiced}</b>/${sum.total}문장</span>${bar(percent(sum.practiced, sum.total))}<span class="lc-a num">${average(sum.average)}</span></a>`;
  }).join("")}</div>`;
}

function weekCard(stats) {
  const max = Math.max(1, ...stats.week.map((day) => day.count));
  const cols = stats.week.map((day) => `<span class="${day.today ? "td" : ""}"><s style="flex:${100 - (day.count / max) * 100}"></s><b class="num">${day.count}</b><i style="flex:${(day.count / max) * 100}"></i><em>${day.today ? "오늘" : day.label}</em></span>`).join("");
  return `<section class="card pad wk"><div class="sec-h"><h2>최근 7일</h2><small class="num">${stats.weekTotal}문장</small></div><div class="wkb" role="img" aria-label="최근 7일 연습 문장 수 ${stats.week.map((day) => `${day.label} ${day.count}`).join(", ")}">${cols}</div></section>`;
}

function recentCard(s) {
  const rows = listAttempts(s.progress).slice(s.wide ? -6 : -4).reverse().map((attempt) => {
    const found = findSentence(attempt.sentenceId);
    return found ? row(found.track, found.lesson, found.index, `${found.lesson.title}, ${relativeTime(attempt.at)}`, attemptBadge(attempt)) : "";
  }).join("");
  return `<section class="card pad"><div class="sec-h"><h2>최근 기록</h2></div>${rows ? `<div class="list">${rows}</div>` : '<p class="emp">아직 기록이 없어요. 말하기를 하면 최근 연습이 여기에 모여요.</p>'}<a class="mbtn tap" href="${statsHash()}">기록 보기</a></section>`;
}

function shortcuts(s, model) {
  const cards = TRACKS.flatMap((track) => track.lessons.map((lesson) => {
    const sum = lessonSum(s, lesson);
    return `<a class="tap${lesson.id === model.lesson.id ? " cur" : ""}" href="${lessonsHash(track.id, lesson.id)}">${mark(track)}<b>${esc(lesson.title)}</b><small class="num">${sum.practiced}/${sum.total}</small>${bar(percent(sum.practiced, sum.total))}</a>`;
  })).join("");
  return `<section class="lsc-w"><div class="sec-h"><h2>레슨 바로가기</h2></div><div class="lsc">${cards}</div></section>`;
}

export function viewHome(s, model) {
  const stats = buildStats(s.progress);
  const resume = s.wide ? "" : `<section class="card pad"><div class="sec-h"><h2>이어서 하기</h2></div><div class="list">${placeRows(s)}</div></section>`;
  return shell(s, "home", `<div class="grid home">${hero(s, model, stats)}${lessonSteps(s, model)}${reviewCard(s)}${resume}<div class="col">${languageCards(s)}${weekCard(stats)}</div>${recentCard(s)}${shortcuts(s, model)}${foot}</div>`);
}

/* ── 레슨 ── */
function lessonState(sum) {
  if (sum.total > 0 && sum.mastered === sum.total) return ["다 했어요", "ok"];
  return sum.practiced ? ["하는 중", "ing"] : ["시작 전", ""];
}

export function viewLessons(s, { track, lesson }) {
  const all = trackSum(s, track);
  const other = TRACKS.find((item) => item.id !== track.id);
  const resume = resumeIndex(lesson, s.progress);
  const [state, stateClass] = lessonState(lessonSum(s, lesson));
  const mats = track.lessons.map((item) => {
    const sum = lessonSum(s, item);
    const on = item.id === lesson.id;
    const cells = item.sentences.map((sentence) => {
      const best = bestOf(s, sentence.id);
      return `<i class="${best == null ? "" : tone(best)}"></i>`;
    }).join("");
    return `<button class="tap${on ? " on" : ""}" type="button" data-action="open-lesson" data-track="${track.id}" data-lesson="${item.id}" aria-pressed="${on}"><span class="mn num">${item.level}</span><span class="mt"><b>${esc(item.title)}</b><small class="num">${sum.practiced ? `${lessonState(sum)[0]}, ${sum.practiced}/${sum.total}, ${average(sum.average)}` : "시작 전"}</small></span><span class="mc" aria-hidden="true">${cells}</span></button>`;
  }).join("");
  return shell(s, "lessons", `<div class="les"><section class="pband lb"><div class="page-h"><h1>레슨</h1>${gear("m")}</div><div class="lb-top">${langSeg(s, track, true)}<p class="lb-sum num"><b>${all.practiced}</b>/${all.total}문장<span>${average(all.average)}</span></p></div><div class="mat">${mats}</div></section>
  <section class="ld" id="ldet"><div class="ld-h"><div><h2>${esc(lesson.title)}</h2><p class="sub">${esc(lesson.summary)}</p>${lesson.note ? `<p class="sub">${esc(lesson.note)}</p>` : ""}</div><span class="stt ${stateClass}">${state}</span></div><div class="card pad"><div class="list num">${numberedRows(s, track, lesson)}</div></div><div class="two bt"><a class="btn tap" href="${practiceHash(track.id, lesson.id, resume)}">${resume + 1}번째 문장부터 이어서</a><a class="btn o tap" href="${lessonsHash(other.id)}">${esc(other.title)} 레슨 보기</a></div>${foot}</section></div>`);
}

/* ── 연습 ── */
function pieces(list, lang) {
  return (list || []).map((piece) => (piece.status === "bad" || piece.status === "miss"
    ? `<span class="${piece.status}" lang="${lang}">${esc(piece.text)}</span>` : esc(piece.text))).join("");
}

function resultCard(s, model, evaluation) {
  const { track, sentence } = model;
  const best = bestOf(s, sentence.id);
  const rows = hintRows(sentence, evaluation);
  const hints = rows.map((item, index) => `<li><b class="num">${index + 1}</b><span>${item.word ? `<em class="${track.id}" lang="${track.id}">${esc(item.word)}</em><i class="${item.status}">${item.status === "bad" ? "다름" : "빠짐"}</i>` : ""}${esc(item.text)}</span></li>`).join("");
  const heard = evaluation.compareHeard?.length ? pieces(evaluation.compareHeard, track.id) : esc(evaluation.recognized || "들은 말이 없습니다.");
  const tip = sentence.tip && !rows.some((item) => item.text === sentence.tip) ? `<p class="sub tip2">${esc(sentence.tip)}</p>` : "";
  return `<section class="card pad" aria-label="결과"><div class="sec-h"><h2>이렇게 들렸어요</h2><small class="num">${best == null ? "" : `최고 ${best}점`}</small></div><dl class="heard ${track.id}"><dt>목표 문장</dt><dd lang="${track.id}">${pieces(evaluation.compareTarget, track.id)}</dd><dt>알아들은 말</dt><dd lang="${track.id}">${heard}</dd></dl>${hints ? `<ol class="hints">${hints}</ol>` : '<p class="emp">어긋난 부분이 없어요.</p>'}${tip}</section>`;
}

function selfCard(selected) {
  const buttons = RATINGS.map((rating) => `<button class="tap${selected === rating.score ? " on" : ""}" type="button" data-action="rate" data-score="${rating.score}" aria-pressed="${selected === rating.score}"><b>${rating.label}</b><small>${rating.note}</small></button>`).join("");
  return `<section class="card pad selfcheck"><div class="sec-h"><h2>스스로 평가</h2><small>번갈아 듣고 골라 주세요</small></div><div class="rate" role="group" aria-label="스스로 평가">${buttons}</div></section>`;
}

export function mineBars(clip) {
  const heights = clip?.peaks?.length ? clip.peaks : Array(44).fill(clip ? 20 : 8);
  return heights.map((height) => `<i style="height:${height}%"></i>`).join("");
}

function mineCard(s, model) {
  const { ui, clip } = s;
  const mode = clip ? ui.playMode : "model";
  const busy = isBusy(ui);
  const playing = isPlaying(ui);
  const seg = [["model", "모델"], ["mine", "내 소리"], ["alt", "번갈아"]].map(([id, label]) => `<button type="button" data-action="mode" data-mode="${id}" class="${mode === id ? "on" : ""}" aria-pressed="${mode === id}" ${clip || id === "model" ? "" : "disabled"}>${label}</button>`).join("");
  const ios = s.iosRecord ? `<p class="sub">아이폰에서는 말하기가 점수만 확인해요. 목소리는 아래 녹음으로 따로 남겨 주세요.</p><button class="mbtn tap" type="button" data-action="record" ${busy ? "disabled" : ""}>${icon("mic")}녹음</button>` : "";
  return `<section class="card pad" aria-label="내 목소리"><div class="sec-h"><h2>내 목소리</h2><small class="num">${clip ? clock((clip.seconds || 0) * 1000) : "아직 없어요"}</small></div>
  <div class="cmp"><button class="tap" type="button" data-action="listen" aria-label="모델 목소리 듣기" ${busy || playing ? "disabled" : ""}><span>모델</span><span class="mw on">${waveShape(44, seedOf(model)).map((height) => `<i style="height:${height}%"></i>`).join("")}</span></button><button class="tap" type="button" data-action="play-mine" aria-label="내 녹음 듣기" ${clip && !busy && !playing ? "" : "disabled"}><span>나</span><span class="mw${clip ? " on" : ""}" id="mine-bars">${mineBars(clip)}</span></button></div>
  <div class="seg full" role="group" aria-label="들을 소리">${seg}</div>
  <div class="two"><button class="btn sm tap" type="button" data-action="${playing ? "stop-speak" : "play-selected"}" ${busy ? "disabled" : ""}>${icon(playing ? "stop" : "play")}${playing ? "멈추기" : "다시 듣기"}</button><button class="btn sm o tap" type="button" data-action="download" ${clip ? "" : "disabled"}>${icon("save")}녹음 저장</button></div>${ios}<p class="sub fine">받은 파일은 튜터에게 보낼 수 있어요. 새로고침하면 이 녹음은 사라져요.</p></section>`;
}

function triesCard(s, sentence) {
  const record = s.progress.sentences?.[sentence.id];
  const attempts = Array.isArray(record?.attempts) ? [...record.attempts].reverse() : [];
  const best = bestOf(s, sentence.id);
  const rows = attempts.map((attempt) => `<div class="trr"><span>${esc(relativeTime(attempt.at))}${best != null && attempt.score === best ? '<i class="topm">최고</i>' : ""}</span>${attemptBadge(attempt)}</div>`).join("");
  return `<section class="card pad"><div class="sec-h"><h2>이 문장 점수</h2><small class="num">${best == null ? "" : `최고 ${best}점`}</small></div>${rows ? `<div class="list">${rows}</div>` : '<p class="emp">말하면 여기에 점수가 쌓여요.</p>'}</section>`;
}

export function viewPractice(s, model) {
  const { track, lesson, index, sentence } = model;
  const { ui } = s;
  const evaluation = evaluationOf(s, sentence);
  const scored = evaluation && !evaluation.manual ? evaluation : null;
  const total = lesson.sentences.length;
  const step = (direction, label, name) => {
    const at = neighborSentence(track, lesson.id, index, direction);
    return at
      ? `<a class="hb tap" id="${name}" href="${practiceHash(track.id, at.lessonId, at.index)}" aria-label="${label}">${icon(name)}</a>`
      : `<button class="hb" id="${name}" type="button" disabled aria-label="${label}">${icon(name)}</button>`;
  };
  const segs = lesson.sentences.map((item, at) => `<i class="${at === index ? "now" : bestOf(s, item.id) != null ? "done" : ""}"></i>`).join("");
  const picked = ui.tip == null ? "" : sentenceUnits(sentence)[ui.tip]?.note;
  const tip = picked || scored?.hints?.[0] || sentence.tip || "";
  const banner = s.banner ? `<div class="ban banner"><span>${esc(s.banner)}</span><button class="tap" type="button" data-action="dismiss" aria-label="안내 닫기">${icon("x")}</button></div>` : "";
  const failed = ui.notHeard ? '<section class="card pad"><div class="sec-h"><h2>말을 알아듣지 못했어요</h2></div><p class="sub">조용한 곳에서 다시 또렷하게 말하거나, 아래에서 스스로 점수를 남겨 주세요.</p></section>' : "";
  const side = `${scored ? resultCard(s, model, scored) : ""}${failed}${s.selfMode || ui.offerManual || evaluation?.manual ? selfCard(evaluation?.manual ? evaluation.score : null) : ""}${mineCard(s, model)}${triesCard(s, sentence)}<section class="same"><div class="sec-h"><h2>${esc(lesson.title)}</h2><small class="num">${mark(track)}${total}문장</small></div><div class="list">${numberedRows(s, track, lesson, index)}</div></section>${foot}`;
  return shell(s, "practice", `<div class="prac"><section class="pst" aria-label="연습 문장"><div class="p-top"><a class="hbt tap" href="${lessonsHash(track.id, lesson.id)}" aria-label="레슨 목록">${icon("prev")}레슨</a><h1>${esc(lesson.title)}</h1>${gear("m")}</div>
  <div class="p-prog">${step(-1, "이전 문장", "prev")}<div class="segs" role="img" aria-label="${total}문장 가운데 ${index + 1}번째">${segs}</div>${step(1, "다음 문장", "next")}</div>${banner}
  <p class="p-eye">${mark(track)}<b class="num">${index + 1}/${total}</b></p>${targetHtml(s, model, true)}<p class="mean">${esc(sentence.meaning)}</p><div class="tips"><p class="tip" id="tip">${esc(tip)}</p>${lesson.note ? `<p class="tip nt">${esc(lesson.note)}</p>` : ""}</div>
  <div class="lis">${earHtml(s)}${speedSeg(s, "on-c")}</div><div class="ctl one">${micHtml(s)}</div>${liveHtml(s, model)}${scored ? '<p class="lgd"><i>맞음</i><i class="bad">다름</i><i class="miss">빠짐</i></p>' : ""}${wave}</section><div class="pside" id="pside">${side}</div></div>`);
}

function speedSeg(s, cls = "") {
  return `<div class="seg ${cls}" role="group" aria-label="듣기 속도">${[[0.7, "느리게"], [1, "보통"]].map(([speed, label]) => `<button type="button" data-action="speed" data-speed="${speed}" class="${s.speed === speed ? "on" : ""}" aria-pressed="${s.speed === speed}">${label}</button>`).join("")}</div>`;
}

/* ── 기록 ── */
function dayHtml(s, attempts, key, counts) {
  const { year, month } = monthOf(key);
  const day = Number(key.slice(8));
  const rows = attemptsOn(attempts, key).map((attempt) => {
    const found = findSentence(attempt.sentenceId);
    return found ? row(found.track, found.lesson, found.index, null, attemptBadge(attempt)) : "";
  }).join("");
  const count = counts.get(key) || 0;
  return `<div class="sec-h dh"><h3>${month}월 ${day}일 ${WEEKDAYS[new Date(year, month - 1, day).getDay()]}요일</h3><small class="num">${count ? `${count}문장` : ""}</small></div>${rows ? `<div class="list">${rows}</div>` : '<p class="emp">이날은 남은 기록이 없어요.</p>'}`;
}

export function viewStats(s) {
  const { ui } = s;
  const stats = buildStats(s.progress);
  const attempts = listAttempts(s.progress);
  const counts = activityByDay(attempts);
  const max = Math.max(1, ...stats.fortnight.map((day) => day.count));
  const bars = stats.fortnight.map((day) => `<button class="${day.key === ui.day ? "on" : ""}${day.count ? "" : " z"}" type="button" data-action="day" data-day="${day.key}" aria-pressed="${day.key === ui.day}" aria-label="${monthOf(day.key).month}월 ${day.label}일 ${day.count}문장"><s style="flex:${100 - (day.count / max) * 100}"></s><b class="num">${day.count || ""}</b><i style="flex:${(day.count / max) * 100}"></i><em class="num">${day.today ? "오늘" : day.label}</em></button>`).join("");
  const grid = monthGrid(ui.month, counts);
  const now = monthOf(stats.fortnight.at(-1).key);
  const last = grid.year === now.year && grid.month === now.month;
  const cells = grid.days.map((day) => `<button class="num${day.key === ui.day ? " on" : ""}${day.today ? " td" : ""}${day.count >= 6 ? " l3" : day.count >= 4 ? " l2" : day.count ? " l1" : ""}" type="button" data-action="day" data-day="${day.key}" ${day.future ? "disabled" : ""} aria-pressed="${day.key === ui.day}" aria-label="${grid.month}월 ${day.day}일 ${day.count}문장">${day.day}</button>`).join("");
  const sounds = mistakeSounds(s.progress);
  const soundRows = sounds.map((sound) => {
    const glyph = soundGlyph(sound);
    return `<div class="sn"><b class="${glyph.lang}" lang="${glyph.lang}" style="--n:${Math.max(2, glyph.text.length)}">${esc(glyph.text)}</b><span class="sm"><strong>${esc(sound.label)}</strong><small class="${glyph.lang}" lang="${glyph.lang}">${esc(sound.examples.join(glyph.lang === "ja" ? "、" : ", "))}</small></span>${bar(percent(sound.count, sounds[0].count))}<em class="num">${sound.count}번</em></div>`;
  }).join("");
  const averages = TRACKS.map((track) => {
    const sum = trackSum(s, track);
    return `<div class="card lc"><span class="lc-h">${mark(track)}<b>${esc(track.title)}</b></span><span class="lc-n num">${sum.average == null ? "아직 점수가 없어요" : `평균 <b>${sum.average}</b>점`}</span>${bar(sum.average ?? 0)}</div>`;
  }).join("");
  return shell(s, "stats", `<div class="grid logv"><section class="pband gb"><div class="page-h"><h1>기록</h1>${gear("m")}</div><div class="g3"><div><span>최근 7일</span><b class="num">${stats.weekTotal}<small>문장</small></b></div><div><span>연속</span><b class="num">${stats.streak}<small>일</small></b></div><div><span>평균 점수</span><b class="num">${stats.average == null ? "–" : `${stats.average}<small>점</small>`}</b></div></div><div class="b14" role="group" aria-label="최근 14일 연습량">${bars}</div></section>
  <section class="card pad cal c5"><div class="sec-h calh"><h2>${grid.year === now.year ? "" : `${grid.year}년 `}${grid.month}월</h2><small>날짜를 눌러 보세요</small><span class="cal-m"><button class="tap" type="button" data-action="month" data-delta="-1" aria-label="지난달">${icon("prev")}</button><button class="tap" type="button" data-action="month" data-delta="1" aria-label="다음 달" ${last ? "disabled" : ""}>${icon("next")}</button></span></div><div class="cg">${WEEKDAYS.map((day) => `<span>${day}</span>`).join("")}${"<i></i>".repeat(grid.lead)}${cells}</div><div id="dayb">${dayHtml(s, attempts, ui.day, counts)}</div></section>
  <div class="col c7"><section class="snd"><div class="sec-h"><h2>자주 틀리는 소리</h2></div>${soundRows ? `<div class="sl">${soundRows}</div>` : '<p class="emp">아직 모을 발음이 없어요. 말하기를 하면 자주 틀린 소리가 여기 모여요.</p>'}</section><div class="g2"><div class="two">${averages}</div><section class="card pad"><div class="sec-h"><h2>다음 문장</h2></div><div class="list">${placeRows(s)}</div></section></div></div>${foot}</div>`);
}

export function viewMissing(s) {
  return shell(s, "home", `<section class="pband miss-v"><h1>없는 화면입니다</h1><p>주소가 바뀌었거나 레슨이 없습니다.</p><a class="btn w tap" href="#/">홈으로</a></section>`);
}

/* ── 설정 창 ── */
export function settingsHtml(s) {
  const theme = [["auto", "자동"], ["light", "밝게"], ["dark", "어둡게"]].map(([id, label]) => `<button type="button" data-action="theme" data-theme="${id}" class="${s.prefs.theme === id ? "on" : ""}" aria-pressed="${s.prefs.theme === id}">${label}</button>`).join("");
  const off = s.prefs.noRecognition;
  return `<button class="xc tap" type="button" data-action="close-sheet" aria-label="닫기">${icon("x")}</button><h2 id="sheet-t">설정</h2><div class="sh">
  <div class="set-r"><span><b>듣기 속도</b></span>${speedSeg(s)}</div>
  <div class="set-r"><span><b>음성 인식 없이 연습</b><small>녹음만 하고 스스로 점수를 줘요</small></span><button class="sw${off ? " on" : ""}" type="button" role="switch" aria-checked="${off}" aria-label="음성 인식 없이 연습" data-action="no-recognition"><i></i></button></div>
  <div class="set-r"><span><b>화면 밝기</b></span><div class="seg" role="group" aria-label="화면 밝기">${theme}</div></div>
  <div class="set-r"><span><b>목소리</b><small>일본어와 영어에 알맞은 기기 목소리를 알아서 골라요</small></span><em>자동</em></div>
  <div class="set-r"><span><b>기록은 이 기기에 저장돼요</b><small>녹음한 소리는 새로고침하면 사라져요</small></span></div>
  <div class="set-r"><span><b>인터넷 없이도 열려요</b><small>한 번 연 뒤에는 레슨을 그대로 볼 수 있어요</small></span></div>
  <details><summary>마이크나 소리가 안 될 때</summary><ul><li>마이크가 꺼져 있으면 브라우저 설정에서 허용해 주세요.</li><li>마이크를 찾지 못하면 기기 연결을 확인해 주세요.</li><li>소리가 안 들렸다고 나오면 다시 또렷하게 말해 주세요.</li><li>인식 연결이 끊기면 녹음으로 비교하거나 잠시 뒤 다시 해 주세요.</li><li>녹음이 안 되는 브라우저에서도 듣기와 스스로 평가는 돼요.</li><li>목소리가 안 나오면 다른 브라우저로 열어 주세요.</li></ul></details>
  <details><summary>아이폰에서 쓸 때</summary><ul><li>말하기는 점수만 확인하고, 목소리는 녹음 버튼으로 따로 남겨요.</li></ul></details></div>`;
}
