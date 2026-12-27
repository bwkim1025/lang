import { TRACKS, getLesson, getTrack, neighborSentence, surfaceText } from "./data.js";
import { evaluateAttempt, manualLabel } from "./diff.js";
import { followToday, loadPrefs, monthOf, peakBars, placeFor, savePrefs, sentenceUnits, shiftMonth, unitAt } from "./present.js";
import { lessonsHash, parseHash, practiceHash } from "./route.js";
import {
  fileExtension,
  getRecognitionCtor,
  micErrorMessage,
  openMic,
  pickVoice,
  recognitionErrorMessage,
  speak,
} from "./speech.js";
import { loadProgress, recordAttempt, saveProgress } from "./storage.js";
import { createTake, isIosDevice } from "./take.js";
import { clock, mineBars, settingsHtml, viewHome, viewLessons, viewMissing, viewPractice, viewStats, waveHtml } from "./views.js";

const WIDE = window.matchMedia("(min-width: 1100px)");
const DARK = window.matchMedia("(prefers-color-scheme: dark)");

const ui = {
  phase: "idle",
  error: "",
  result: null,
  offerManual: false,
  notHeard: false,
  playMode: "model",
  startedAt: 0,
  altAfter: false,
  altClip: false,
  clipOn: false,
  tip: null,
  moreReview: false,
  hideBanner: false,
  today: "",
  day: "",
  month: null,
};

let progress = null;
let prefs = null;
let session = null;
let speakHandle = null;
let speechTurn = 0;
let ticker = 0;
let shown = { kind: "", sentenceId: "" };
let toDetail = false;
const clips = new Map();
// 미리보기 틀처럼 주소를 바꿀 수 없는 곳에서만 쓰는 연결. 운영에서는 없습니다.
const bridge = window.DDANG_NAV || null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const currentHash = () => (bridge ? bridge.read() : location.hash);
const goHash = (hash) => { if (bridge) bridge.go(hash); else location.hash = hash; };

function persist() {
  try { progress = saveProgress(localStorage, progress); } catch { /* 화면은 유지합니다. */ }
}

function supportState() {
  return {
    recognition: Boolean(getRecognitionCtor(window)),
    recording: typeof window.MediaRecorder === "function" && Boolean(navigator.mediaDevices?.getUserMedia),
    secure: window.isSecureContext !== false,
    synthesis: typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance === "function",
  };
}

function speedChoice(speed) {
  return Number(speed) >= 0.9 ? 1 : 0.7;
}

function setPrefs(change) {
  prefs = { ...prefs, ...change };
  try { prefs = savePrefs(localStorage, prefs); } catch { /* 화면은 유지합니다. */ }
}

/* ── 지금 자리 ── */
function currentPlace() {
  const current = progress.current;
  if (current) {
    const track = getTrack(current.trackId);
    const lesson = getLesson(track, current.lessonId);
    if (track && lesson) {
      const index = Math.min(Math.max(Number(current.index) || 0, 0), lesson.sentences.length - 1);
      return { track, lesson, index };
    }
  }
  const track = TRACKS[0];
  return { track, lesson: track.lessons[0], index: 0 };
}

/* 연습하는 문장을 바꿔 적는다. 연습 기록의 current·lastTrack 형식은 그대로 */
function rememberPlace(track, lesson, index) {
  const current = { trackId: track.id, lessonId: lesson.id, index };
  const prev = progress.current;
  if (!prev || prev.trackId !== current.trackId || prev.lessonId !== current.lessonId || prev.index !== current.index || progress.lastTrack !== track.id) {
    progress = { ...progress, current, lastTrack: track.id };
    persist();
  }
  const saved = prefs.places[track.id];
  if (!saved || saved.lessonId !== lesson.id || saved.index !== index) {
    setPrefs({ places: { ...prefs.places, [track.id]: { lessonId: lesson.id, index } } });
  }
}

function screenModel() {
  const route = parseHash(currentHash());
  if (route.name === "stats") return { kind: "stats" };
  if (route.name === "lessons") {
    const track = getTrack(route.trackId) || getTrack(progress.lastTrack) || TRACKS[0];
    const lesson = getLesson(track, route.lessonId) || track.lessons.find((item) => item.id === progress.current?.lessonId && progress.current?.trackId === track.id) || track.lessons[0];
    return { kind: "lessons", track, lesson };
  }
  if (route.name === "practice") {
    const track = getTrack(route.trackId);
    const lesson = getLesson(track, route.lessonId);
    if (!track || !lesson) return { kind: "missing" };
    const index = Math.min(Math.max(route.index, 0), lesson.sentences.length - 1);
    return { kind: "practice", track, lesson, index, sentence: lesson.sentences[index] };
  }
  const place = currentPlace();
  return { kind: "home", ...place, sentence: place.lesson.sentences[place.index] };
}

function bannerText(support) {
  if (prefs.noRecognition && support.recognition && support.secure) {
    return ui.hideBanner ? "" : "음성 인식 없이 연습하고 있어요. 녹음해서 비교해 보세요.";
  }
  if (support.recognition && support.secure) return "";
  return progress.hideUnsupported ? "" : "이 브라우저에서는 음성 인식이 안 돼요. 녹음해서 비교해 주세요.";
}

function viewState(model) {
  const support = supportState();
  const ios = isIosDevice() && support.recognition;
  const clip = model.sentence ? clips.get(model.sentence.id) || null : null;
  return {
    progress,
    prefs,
    ui,
    clip,
    place: currentPlace(),
    wide: WIDE.matches,
    dark: isDark(),
    speed: speedChoice(progress.speed),
    selfMode: !support.recognition || !support.secure || prefs.noRecognition,
    iosRecord: ios && support.recording && !clip,
    banner: bannerText(support),
  };
}

/* ── 그리기 ── */
const TITLES = { home: "땡이네 발음 연습", lessons: "레슨 · 땡이네 발음 연습", practice: "연습 · 땡이네 발음 연습", stats: "기록 · 땡이네 발음 연습", missing: "땡이네 발음 연습" };

function paint() {
  const root = document.getElementById("app");
  if (!root) return;
  const model = screenModel();
  Object.assign(ui, followToday(ui)); // 자정을 넘겨 켜 둔 화면도 오늘을 따라간다
  if (model.kind === "practice") rememberPlace(model.track, model.lesson, model.index);
  shown = { kind: model.kind, sentenceId: model.sentence?.id || "" };
  document.title = TITLES[model.kind] || TITLES.home;
  const state = viewState(model);
  const top = window.scrollY;
  const shelf = $(".lsc", root)?.scrollLeft || 0;
  const focus = focusKey(root);
  if (model.kind === "home") root.innerHTML = viewHome(state, model);
  else if (model.kind === "lessons") root.innerHTML = viewLessons(state, model);
  else if (model.kind === "stats") root.innerHTML = viewStats(state);
  else if (model.kind === "practice") root.innerHTML = viewPractice(state, model);
  else root.innerHTML = viewMissing(state);
  arrange(state, model);
  window.scrollTo(0, top);
  if (shelf && $(".lsc", root)) $(".lsc", root).scrollLeft = shelf;
  if (focus) $(focus, root)?.focus({ preventScroll: true });
  ensureTicker();
}

/* 다시 그려도 키보드 초점을 잃지 않게 */
function focusKey(root) {
  const el = document.activeElement;
  if (!el || el === root || !root.contains(el)) return "";
  if (el.id) return `#${el.id}`;
  if (!el.dataset.action) return "";
  return `[data-action]${Object.entries(el.dataset).map(([key, value]) => `[data-${key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}="${CSS.escape(value)}"]`).join("")}`;
}

/* 화면이 놓인 뒤에 재는 것: 큰 문장 크기, 물결 띠 개수, PC에서 따라오는 면 */
function arrange(state, model) {
  const panel = $(".pst, .lb");
  if (panel) {
    panel.classList.remove("stick");
    panel.style.alignSelf = "start";
    const height = panel.offsetHeight;
    panel.style.alignSelf = "";
    if (WIDE.matches && height <= window.innerHeight + 1) panel.classList.add("stick");
  }
  fitTarget(model);
  const wave = $("#wave");
  if (wave && model.sentence) {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const { cls, html } = waveHtml(state, model, Math.max(36, Math.min(240, Math.round(wave.clientWidth / (rem * 0.44)))));
    wave.className = cls;
    wave.innerHTML = html;
  }
}

function fitTarget(model) {
  const text = $("#tg");
  const stage = $("#stage");
  if (!text || !stage || !stage.clientWidth) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const pad = getComputedStyle(stage);
  const width = stage.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
  const wide = WIDE.matches;
  const most = model.track.id === "ja" ? (wide ? 2 : 3) : wide ? 3 : 4;
  const top = (wide ? (model.kind === "home" ? 5.6 : 4.8) : 3.3) * rem;
  const sizeFor = (lines) => {
    let low = 1.45 * rem;
    let high = top;
    for (let turn = 0; turn < 9; turn += 1) {
      const size = (low + high) / 2;
      text.style.fontSize = `${size}px`;
      const line = parseFloat(getComputedStyle(text).lineHeight);
      const fits = text.scrollWidth <= width + 1 && text.offsetHeight <= line * lines + 2 && $$(".u, .w", text).every((el) => el.offsetWidth <= width);
      if (fits) low = size;
      else high = size;
    }
    return low;
  };
  // 줄 수가 적은 쪽이 충분히 크면 그쪽을 쓴다. 글자를 조금만 줄여 한 줄에 들어가면 한 줄로 둔다.
  let low = sizeFor(1);
  if (low < top * 0.85) {
    for (let lines = Math.min(2, most); lines <= most; lines += 1) {
      low = sizeFor(lines);
      if (low >= top * 0.74) break;
    }
  }
  text.style.fontSize = `${low}px`;
}

function rearrange() {
  const model = screenModel();
  arrange(viewState(model), model);
}

function ensureTicker() {
  window.clearInterval(ticker);
  if (ui.phase !== "recording") return;
  ticker = window.setInterval(() => {
    const node = document.getElementById("live-time");
    if (node) node.textContent = clock(Date.now() - ui.startedAt);
  }, 250);
}

/* 스스로 점수를 남겨야 할 때 그 칸이 화면 밖에 있으면 보이게 */
function revealSelfCheck() {
  const card = $(".selfcheck");
  if (!card || WIDE.matches) return;
  const box = card.getBoundingClientRect();
  const bottom = $(".tabbar")?.getBoundingClientRect().top || window.innerHeight;
  if (box.bottom > bottom) window.scrollBy({ top: box.bottom - bottom + 16, behavior: "smooth" });
}

let toastTimer = 0;
function toast(message) {
  const node = document.getElementById("toast");
  node.textContent = message;
  node.classList.add("on");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.classList.remove("on"), 2200);
}

/* ── 밝기, 설정 창 ── */
function isDark() {
  return prefs.theme === "dark" || (prefs.theme === "auto" && DARK.matches);
}

function applyTheme() {
  const dark = isDark();
  document.documentElement.classList.toggle("dark", dark);
  $('meta[name="theme-color"]')?.setAttribute("content", dark ? "#C04D77" : "#EC6C96");
}

const sheetOpen = () => $("#sheet").classList.contains("open");
let sheetFrom = null;

function paintSheet() {
  const sheet = $("#sheet");
  const open = $$("details", sheet).map((item) => item.open);
  const focus = focusKey(sheet);
  sheet.innerHTML = settingsHtml(viewState(screenModel()));
  $$("details", sheet).forEach((item, index) => { item.open = Boolean(open[index]); });
  if (focus) $(focus, sheet)?.focus({ preventScroll: true });
}

function openSheet() {
  sheetFrom = focusKey(document.getElementById("app"));
  paintSheet();
  $("#scrim").classList.add("open");
  $("#sheet").classList.add("open");
  $("#sheet").scrollTop = 0;
  document.getElementById("app").inert = true;
  $("#sheet").focus({ preventScroll: true });
}

function closeSheet() {
  if (!sheetOpen()) return;
  $("#scrim").classList.remove("open");
  $("#sheet").classList.remove("open");
  document.getElementById("app").inert = false;
  if (sheetFrom) $(sheetFrom, document.getElementById("app"))?.focus({ preventScroll: true });
}

/* ── 듣기 ── */
function activeSentence() {
  const model = screenModel();
  return model.sentence ? model : null;
}

function stopClip() {
  ui.clipOn = false;
  ui.altClip = false;
  const audio = document.getElementById("clip");
  if (audio && !audio.paused) audio.pause();
}

function stopSpeaking() {
  speechTurn += 1;
  ui.altAfter = false;
  stopClip();
  try { speakHandle?.cancel(); } catch { /* ignore */ }
  speakHandle = null;
  if (ui.phase === "speaking") ui.phase = "idle";
}

function abandonSession() {
  const take = session;
  session = null;
  if (!take) return;
  ui.phase = "idle";
  take.cancel?.();
}

function saveClip(sentenceId, info, seconds) {
  const previous = clips.get(sentenceId);
  if (previous?.url) URL.revokeObjectURL(previous.url);
  const clip = {
    url: URL.createObjectURL(info.blob),
    blob: info.blob,
    mimeType: info.mimeType || info.blob.type,
    seconds: seconds || 0,
    peaks: null,
  };
  clips.set(sentenceId, clip);
  ui.playMode = "alt";
  if (clip.blob.size) clipPlayer().src = clip.url; // 소리가 들어오기 전에 끝난 빈 녹음은 미리 열지 않는다
  readPeaks(clip, sentenceId);
}

/* 녹음한 소리의 실제 크기로 물결을 그린다. 못 읽으면 고른 막대로 둔다. */
async function readPeaks(clip, sentenceId) {
  try {
    const context = new OfflineAudioContext(1, 1, 44100);
    const audio = await context.decodeAudioData(await clip.blob.arrayBuffer());
    clip.peaks = peakBars(audio.getChannelData(0), 44);
    if (clips.get(sentenceId) === clip && shown.sentenceId === sentenceId && $("#mine-bars")) $("#mine-bars").innerHTML = mineBars(clip);
  } catch { /* 물결은 장식이라 없어도 됩니다. */ }
}

function onListen(model, mode = "model") {
  if (ui.phase === "speaking" || ui.clipOn) {
    stopSpeaking();
    paint();
    return;
  }
  if (session) return;
  if (mode === "mine") {
    playClip();
    return;
  }
  const turn = ++speechTurn;
  ui.altAfter = mode === "alt";
  const voice = pickVoice(window.speechSynthesis?.getVoices?.() || [], model.track.lang);
  ui.phase = "speaking";
  ui.error = "";
  paint();
  const handle = speak({
    synth: window.speechSynthesis,
    Utterance: window.SpeechSynthesisUtterance,
    text: surfaceText(model.sentence),
    lang: model.track.lang,
    rate: speedChoice(progress.speed) >= 0.9 ? 1 : 0.7,
    voice,
    onend: () => {
      if (turn !== speechTurn) return;
      const playNext = ui.altAfter;
      ui.altAfter = false;
      ui.phase = "idle";
      if (playNext) playClip(true);
      else paint();
    },
    onerror: () => {
      if (turn !== speechTurn) return;
      ui.phase = "idle";
      ui.altAfter = false;
      ui.error = "목소리 재생에 실패했습니다.";
      paint();
    },
  });
  if (!handle.ok) {
    ui.phase = "idle";
    ui.error = "이 브라우저에서는 목소리 듣기를 지원하지 않습니다.";
    paint();
    return;
  }
  speakHandle = handle;
  followSpeech(handle.utterance, model, turn);
}

/* 듣는 동안 읽는 낱말을 밝힌다. 기기 목소리가 자리를 알려 줄 때만 */
function followSpeech(utterance, model, turn) {
  if (!utterance) return;
  const units = sentenceUnits(model.sentence);
  utterance.onboundary = (event) => {
    if (turn !== speechTurn || (event.name && event.name !== "word")) return;
    const target = $("#tg");
    const index = unitAt(units, event.charIndex || 0);
    if (!target || index < 0) return;
    target.classList.add("pl");
    $$("[data-u]", target).forEach((el) => el.classList.toggle("nowp", Number(el.dataset.u) === index));
  };
}

function clipPlayer() {
  let audio = document.getElementById("clip");
  if (audio) return audio;
  audio = document.createElement("audio");
  audio.id = "clip";
  audio.className = "clip";
  audio.addEventListener("ended", () => {
    if (!ui.clipOn) return;
    ui.clipOn = false;
    ui.altClip = false;
    paint();
  });
  document.body.appendChild(audio);
  return audio;
}

function playClip(alternating = false) {
  const model = activeSentence();
  const clip = model && clips.get(model.sentence.id);
  if (!clip) { paint(); return; }
  const audio = clipPlayer();
  if (audio.src !== clip.url) audio.src = clip.url;
  audio.currentTime = 0;
  ui.clipOn = true;
  ui.altClip = alternating;
  ui.error = "";
  paint();
  audio.play().catch(() => {
    if (!ui.clipOn || audio.src !== clip.url) return;
    ui.clipOn = false;
    ui.altClip = false;
    ui.error = "녹음을 재생하지 못했어요. 내 녹음 버튼을 다시 눌러 주세요.";
    paint();
  });
}

/* ── 말하기, 녹음 ── */
function beginTake(model, { recognition, recording }) {
  stopSpeaking();
  const previous = session;
  session = null;
  previous?.cancel?.();
  const ios = isIosDevice();
  const take = createTake({
    Recognition: recognition ? getRecognitionCtor(window) : null,
    lang: model.track.lang,
    continuous: ios,
    wantRecording: Boolean(recording) && !(ios && recognition),
    openMic: () => openMic(navigator.mediaDevices),
    MediaRecorder: window.MediaRecorder,
    isTypeSupported: typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported
      ? (type) => MediaRecorder.isTypeSupported(type)
      : null,
  });
  session = take;
  ui.phase = "preparing";
  ui.startedAt = 0;
  ui.error = "";
  ui.result = null;
  ui.offerManual = false;
  ui.notHeard = false;
  ui.tip = null;
  paint();
  take.onPhase((phase) => {
    if (session !== take || (phase !== "recording" && phase !== "processing")) return;
    ui.phase = phase;
    if (phase === "recording") ui.startedAt = Date.now();
    paint();
  });
  take.start();
  take.finished.then((result) => {
    if (session !== take || result?.ignored) return;
    session = null;
    if (result.reason === "stop" && !ui.startedAt && !result.micError) {
      ui.phase = "idle";
      paint();
      return;
    }
    applyTakeResult(model, result, recognition);
  });
}

function onSpeak(model) {
  const support = supportState();
  if (!getRecognitionCtor(window) || !support.secure) {
    ui.error = "이 브라우저에서는 음성 인식이 안 돼요. 녹음해서 비교해 주세요.";
    ui.offerManual = true;
    paint();
    return;
  }
  beginTake(model, { recognition: true, recording: support.recording });
}

function onRecord(model) {
  if (!supportState().recording || !supportState().secure) {
    ui.error = "이 브라우저에서는 녹음 파일을 만들 수 없습니다.";
    paint();
    return;
  }
  beginTake(model, { recognition: false, recording: true });
}

function applyTakeResult(model, result, recognition) {
  const seconds = ui.startedAt ? (Date.now() - ui.startedAt) / 1000 : 0;
  ui.phase = "idle";
  if (result?.clip?.blob) saveClip(model.sentence.id, result.clip, seconds);
  const current = activeSentence();
  if (!current || current.sentence.id !== model.sentence.id) {
    paint();
    return;
  }
  if (result?.finalText) {
    const evaluation = evaluateAttempt(model.sentence, result.finalText);
    progress = recordAttempt(progress, model.sentence.id, {
      at: new Date().toISOString(),
      score: evaluation.score,
      recognized: evaluation.recognized,
      source: "recognition",
    });
    persist();
    ui.result = { sentenceId: model.sentence.id, evaluation, at: Date.now() }; // at: 방금 받은 점수만 한 번 반짝이게
    ui.offerManual = false;
    ui.error = result.micError ? micErrorMessage(result.micError) : "";
  } else {
    ui.result = null;
    ui.offerManual = true;
    const permission = result?.error === "not-allowed" || result?.error === "service-not-allowed";
    ui.error = permission
      ? recognitionErrorMessage(result.error)
      : result?.clip?.blob
        ? "말을 알아듣지 못했어요. 녹음을 듣고 스스로 점수를 남겨 주세요."
        : "말을 알아듣지 못했어요. 스스로 점수를 남겨 주세요.";
    if (result?.clip?.blob && !recognition) ui.error = "";
    if (!result?.clip?.blob && result?.micError) ui.error = micErrorMessage(result.micError);
    ui.notHeard = recognition && !permission && !(!result?.clip?.blob && result?.micError);
  }
  paint();
  if (ui.offerManual) revealSelfCheck();
}

function onRate(model, score) {
  const value = Number(score);
  if (![40, 75, 100].includes(value)) return;
  progress = recordAttempt(progress, model.sentence.id, {
    at: new Date().toISOString(),
    score: value,
    recognized: "",
    source: "manual",
  });
  persist();
  ui.result = {
    sentenceId: model.sentence.id,
    evaluation: { manual: true, score: value, label: manualLabel(value), hints: [], recognized: "" },
  };
  ui.error = "";
  ui.notHeard = false;
  ui.offerManual = false;
  paint();
  if (value === 100) {
    const next = neighborSentence(model.track, model.lesson.id, model.index, 1);
    if (next) {
      toast("다음 문장으로 넘어가요");
      goHash(practiceHash(model.track.id, next.lessonId, next.index));
    }
  }
}

function onDownload(model) {
  const clip = clips.get(model.sentence.id);
  if (!clip) return;
  const link = document.createElement("a");
  link.href = clip.url;
  link.download = `${model.sentence.id}.${fileExtension(clip.mimeType)}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  toast("녹음 파일을 저장해요");
}

/* ── 누르기 ── */
function resetScreen() {
  stopSpeaking();
  abandonSession();
  ui.phase = "idle";
  ui.error = "";
  ui.result = null;
  ui.offerManual = false;
  ui.notHeard = false;
  ui.tip = null;
}

/* 첫 화면에서 자리만 바꾼다(화면은 그대로) */
function moveHere(track, lesson, index) {
  resetScreen();
  rememberPlace(track, lesson, index);
  paint();
}

function setTheme(theme) {
  setPrefs({ theme });
  applyTheme();
  paint();
}

const ACTIONS = {
  settings: openSheet,
  "close-sheet": closeSheet,
  theme: (data) => setTheme(data.theme),
  "theme-flip": () => setTheme(isDark() ? "light" : "dark"),
  "no-recognition": () => {
    resetScreen();
    ui.hideBanner = false;
    setPrefs({ noRecognition: !prefs.noRecognition });
    paint();
    toast(prefs.noRecognition ? "녹음하고 스스로 점수를 줘요" : "음성 인식으로 점수를 매겨요");
  },
  "open-lesson": (data) => {
    const track = getTrack(data.track);
    const lesson = getLesson(track, data.lesson);
    if (!track || !lesson) return;
    toDetail = !WIDE.matches;
    const hash = lessonsHash(track.id, lesson.id);
    if (currentHash() === hash) showDetail();
    else goHash(hash);
  },
  dismiss: () => {
    if (prefs.noRecognition && supportState().recognition) ui.hideBanner = true;
    else {
      progress = { ...progress, hideUnsupported: true };
      persist();
    }
    paint();
  },
  speed: (data) => {
    progress = { ...progress, speed: Number(data.speed) };
    persist();
    paint();
  },
  mode: (data) => {
    ui.playMode = data.mode || "model";
    paint();
  },
  "more-review": () => { ui.moreReview = !ui.moreReview; paint(); },
  day: (data) => {
    ui.day = data.day;
    ui.month = monthOf(data.day);
    paint();
  },
  month: (data) => { ui.month = shiftMonth(ui.month, Number(data.delta)); paint(); },
  lang: (data) => {
    const track = getTrack(data.track);
    if (!track || track.id === currentPlace().track.id) return;
    const place = placeFor(track, progress, prefs);
    moveHere(track, place.lesson, place.index);
  },
  place: (data) => {
    const track = getTrack(data.track);
    const lesson = getLesson(track, data.lesson);
    if (lesson) moveHere(track, lesson, Number(data.index) || 0);
  },
};

const SENTENCE_ACTIONS = {
  listen: (model) => onListen(model, "model"),
  "stop-speak": () => { stopSpeaking(); paint(); },
  speak: onSpeak,
  "stop-take": () => session?.stop?.(),
  record: onRecord,
  rate: (model, data) => onRate(model, data.score),
  download: onDownload,
  "play-mine": (model) => onListen(model, "mine"),
  "play-selected": (model) => onListen(model, clips.has(model.sentence.id) ? ui.playMode : "model"),
  tip: (model, data) => {
    const index = Number(data.unit);
    ui.tip = ui.tip === index ? null : index;
    paint();
  },
  "next-here": (model) => {
    const next = neighborSentence(model.track, model.lesson.id, model.index, 1);
    if (next) moveHere(model.track, getLesson(model.track, next.lessonId), next.index);
  },
};

function onClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const { action } = button.dataset;
  if (ACTIONS[action]) {
    ACTIONS[action](button.dataset);
    if (sheetOpen()) paintSheet();
    return;
  }
  const model = activeSentence();
  if (model) SENTENCE_ACTIONS[action]?.(model, button.dataset);
}

function showDetail() {
  toDetail = false;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("#ldet")?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
}

function onRoute() {
  const model = screenModel();
  const before = shown;
  // 첫 화면에서 말한 결과를 같은 문장의 연습 화면으로 이어 본다.
  const keep = before.sentenceId && model.sentence?.id === before.sentenceId && !session && ui.phase === "idle";
  const { result, error, offerManual, notHeard } = ui;
  resetScreen();
  if (keep) Object.assign(ui, { result, error, offerManual, notHeard });
  closeSheet();
  applyTheme();
  paint();
  if (model.kind === "lessons" && before.kind === "lessons") {
    if (toDetail) showDetail();
    return;
  }
  toDetail = false;
  document.getElementById("main")?.focus?.({ preventScroll: true });
  window.scrollTo(0, 0);
}

function boot() {
  try { progress = loadProgress(localStorage); } catch { progress = loadProgress({ getItem: () => null, setItem() {} }); }
  try { prefs = loadPrefs(localStorage); } catch { prefs = loadPrefs({ getItem: () => null }); }
  applyTheme();
  document.addEventListener("click", onClick);
  $("#scrim").addEventListener("click", closeSheet);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeSheet(); });
  window.addEventListener("pagehide", () => {
    stopSpeaking();
    abandonSession();
    window.clearInterval(ticker);
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) paint();
  });
  window.addEventListener("hashchange", onRoute);
  // 탭이 가려져 있는 동안에는 반짝임을 멈춘다(css 의 html.away)
  document.addEventListener("visibilitychange", () => document.documentElement.classList.toggle("away", document.hidden));
  DARK.addEventListener("change", () => { applyTheme(); paint(); });
  WIDE.addEventListener("change", paint);
  let resizing = 0;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizing);
    resizing = window.setTimeout(rearrange, 80);
  });
  window.speechSynthesis?.addEventListener?.("voiceschanged", () => {});
  paint();
  document.fonts?.ready?.then(rearrange);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
}

boot();
