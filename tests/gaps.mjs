// 간격 점검: 화면 × 폭마다 gaps.js 로 덩어리 사이 간격, 가장자리, 안쪽 여백, 글 넘침을 재고 목록을 낸다.
// 쓰는 법(layout.mjs 와 같다): BASE_URL=http://127.0.0.1:4173/ CHROME=/usr/bin/google-chrome node tests/gaps.mjs [폭들] [화면 이름 거르개]
// 기록은 지어낸 예시(gaps-seed.json)이고 음성 인식은 가짜로 바꿔 돌린다. 목록이 하나라도 나오면 끝남 값 1.
import puppeteer from "puppeteer-core";
import { readFileSync } from "node:fs";

const base = process.env.BASE_URL || "http://127.0.0.1:4173/";
const chrome = process.env.CHROME || "/usr/bin/google-chrome";
const [, , ws = "360,412,800,1440,1920,3840", filter = ""] = process.argv;
const GAPS = readFileSync(new URL("./gaps.js", import.meta.url), "utf8");
const SEED = readFileSync(new URL("./gaps-seed.json", import.meta.url), "utf8");
const HEIGHT = { 360: 780, 412: 915, 800: 1000, 1440: 900, 1920: 1080, 3840: 2160 };
const SF = 'function seedProgress(S,now){var out={version:1,speed:1,current:S.current,lastTrack:S.current.trackId,sentences:{}};\n S.rows.slice().map(function(r){var t;if(r.d===0)t=new Date(now.getTime()-r.m*60000);else{t=new Date(now);t.setDate(t.getDate()-r.d);t.setHours(0,r.m,0,0);}return{id:r.id,a:{at:t.toISOString(),score:r.score,recognized:r.recognized,source:r.source}};}).sort(function(a,b){return a.a.at<b.a.at?-1:1;}).forEach(function(x){var s=out.sentences[x.id]=out.sentences[x.id]||{bestScore:0,attempts:[]};s.attempts=s.attempts.concat([x.a]).slice(-5);s.bestScore=Math.max(s.bestScore,x.a.score);});return out;}';
const seedJs = (extra = "") => `${SF};try{if(!localStorage.getItem('pronounce.progress.v1'))localStorage.setItem('pronounce.progress.v1',JSON.stringify(seedProgress(${SEED},new Date())));${extra}}catch(e){}`;
const DARK = "localStorage.setItem('pronounce.ui.v1',JSON.stringify({theme:'dark'}));";
const FAKE_REC = `class Rec extends EventTarget{start(){setTimeout(()=>{if(window.__say==null){return}const it=[{transcript:window.__say}];it.isFinal=true;const e=new Event('result');e.results=[it];this.dispatchEvent(e);if(!window.__hold)this.dispatchEvent(new Event('end'))},window.__delay??50)}stop(){this.dispatchEvent(new Event('end'))}abort(){}};window.SpeechRecognition=Rec;window.webkitSpeechRecognition=Rec;`;
const NO_REC = "for(const n of ['SpeechRecognition','webkitSpeechRecognition'])Object.defineProperty(window,n,{configurable:true,get:()=>undefined});";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const seed = seedJs(), dark = seedJs(DARK), click = (q) => `document.querySelector(${JSON.stringify(q)}).click();`;
const say = (t) => FAKE_REC + seed + `window.__say=${JSON.stringify(t)};`;
const S = [
  ['home', '#/', seed], ['home-empty', '#/', ''], ['home-dark', '#/', dark], ['home-en', '#/', seed, click('[data-action=lang][data-track=en]')], ['home-more', '#/', seed, "document.querySelector('[data-action=more-review]')?.click()"],
  ['home-result', '#/', say('こひを一杯ください'), click('#mic'), 1500], ['home-fail', '#/', FAKE_REC + seed + "window.__say='';", click('#mic'), 1500],
  ['lessons', '#/lessons/ja/ja-2', seed], ['lessons-en5', '#/lessons/en/en-5', seed], ['lessons-empty', '#/lessons/ja', ''], ['lessons-dark', '#/lessons/en', dark],
  ['practice', '#/practice/ja/ja-2/1', seed], ['practice-empty', '#/practice/ja/ja-1/0', ''], ['practice-en5', '#/practice/en/en-5/7', seed], ['practice-dark', '#/practice/en/en-1/7', dark],
  ['practice-tip', '#/practice/ja/ja-2/1', seed, click('.tg .hint')],
  ['practice-rec', '#/practice/ja/ja-2/1', FAKE_REC + seed + 'window.__say=null;', click('#mic'), 900],
  ['practice-result', '#/practice/ja/ja-2/1', say('こひを一杯ください'), click('#mic'), 1600],
  ['practice-result-en', '#/practice/en/en-5/7', say('please pay attention to the important'), click('#mic'), 1600], ['practice-bad-en', '#/practice/en/en-5/7', say('hello world'), click('#mic'), 1600],
  ['practice-fail', '#/practice/en/en-1/2', FAKE_REC + seed + "window.__say='';", click('#mic'), 2200],
  ['practice-norec', '#/practice/ja/ja-3/2', NO_REC + seed],
  ['stats', '#/stats', seed], ['stats-empty', '#/stats', ''], ['stats-dark', '#/stats', dark], ['stats-day', '#/stats', seed, click('.b14 button:nth-child(4)')], ['stats-prev', '#/stats', seed, click('[data-action=month]')],
  ['settings', '#/', seed, click('[data-action=settings]') + "setTimeout(()=>document.querySelectorAll('#sheet details').forEach(d=>d.open=true),200)", 800, 'sheet'], ['settings-closed', '#/stats', seed, click('[data-action=settings]'), 700, 'sheet'], ['settings-dark', '#/stats', dark, click('[data-action=settings]'), 700, 'sheet'],
  ['missing', '#/practice/ja/none/0', seed],
].filter((s) => !filter || new RegExp(filter).test(s[0]));
const CFG = {
  app: { root: '#app', bars: { left: '.rail', bottom: '.tabbar' }, skipTree: '.rail,.tabbar,.wave,.tg,.h-days,.wkb,.b14,.cells,.segs,.mc,.bar,.cal-g,.seg,.lseg,.mat .mc,.heat',
    blocks: '.card,.hero,.steps,.pband,.pst,.lsc a,.ban', skip: '.rail,.tabbar,.sr,.scrim,.toast,.boot', band: '.hero,.steps,.pband,.pst,.h-side',
    flush: [['.hero', '.steps'], ['.pband', '.ld'], ['.h-main', '.h-side'], ['.hero', '*'], ['.pst', '*'], ['.pband', '*']], heads: 'h2,h3,.sec-h,.ld-h',
    scrollOk: '.lsc', ellOk: '.bar i', btn: 'button,a.btn,.btn,.pill,.mbtn', textSkip: '.sr', btnSkip: '.ctl,.sec-h,.p-prog,.lis,.rw,.cmp,.tg', rowSkip: '.les,.prac,.app', contSkip: '.pst,.hero,.pband', orphanSkip: '.heard *,.tg *', holeSkip: '.lc,.hero,.pst,.pband,.steps,.mat button', // .mat button: 3840 에서 화면 높이를 다섯 줄이 나눠 갖는 레슨 줄(글은 가운데)
    lines: { '칸 밖 글줄': '.page-h h1,.h-eye,.steps .sec-h,.lsc-w .sec-h,.g3,.lb-top,.ld-h,.p-top' }, panes: '.ld,.pside' },
  sheet: { root: '#sheet', blocks: '.card', skip: '.sr', bars: {}, noBottom: true, heads: 'h2,h3,summary', btn: 'button,a.btn,.btn,.pill', band: '#sheet' },
};

const browser = await puppeteer.launch({ executablePath: chrome, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
let total = 0;
for (const w of ws.split(",").map(Number)) for (const [n, h, pre, js, wait = 500, what = "app"] of S) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage(), errs = [];
  await page.setViewport({ width: w, height: HEIGHT[w] || 900, deviceScaleFactor: 1, isMobile: w < 700, hasTouch: w < 700 });
  page.on("pageerror", (e) => errs.push(e.message));
  if (pre) await page.evaluateOnNewDocument(pre);
  await page.goto(base + h, { waitUntil: "load" }); await page.evaluate(() => document.fonts.ready); await sleep(350);
  if (js) { try { await page.evaluate(js); } catch (e) { errs.push(e.message.split("\n")[0]); } await sleep(wait); }
  await page.evaluate(GAPS); const r = await page.evaluate((c) => window.__gaps(c), CFG[what]);
  for (const e of errs) r.finds.push({ k: "ERR", msg: e });
  if (r.finds.length) { total += r.finds.length; console.log(`\n== ${n} @${w}`); for (const f of r.finds) console.log("  " + f.k.padEnd(11) + f.msg); }
  await ctx.close();
}
await browser.close();
console.log(`\n간격 점검: ${total}건`);
process.exit(total ? 1 : 0);
