import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// 간격 규칙: 덩어리 사이 --stack, 화면 끝에서 칸까지 --gutter, 칸 안쪽 --pad, 칸 밖 글줄 --band.
// 간격은 담는 쪽이 gap 으로 갖는다. 칸마다 따로 준 margin 이 다시 생기지 않게 막는다.
const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function rules(text) {
  const out = [];
  let depth = 0;
  let start = 0;
  let selector = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "{") {
      const head = text.slice(start, i).trim();
      if (head.startsWith("@")) {
        start = i + 1; // @media 안으로 들어간다
        if (/^@(font-face|keyframes)/.test(head)) {
          const end = head.startsWith("@font-face") ? text.indexOf("}", i) : closing(text, i);
          i = end;
          start = end + 1;
        }
        continue;
      }
      selector = head;
      depth = i + 1;
    } else if (ch === "}") {
      if (selector) out.push({ selector, body: text.slice(depth, i) });
      selector = "";
      start = i + 1;
    }
  }
  return out;
}

function closing(text, open) {
  let level = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "{") level += 1;
    if (text[i] === "}") {
      level -= 1;
      if (level === 0) return i;
    }
  }
  return text.length;
}

const all = rules(css);

test("the spacing scale is defined once at the root, with a PC step", () => {
  const root = all.filter((rule) => rule.selector === ":root").map((rule) => rule.body).join(";");
  for (const name of ["--sp-1", "--sp-6", "--stack", "--gutter", "--pad", "--band"]) assert.ok(root.includes(`${name}:`), name);
  assert.match(css, /@media \(min-width:1100px\)\{:root\{--stack:var\(--sp-4\);--gutter:var\(--sp-5\);--band:calc\(var\(--gutter\) \+ var\(--pad\)\)\}\}/);
});

test("containers own the gap between sibling blocks", () => {
  for (const name of [".grid", ".col", ".two", ".g2", ".pside", ".ld", ".lsc"]) {
    const first = all.find((rule) => rule.selector === name);
    assert.ok(first, name);
    assert.match(first.body, /gap:var\(--stack\)/, name);
  }
  // 뒤에서 gap 을 다른 값으로 덮어쓰지 않는다
  for (const rule of all) {
    if (!rule.selector.split(",").some((part) => /^\.(grid|col|two|g2|pside|ld|lsc)$/.test(part.trim()))) continue;
    const gap = /(?:^|;)\s*gap:([^;]+)/.exec(rule.body);
    if (gap) assert.equal(gap[1].trim(), "var(--stack)", `${rule.selector} gap`);
  }
});

test("cards take no margin of their own", () => {
  for (const rule of all) {
    for (const part of rule.selector.split(",")) {
      const last = part.trim().split(/[\s>+~]+/).pop();
      if (!/\.(card|lc)(?![\w-])/.test(last)) continue;
      assert.doesNotMatch(rule.body, /(?:^|;)\s*margin(?:-top|-bottom|-left|-right)?:/, `${part.trim()} has a margin`);
    }
  }
});

test("bands bleed and indent by the variables, not by fixed numbers", () => {
  for (const rule of all) {
    const margin = /(?:^|;)\s*margin:([^;]+)/.exec(rule.body);
    if (margin && /(^|\s)-(\.75|1|1\.25)rem/.test(margin[1])) assert.fail(`${rule.selector} bleeds by a fixed number: ${margin[1]}`);
  }
  const band = [".hbar", ".h-main", ".steps", ".page-h", ".lb-top", ".p-top", ".p-prog", ".g3", ".lsc-w .sec-h"];
  for (const name of band) {
    const first = all.find((rule) => rule.selector === name);
    assert.ok(first, name);
    assert.match(first.body, /padding:[^;]*var\(--band\)/, name);
    const later = all.filter((rule) => rule.selector === name).slice(1);
    for (const rule of later) assert.doesNotMatch(rule.body, /(?:^|;)\s*padding:[^;]*\d[^;]*\s[\d.]+rem\s/, `${name} is indented again by a fixed number`);
  }
});
