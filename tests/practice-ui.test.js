import test from "node:test";
import assert from "node:assert/strict";
import { STORAGE_KEY, emptyProgress, recordAttempt } from "../js/storage.js";
import { exportScores } from "../js/practice.js";

function setup() {
  const listeners = {};
  const addEventListener = (k, fn) => { listeners[k] = fn; };
  const root = {
    classList: { add() {} }, innerHTML: "", querySelector: () => ({}), addEventListener,
  };
  let stored, summary;
  globalThis.localStorage = {
    getItem: (k) => k === STORAGE_KEY ? stored : null,
    setItem: (k, value) => { assert.equal(k, STORAGE_KEY); stored = value; },
  };
  globalThis.location = { hash: "#/" };
  globalThis.document = { getElementById: (id) => id === "app" ? root : null, querySelector: () => null };
  globalThis.window = { addEventListener, setInterval: () => 1, clearInterval() {}, confirm: () => false };
  Object.defineProperty(globalThis, "navigator", { configurable: true,
    value: { clipboard: { writeText: (t) => { summary = t; } } } });
  const action = (name, more = {}) => {
    const hash = location.hash;
    listeners.click({ target: { closest: () => ({ dataset: { action:name, ...more } }) } });
    if (hash !== location.hash) listeners.hashchange();
  };
  return { root, action, listeners, getStored: () => stored, getSummary: () => summary };
}

test("guided practice, manual rating, transfer confirmation and summary", async () => {
  const { root, action, listeners, getStored, getSummary } = setup();
  await import("../js/app.js");
  assert.match(root.innerHTML, /새 문장 4개/);
  action("mix-start");
  assert.match(root.innerHTML, /남은 시간/);
  assert.match(location.hash, /practice\/ja/);
  action("rate", { score: "100" });
  assert.match(location.hash, /practice\/ja/);
  assert.equal(JSON.parse(getStored()).sentences["ja-1-01"].bestScore, 100);
  action("mix-next");
  assert.match(location.hash, /practice\/en/);
  action("mix-next");
  action("mix-next");
  action("mix-next");
  assert.equal(location.hash, "#/stats");
  const source = recordAttempt(emptyProgress(), "en-1-02", {
    score: 75, source: "manual", at: new Date().toISOString(),
  });
  const file = { text: async () => exportScores(source), size: 250 };
  const restore = async () => {
    listeners.change({ target: { id:"scores-file", files:[file] } });
    await new Promise((resolve) => setImmediate(resolve));
  };
  const before = getStored();
  await restore();
  assert.equal(getStored(), before);
  window.confirm = () => true;
  await restore();
  assert.equal(JSON.parse(getStored()).sentences["en-1-02"].bestScore, 75);
  assert.equal(JSON.parse(getStored()).sentences["ja-1-01"].bestScore, 100);
  action("week-copy");
  assert.match(getSummary(), /1일 연습 .*2개/);
  const after = getStored();
  await restore();
  assert.deepEqual(JSON.parse(getStored()).sentences, JSON.parse(after).sentences);
});

test("microphone denial leaves conversation playback and manual progress available", async () => {
  const { root, action, listeners, getStored } = setup();
  let spoken;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.speechSynthesis = { speak(utterance) { spoken = utterance; } };
  window.MediaRecorder = class {};
  navigator.mediaDevices = { async getUserMedia() { throw new DOMException("denied", "NotAllowedError"); } };
  location.hash = "#/practice/ja/ja-7/2";
  await import("../js/app.js?conversation");
  assert.match(root.innerHTML, /3\/4/);
  action("record");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(root.innerHTML, /마이크 없이 ‘듣기’/);
  assert.deepEqual(JSON.parse(getStored()).sentences, {});
  action("listen");
  assert.equal(spoken.lang, "ja-JP");
  assert.equal(spoken.text, "チェックインまで荷物を預かっていただけますか。");
  spoken.onend();
  action("rate", { score: "75" });
  assert.equal(JSON.parse(getStored()).sentences["ja-7-03"].bestScore, 75);
  location.hash = "#/";
  listeners.hashchange();
  assert.match(root.innerHTML, /여행 중 부탁과 질문 · 3\/4/);
  assert.match(root.innerHTML, /1\/52 문장/);
  assert.match(root.innerHTML, /1\/4 · 평균 75/);
  location.hash = "#/practice/en/en-8/3";
  listeners.hashchange();
  assert.match(root.innerHTML, /4\/4/);
  action("listen");
  assert.equal(spoken.lang, "en-US");
  assert.equal(spoken.text, "That makes total sense—let's go with that plan.");
  spoken.onend();
  window.speechSynthesis.speak = () => { throw Error("device voice unavailable"); };
  action("listen");
  assert.match(root.innerHTML, /목소리 재생에 실패했습니다/);
  assert.match(root.innerHTML, /data-action="listen"/);
  delete window.speechSynthesis;
  action("listen");
  assert.match(root.innerHTML, /듣기를 지원하지 않습니다/);
});

test("recognition-only results show a stress cue and never claim pronunciation accuracy", async () => {
  const { root, action, getStored } = setup();
  let recognition;
  window.SpeechRecognition = class extends EventTarget {
    start() { recognition = this; }
    stop() {}
    abort() {}
  };
  location.hash = "#/practice/en/en-5/0";
  await import("../js/app.js?recognition_only");
  action("speak");
  const words = Object.assign([{transcript:"I have an appointment at three."}], {isFinal:true});
  recognition.dispatchEvent(Object.assign(new Event("result"), {results:[words]}));
  recognition.dispatchEvent(new Event("end"));
  await new Promise(resolve => setImmediate(resolve));
  assert.match(root.innerHTML, /인식 문장 일치/);
  assert.match(root.innerHTML, /발음과 강세는 녹음으로/);
  assert.match(root.innerHTML, /ap-POINT-ment/);
  assert.doesNotMatch(root.innerHTML, /기기 음성 → 내 녹음 듣기|아주 좋아요|어긋난 부분이 없습니다/);
  assert.equal(JSON.parse(getStored()).sentences["en-5-01"].bestScore, 100);
});
