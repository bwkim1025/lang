import test from "node:test";
import assert from "node:assert/strict";
import { STORAGE_KEY, emptyProgress, recordAttempt } from "../js/storage.js";
import { exportScores } from "../js/practice.js";

test("guided practice, manual rating, transfer confirmation and summary", async () => {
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
  await import("../js/app.js");
  assert.match(root.innerHTML, /새 문장 4개/);
  action("mix-start");
  assert.match(root.innerHTML, /남은 시간/);
  assert.match(location.hash, /practice\/ja/);
  action("rate", { score: "100" });
  assert.match(location.hash, /practice\/ja/);
  assert.equal(JSON.parse(stored).sentences["ja-1-01"].bestScore, 100);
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
  const before = stored;
  await restore();
  assert.equal(stored, before);
  window.confirm = () => true;
  await restore();
  assert.equal(JSON.parse(stored).sentences["en-1-02"].bestScore, 75);
  assert.equal(JSON.parse(stored).sentences["ja-1-01"].bestScore, 100);
  action("week-copy");
  assert.match(summary, /1일 연습 .*2개/);
  const after = stored;
  await restore();
  assert.deepEqual(JSON.parse(stored).sentences, JSON.parse(after).sentences);
});
