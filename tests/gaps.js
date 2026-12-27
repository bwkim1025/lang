// 간격 재는 함수(브라우저 안에서 돈다). tests/gaps.mjs 가 화면마다 넣어 부른다. window.__gaps(cfg) → { finds:[{k,msg}], stat:{} }
// cfg: { root, blocks, skip, heads, bars:{left,bottom,top}, flush:[[selA,selB]], band, padSkip, btnRows, rowSkip }
// 블록 = 카드·판·띠처럼 바탕/그림자/테두리가 있는 덩어리. 형제끼리 간격, 가장자리, 안쪽 여백, 글 넘침을 잰다.
window.__gaps = (cfg = {}) => {
  const de = document.documentElement, vw = de.clientWidth, R = (n) => Math.round(n * 10) / 10;
  const root = document.querySelector(cfg.root || 'body'); if (!root) return { finds: [{ k: 'ERR', msg: 'no root ' + cfg.root }], stat: {} };
  const cs = (e) => getComputedStyle(e), rect = (e) => e.getBoundingClientRect();
  const vis = (e) => { const r = rect(e), c = cs(e); if (r.width <= 0.5 || r.height <= 0.5 || c.visibility === 'hidden' || c.display === 'none' || +c.opacity <= 0.01) return false; const d = e.closest('details:not([open])'); return !(d && d !== e && !e.closest('summary')); };
  const inflow = (e) => !/absolute|fixed/.test(cs(e).position);
  const alpha = (col) => { const m = /rgba?\(([^)]+)\)/.exec(col); if (!m) return 0; const p = m[1].split(/[,/ ]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
  const nm = (e) => { if (!e) return '∅'; const c = String(e.className?.baseVal ?? e.className ?? '').trim().split(/\s+/).slice(0, 3).join('.'); return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (c ? '.' + c : '') + ' "' + (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 14) + '"'; };
  const sig = (e) => e.tagName.toLowerCase() + '.' + String(e.className?.baseVal ?? e.className ?? '').trim().split(/\s+/).filter((c) => !(cfg.stateCls || /^(on|cur|open|hi|mid|low|td|sel|active|now|done|is-.*|has-.*)$/).test(c)).sort().join('.');
  const M = (e, s) => { try { return s && e.matches(s); } catch { return false; } };
  const surface = (e) => { const c = cs(e); if (/inline$/.test(c.display) || c.display === 'contents') return false;
    const bg = alpha(c.backgroundColor) > 0.03 || c.backgroundImage !== 'none', sh = c.boxShadow !== 'none', bd = ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(c['border' + s + 'Width']) >= 0.5 && alpha(c['border' + s + 'Color']) > 0.05);
    return bg || sh || bd; };
  const isBlock = (e) => { if (M(e, cfg.skip)) return false; if (M(e, cfg.blocks)) return true; const r = rect(e); return r.width >= 96 && r.height >= 36 && surface(e) && !e.closest('svg'); };
  const all = [root, ...root.querySelectorAll('*')].filter((e) => vis(e) && !e.closest('svg,[data-gap-skip]') && !(cfg.skipTree && e.closest(cfg.skipTree)));
  const blocks = new Set(all.filter(isBlock));
  const hasBlock = (e) => blocks.has(e) || [...blocks].some((b) => e.contains(b));
  const hasBlockK = (e) => !M(e, cfg.skip) && hasBlock(e);
  const top = [...blocks].filter((b) => { for (let p = b.parentElement; p && p !== root.parentElement; p = p.parentElement) if (blocks.has(p)) return false; return true; });
  const finds = [], add = (k, msg) => finds.push({ k, msg });
  const bar = (s) => { const e = s && document.querySelector(s); return e && vis(e) ? rect(e) : null; };
  const stat = { blocks: blocks.size, top: top.length, vgaps: {}, lefts: {} };
  const isHead = (e) => M(e, cfg.heads || 'h1,h2,h3,h4,.sec-h');
  // ── 1. 형제 사이 간격
  const conts = new Set([...blocks].map((b) => b.parentElement).filter(Boolean));
  for (const b of [...blocks]) for (let p = b.parentElement; p && root.contains(p); p = p.parentElement) conts.add(p);
  const pairs = [];
  for (const C of conts) {
    if (!vis(C) || M(C, cfg.contSkip)) continue; const cc = cs(C);
    const kids = [...C.children].filter((k) => vis(k) && inflow(k)); /* 건너뛰는 줄도 자리는 차지한다(사이에 낀 줄을 빼고 간격을 재지 않게) */
    const bk = kids; if (kids.filter((k) => hasBlockK(k)).length < 2) continue;
    const scrollX = /auto|scroll/.test(cc.overflowX) && C.scrollWidth > C.clientWidth + 1;
    // 줄로 묶기
    const rs = bk.map((k) => ({ e: k, r: rect(k) })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left), rows = [];
    for (const it of rs) { const row = rows.find((w) => Math.min(w.b, it.r.bottom) - Math.max(w.t, it.r.top) > Math.min(w.b - w.t, it.r.height) * 0.5); if (row) { row.items.push(it); row.t = Math.min(row.t, it.r.top); row.b = Math.max(row.b, it.r.bottom); } else rows.push({ t: it.r.top, b: it.r.bottom, items: [it] }); }
    rows.sort((a, b) => a.t - b.t);
    const vg = [], hg = [];
    for (let i = 1; i < rows.length; i++) { const A = rows[i - 1], B = rows[i], g = R(B.t - A.b); const a = A.items.reduce((x, y) => (y.r.bottom > x.r.bottom ? y : x)).e, b = B.items[0].e;
      const allB = (w) => w.items.every((it) => hasBlockK(it.e)); const kind = (allB(A) ? 'B' : 'H') + (allB(B) ? 'B' : 'H'); vg.push({ g, a, b, kind }); pairs.push({ C, a, b, g, kind, ax: 'v' }); }
    for (const row of rows) { row.items.sort((a, b) => a.r.left - b.r.left); for (let i = 1; i < row.items.length; i++) { const a = row.items[i - 1], b = row.items[i], g = R(b.r.left - a.r.right); if (!hasBlockK(a.e) || !hasBlockK(b.e)) continue; hg.push({ g, a: a.e, b: b.e }); pairs.push({ C, a: a.e, b: b.e, g, kind: 'BB', ax: 'h' }); }
      // 나란한 칸 밑이 비는지
      const bl = row.items.filter((it) => blocks.has(it.e) || hasBlock(it.e)); if (bl.length > 1 && !M(C, cfg.rowSkip) && !scrollX) { const hs = bl.map((it) => R(it.r.height)); if (Math.max(...hs) - Math.min(...hs) > 2 && !/center|end|baseline/.test(cc.alignItems)) add('HOLE', `${nm(C)}: 나란한 칸 높이 ${hs.join('/')}`); } }
    const flush = (a, b) => (cfg.flush || []).some(([x, y]) => M(a, x) && M(b, y));
    for (const { g, a, b, kind } of vg) if (kind === 'BB' && g <= 0.5 && !flush(a, b)) add('TOUCH', `${nm(a)} ↕ ${nm(b)} 간격 ${g}`);
    for (const { g, a, b } of hg) if (g <= 0.5 && (blocks.has(a) || hasBlock(a)) && (blocks.has(b) || hasBlock(b)) && !flush(a, b)) add('TOUCH', `${nm(a)} ↔ ${nm(b)} 간격 ${g}`);
    const bb = vg.filter((x) => x.kind === 'BB' && !flush(x.a, x.b)).map((x) => x.g); if (bb.length > 1 && Math.max(...bb) - Math.min(...bb) > 1) add('UNEVEN', `${nm(C)}: 세로 간격 ${bb.join('/')}`);
    const hh = hg.map((x) => x.g); if (hh.length > 1 && Math.max(...hh) - Math.min(...hh) > 1 && !M(C, cfg.hSkip)) add('UNEVEN', `${nm(C)}: 가로 간격 ${hh.join('/')}`);
    if (bb.length && hh.length && !M(C, cfg.hSkip) && cc.display.includes('grid') && Math.abs(bb[0] - hh[0]) > 1) add('UNEVEN', `${nm(C)}: 가로 ${hh[0]} · 세로 ${bb[0]}`);
    // 넓은 화면에서 마지막 줄에 혼자 남는 칸
    if (vw >= 700 && rows.length > 1 && !scrollX && !M(C, cfg.rowSkip)) { const first = rows[0].items.length, last = rows.at(-1), cr = rect(C); const used = last.items.at(-1).r.right - last.items[0].r.left;
      if (first > 1 && rows.some((w, i) => i && w.items.length < first && w.items.at(-1).r.right - w.items[0].r.left < cr.width * 0.7 && w.items.every((it) => blocks.has(it.e)))) add('ORPHAN-CARD', `${nm(C)}: 마지막 줄 ${last.items.length}/${first}칸, 폭 ${Math.round(used)}/${Math.round(cr.width)}`); }
  }
  // ── 2. 화면 한 장의 세로 박자: 맨 바깥 블록 사이 간격 모음
  const topSet = new Set(top), under = (e) => topSet.has(e) || top.some((t) => e.contains(t));
  const rhythm = {}; for (const p of pairs) if (p.kind === 'BB' && under(p.a) && under(p.b) && !(cfg.flush || []).some(([x, y]) => M(p.a, x) && M(p.b, y))) { const key = p.ax + Math.round(p.g); (rhythm[key] ||= []).push(nm(p.a) + '→' + nm(p.b)); }
  stat.rhythm = Object.fromEntries(Object.entries(rhythm).map(([k, v]) => [k, v.length]));
  const rv = Object.keys(rhythm).filter((k) => k[0] === 'v'), rh = Object.keys(rhythm).filter((k) => k[0] === 'h');
  const spread = (ks) => { const n = ks.map((k) => +k.slice(1)); return n.length ? Math.max(...n) - Math.min(...n) : 0; };
  if (spread(rv) > 1) add('RHYTHM', `세로 간격이 ${rv.map((k) => k.slice(1) + 'px×' + rhythm[k].length).join(', ')} — 예: ${rv.map((k) => rhythm[k][0]).join(' | ')}`);
  if (spread(rh) > 1) add('RHYTHM', `가로 간격이 ${rh.map((k) => k.slice(1) + 'px×' + rhythm[k].length).join(', ')} — 예: ${rh.map((k) => rhythm[k][0]).join(' | ')}`);
  if (rv.length && rh.length && spread([...rv, ...rh]) > 1 && spread(rv) <= 1 && spread(rh) <= 1) add('RHYTHM', `가로 ${rh[0].slice(1)}px 와 세로 ${rv[0].slice(1)}px 가 다름`);
  // 제목과 그 아래 내용 사이(바로 다음 형제까지)
  const hd = {}, ha = {}; const sib = (e, d) => { let k = e; while ((k = d > 0 ? k.nextElementSibling : k.previousElementSibling)) if (vis(k) && inflow(k)) return k; return null; };
  for (const h of all) { if (!isHead(h) || M(h, cfg.headSkip)) continue; const n = sib(h, 1), p = sib(h, -1), r = rect(h); const where = sig(h) + (h.closest(cfg.cardSel || '.card') ? ' (칸 안)' : ' (칸 밖)');
    if (n && rect(n).top >= r.bottom - 1) (hd[where] ||= []).push({ g: R(rect(n).top - r.bottom), a: h }); if (p && rect(p).bottom <= r.top + 1 && (blocks.has(p) || hasBlock(p))) (ha[where] ||= []).push({ g: R(r.top - rect(p).bottom), a: h }); }
  for (const k in hd) { const g = hd[k].map((x) => x.g); if (Math.max(...g) - Math.min(...g) > 1) add('HEAD', `${k}: 제목 아래 간격 ${[...new Set(g)].join('/')} (${nm(hd[k].find((x) => x.g === Math.max(...g)).a)} / ${nm(hd[k].find((x) => x.g === Math.min(...g)).a)})`); }
  for (const k in ha) { const g = ha[k].map((x) => x.g); if (Math.max(...g) - Math.min(...g) > 1) add('HEAD', `${k}: 제목 위 간격 ${[...new Set(g)].join('/')}`); }
  // 글줄 맞춤: 칸 밖에 놓인 제목·띠 안 글의 왼쪽 선이 한 줄인지
  for (const [name, selr] of Object.entries(cfg.lines || {})) { const by = {}; for (const e of root.querySelectorAll(selr)) { if (!vis(e)) continue; const pane = (cfg.panes && e.closest(cfg.panes)) || root; const pl = Math.max(rect(pane).left, pane === root ? 0 : -1e9); const base = pane === root ? (bar(cfg.bars?.left)?.right ?? 0) : pl; const x = Math.round(rect(e).left + parseFloat(cs(e).paddingLeft) - base); ((by[nm(pane).split(' ')[0]] ||= {})[x] ||= []).push(nm(e)); }
    if (by[nm(root).split(' ')[0]]) (stat.lineX ||= {})[name] = Object.keys(by[nm(root).split(' ')[0]]).map(Number);
    for (const pn in by) { const xs = Object.keys(by[pn]).map(Number); if (xs.length > 1 && Math.max(...xs) - Math.min(...xs) > 1) add('ALIGN', `${name} @${pn}: 왼쪽 선 ${xs.map((x) => x + 'px(' + by[pn][x][0] + ')').join(', ')}`); } }
  // ── 3. 가장자리: 왼쪽 막대, 아래 탭, 화면 끝
  const fixedBar = (q) => { const e = q && document.querySelector(q); return e && vis(e) && cs(e).position === 'fixed' ? rect(e) : null; };
  const L = bar(cfg.bars?.left), Bt = fixedBar(cfg.bars?.bottom), Tp = bar(cfg.bars?.top); const x0 = L ? L.right : 0, x1 = cfg.bars?.right ? (bar(cfg.bars.right)?.left ?? vw) : vw;
  const sc = cfg.scroller ? document.querySelector(cfg.scroller) : null, scR = sc ? rect(sc) : null;
  const ex0 = scR ? Math.max(x0, scR.left) : x0, ex1 = scR ? Math.min(x1, scR.right) : x1;
  const lefts = {}, rights = {};
  const inScroll = (e) => { for (let q = e.parentElement; q && q !== root; q = q.parentElement) { const c = cs(q); if (/auto|scroll/.test(c.overflowX) && q.scrollWidth > q.clientWidth + 1) return q; } return null; };
  for (const b of top) { const r = rect(b); if (r.width < 40) continue; const scq = inScroll(b); if (scq && b !== [...scq.querySelectorAll('*')].find((x) => blocks.has(x))) continue; const dl = R(r.left - ex0), dr = R(ex1 - r.right); const band = dl <= 0.5 && dr <= 0.5 || M(b, cfg.band);
    if (!band && !M(b, cfg.edgeSkip)) { if (dl < 4 && dl > -200) add('EDGE', `${nm(b)} 왼쪽 끝/막대와 ${dl}`); if (!scq && dr < 4 && dr > -200) add('EDGE', `${nm(b)} 오른쪽 끝과 ${dr}`); }
    if (!band && r.width > (ex1 - ex0) * 0.2 && !M(b, cfg.alignSkip)) { if (dl < (ex1 - ex0) * 0.12) (lefts[Math.round(dl)] ||= []).push(nm(b)); if (!scq && dr < (ex1 - ex0) * 0.12) (rights[Math.round(dr)] ||= []).push(nm(b)); } }
  for (const h of root.querySelectorAll(cfg.titles || 'h1')) if (vis(h) && !h.closest(cfg.titleSkip || '.rail,.sheet')) { const dl = R(rect(h).left - ex0); if (dl < (ex1 - ex0) * 0.12) (lefts['t' + Math.round(dl)] ||= []).push(nm(h)); }
  stat.lefts = Object.fromEntries(Object.entries(lefts).map(([k, v]) => [k, v.length])); stat.rights = Object.fromEntries(Object.entries(rights).map(([k, v]) => [k, v.length]));
  const ln = Object.keys(lefts).filter((k) => k[0] !== 't').map(Number); if (ln.length > 1 && Math.max(...ln) - Math.min(...ln) > 1) add('ALIGN', `블록 왼쪽 선이 ${Object.entries(lefts).filter(([k]) => k[0] !== 't').map(([k, v]) => k + 'px(' + v[0] + ')').join(', ')}`);
  const rn = Object.keys(rights).map(Number); if (rn.length > 1 && Math.max(...rn) - Math.min(...rn) > 1) add('ALIGN', `블록 오른쪽 선이 ${Object.entries(rights).map(([k, v]) => k + 'px(' + v[0] + ')').join(', ')}`);
  if (ln.length && rn.length && Math.abs(Math.min(...ln) - Math.min(...rn)) > 1) add('ALIGN', `왼쪽 여백 ${Math.min(...ln)} · 오른쪽 여백 ${Math.min(...rn)}`);
  // 아래 탭과 마지막 내용: 끝까지 내렸을 때 남는 틈
  if (Bt && !cfg.noBottom) { const docH = (sc || de).scrollHeight, sy = sc ? sc.scrollTop : scrollY, off = sc ? rect(sc).top : 0; let last = 0, le = null; for (const b of all) { if (b === root || b.contains(document.querySelector(cfg.bars.bottom)) || M(b, cfg.bars.bottom) || b.closest(cfg.bars.bottom) || !inflow(b) || b.childElementCount && !blocks.has(b)) continue; const bt = rect(b).bottom + sy - off; if (bt > last) { last = bt; le = b; } }
    const room = R(docH - Bt.height - last); if (room < 8) add('EDGE', `맨 아래 ${nm(le)} 와 아래 탭 사이 ${room}`); stat.bottomRoom = room; }
  // ── 4. 안쪽 여백
  const pads = {};
  for (const b of blocks) { if (M(b, cfg.padSkip)) continue; const c = cs(b), r = rect(b); const p = [c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft].map((x) => Math.round(parseFloat(x))).join(' '); (pads[sig(b)] ||= {})[p] = ((pads[sig(b)] || {})[p] || 0) + 1, (pads[sig(b)]._e ||= {})[p] ||= nm(b);
    // 글이 칸 가장자리에 붙는지
    if (r.width < 60 || /auto|scroll/.test(c.overflowX + c.overflowY)) continue; const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n, ml = 1e9, mr = 1e9, mt = 1e9, mb = 1e9, who = null;
    while ((n = w.nextNode())) { if (!n.nodeValue.trim()) continue; const pe = n.parentElement; if (!pe || !vis(pe) || pe.closest('svg,.sr,[data-gap-skip]') || M(pe, cfg.textSkip) || ((cfg.textSkipTree || cfg.skipTree) && pe.closest(cfg.textSkipTree || cfg.skipTree))) continue; let own = pe; let nested = false; for (let q = pe; q && q !== b; q = q.parentElement) { if (blocks.has(q)) { nested = true; break; } if (!inflow(q)) { nested = true; break; } } if (nested) continue;
      let clipped = false; for (let q = pe; q && q !== b; q = q.parentElement) if (/hidden|clip|auto|scroll/.test(cs(q).overflowX + cs(q).overflowY)) { clipped = true; break; } if (clipped) continue;
      const g = document.createRange(); g.selectNodeContents(n); for (const q of g.getClientRects()) { if (q.width < 1) continue; if (q.left - r.left < ml) { ml = q.left - r.left; who = pe; } mr = Math.min(mr, r.right - q.right); mt = Math.min(mt, q.top - r.top); mb = Math.min(mb, r.bottom - q.bottom); } }
    if (topSet.has(b) && !M(b, cfg.band) && ml < 1e8 && r.left - ex0 < (ex1 - ex0) * 0.12 && r.width > (ex1 - ex0) * 0.2) (stat.cardTextX ||= []).push(Math.round(r.left + ml - ex0));
    const lim = cfg.textMin ?? 6; if (ml < lim || mr < lim) add('TEXT-EDGE', `${nm(b)} 글이 옆 가장자리에서 ${R(ml)}/${R(mr)}`); else if ((mt < 2 || mb < 2) && r.height > 30) add('TEXT-EDGE', `${nm(b)} 글이 위아래 가장자리에서 ${R(mt)}/${R(mb)}`);
  }
  for (const b of blocks) { if (M(b, cfg.holeSkip) || M(b, cfg.band)) continue; const r = rect(b); if (r.height < 120) continue; if (cfg.emptySel && [...b.querySelectorAll(cfg.emptySel)].some((e) => vis(e) && e.closest(cfg.cardSel || '.card') === b)) continue; /* 빈 안내가 가운데 선 칸 */ let lb = r.top; const c = cs(b);
    for (const e of b.querySelectorAll('*')) { if (!vis(e) || !inflow(e)) continue; const q = rect(e); if (q.bottom > lb && (e.childElementCount === 0 || surface(e))) lb = q.bottom; }
    const hole = R(r.bottom - parseFloat(c.paddingBottom) - lb); const hd0 = [...b.children].find((k) => vis(k) && isHead(k)); let ft = 1e9; if (hd0) { const hb = rect(hd0).bottom; for (const e of b.querySelectorAll('*')) { if (hd0.contains(e) || !vis(e) || !inflow(e) || e.childElementCount) continue; const q = rect(e); if (q.top >= hb - 1 && q.top < ft) ft = q.top; } ft -= hb; }
    const centred = hd0 && ft < 1e8 && ft >= hole * 0.6; /* 제목 아래 내용이 남는 자리 가운데에 선 경우 */
    if (!centred && hole > Math.max(48, r.height * 0.18)) add('INNER-HOLE', `${nm(b)} 안 아래쪽이 ${hole}px 빔 (높이 ${Math.round(r.height)})`);
    // 칸 안에서 가운데가 크게 비는 경우: 이웃한 자식 사이 틈
    const ks = [...b.children].filter((k) => vis(k) && inflow(k)).map((k) => rect(k)).sort((x, y) => x.top - y.top); for (let i = 1; i < ks.length; i++) { const g = ks[i].top - ks[i - 1].bottom; if (g > Math.max(64, r.height * 0.25) && !M(b, cfg.midHoleSkip)) add('INNER-HOLE', `${nm(b)} 안 가운데가 ${R(g)}px 빔 (높이 ${Math.round(r.height)})`); } }
  if (vw >= 1100 && cfg.bandEqCard !== false && stat.cardTextX?.length && stat.lineX) { const cx = Math.min(...stat.cardTextX); for (const [name, xs] of Object.entries(stat.lineX)) for (const x of xs) if (Math.abs(x - cx) > 1.5) add('ALIGN', `${name} ${x}px 와 칸 안 글줄 ${cx}px 가 어긋남`); }
  for (const k in pads) { const e = pads[k]._e; delete pads[k]._e; const v = Object.keys(pads[k]); if (v.length > 1) add('PAD', `${k}: 안쪽 여백이 ${v.map((x) => '[' + x + ']×' + pads[k][x] + ' ' + e[x]).join(' vs ')}`); }
  // ── 5. 한 줄에 놓인 버튼
  for (const C of root.querySelectorAll(cfg.btnRows || '*')) { if (!vis(C)) continue; const bs = [...C.children].filter((k) => vis(k) && inflow(k) && M(k, cfg.btn || 'button,a.btn,.btn,.pill')); if (bs.length < 2) continue; const rs2 = bs.map((k) => rect(k)); const t0 = rs2[0].top, same = rs2.filter((r) => Math.abs(r.top - t0) < r.height * 0.6 || Math.abs((r.top + r.bottom) / 2 - (rs2[0].top + rs2[0].bottom) / 2) < 6);
    if (same.length < 2 || M(C, cfg.btnSkip)) continue; const hs = [...new Set(same.map((r) => Math.round(r.height)))]; if (Math.max(...hs) - Math.min(...hs) > 1) add('BTN', `${nm(C)}: 버튼 높이 ${hs.join('/')}`);
    const xs = same.slice().sort((a, b) => a.left - b.left), gs = []; for (let i = 1; i < xs.length; i++) gs.push(R(xs[i].left - xs[i - 1].right)); if (gs.length > 1 && Math.max(...gs) - Math.min(...gs) > 1 && !/space-between|space-around|space-evenly/.test(cs(C).justifyContent) && !M(C, cfg.btnGapSkip)) add('BTN', `${nm(C)}: 버튼 사이 ${gs.join('/')}`); }
  // ── 6. 글 넘침, 잘림, 끝에 한두 마디
  if (de.scrollWidth - vw > 0) add('OVER', `가로 넘침 ${de.scrollWidth - vw}`);
  const clip = (e) => { for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) if (/auto|scroll|hidden|clip/.test(cs(q).overflowX)) return q; return null; };
  for (const e of all) { const q = rect(e), c = cs(e); const cl = clip(e);
    if ((q.right > vw + 1 || q.left < -1) && !cl && inflow(e)) add('OVER', `${nm(e)} 화면 밖 ${R(q.left)}~${R(q.right)}`);
    if (cl && !M(cl, cfg.scrollOk) && !e.closest(cfg.scrollOk || '_x') && !/auto|scroll/.test(cs(cl).overflowX)) { const k = rect(cl); if ((q.right > k.right + 1.5 || q.left < k.left - 1.5) && q.width > 2 && !M(e, cfg.clipOk)) add('CUT', `${nm(e)} 가 ${nm(cl)} 밖으로 ${R(Math.max(q.right - k.right, k.left - q.left))}`); }
    if (e.childElementCount === 0 && /hidden|clip/.test(c.overflowX) && (e.scrollWidth > e.clientWidth + 1) && !M(e, cfg.ellOk)) add('ELLIPSIS', `${nm(e)} 글 잘림 ${e.scrollWidth}/${e.clientWidth}`); }
  const tq = cfg.text || 'h1,h2,h3,h4,p,small,li,dd,label,button,a,b,em,span,summary,td,th';
  for (const e of root.querySelectorAll(tq)) { if (!vis(e) || e.closest('svg') || M(e, cfg.orphanSkip) || [...e.children].some((k) => /block|grid|flex/.test(cs(k).display) && !/inline/.test(cs(k).display))) continue; if (!e.textContent.trim()) continue; const g = document.createRange(); g.selectNodeContents(e); const rs3 = [...g.getClientRects()].filter((q) => q.width > 1); const Ls = [];
    rs3.forEach((q) => { const l = Ls.find((l) => q.top < l.b - 2 && q.bottom > l.t + 2); if (l) { l.l = Math.min(l.l, q.left); l.r = Math.max(l.r, q.right); l.t = Math.min(l.t, q.top); l.b = Math.max(l.b, q.bottom); } else Ls.push({ l: q.left, r: q.right, t: q.top, b: q.bottom }); });
    if (Ls.length < 2) continue; Ls.sort((a, b) => a.t - b.t); const W = Ls.map((l) => l.r - l.l), x = W.at(-1), mx = Math.max(...W), fs = parseFloat(cs(e).fontSize); if (x < fs * 3 && x < mx * 0.3) add('ORPHAN', `${nm(e)} 끝줄 ${Math.round(x)}/${Math.round(mx)}`);
    if (M(e, cfg.oneLine || 'button,.btn,.pill,th') && Ls.length > 1 && !M(e, cfg.wrapOk)) add('WRAP', `${nm(e)} 버튼 글이 ${Ls.length}줄`); }
  // 같은 것 묶기
  const seen = new Map(); for (const f of finds) { const key = f.k + '|' + f.msg; seen.set(key, (seen.get(key) || 0) + 1); }
  return { finds: [...seen].map(([key, n]) => { const [k, ...m] = key.split('|'); return { k, msg: m.join('|') + (n > 1 ? ` ×${n}` : '') }; }), stat };
};
