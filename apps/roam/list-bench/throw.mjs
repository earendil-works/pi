// What a list does under hard wheels here: rows missing in the view, moves that weren't the reader's, elements. For trying.
// `node throw.mjs <webkit|chromium> <query> [speed px/frame]`
import { browser } from "./browsers.mjs";
const [which, query, pace = 480] = process.argv.slice(2);
const b = await browser(which);
const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
page.on("pageerror", (e) => console.log("[error]", String(e.stack ?? e).slice(0, 700)));
page.on("crash", () => console.log("CRASH"));
await page.goto(`http://127.0.0.1:${process.env.PORT ?? 4960}/bench.html?${query}`);
await page.waitForFunction(() => window.bench?.ready, null, { timeout: 60_000 }).catch(() => console.log("never ready"));
await page.waitForTimeout(1500);
await page.mouse.move(640, 400);
await page.evaluate(() => {
	const s = document.querySelector("[data-transcript-scroller]");
	const out = (window.__o = { frames: [], jumps: [], empty: 0, seen: 0, most: 0, elements: 0, rows: 0, lost: 0 });
	const track = window.bench.track(); let before = s.scrollTop, last = performance.now();
	// After the frame is painted: what a list puts right before that, nobody sees.
	const step = () => {
		const view = s.getBoundingClientRect();
		const top = s.scrollTop;
		const went = track();
		let covered = 0;
		let count = 0;
		for (const row of s.querySelectorAll("[data-row-key]")) {
			const r = row.getBoundingClientRect();
			count++;
			covered += Math.max(0, Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top));
		}
		const bare = view.height - covered;
		// A move that is neither the scroll's nor none (a write at rest that shows nothing).
		const off = went === undefined ? 0 : Math.abs(went) < 2 ? 0 : went + (top - before);
		const grows = window.bench.following && went <= 0 && went > -300;
		if (went === undefined) out.lost++;
		if (Math.abs(off) > 2 && !grows) out.jumps.push(`${Math.round(off)}@${Math.round(top)}`);
		out.seen++;
		if (bare > 40) out.empty++, (out.most = Math.max(out.most, Math.round(bare)));
		out.frames.push(Math.round(performance.now() - last));
		last = performance.now();
		if (out.seen % 10 === 0) { out.elements = Math.max(out.elements, document.querySelectorAll("#root *").length); out.rows = Math.max(out.rows, count); }
		before = top;
		requestAnimationFrame(() => after.port1.postMessage(0));
	};
	const after = new MessageChannel();
	after.port2.onmessage = step;
	step();
});
const say = async (what) => {
	const r = await page.evaluate(() => { const o = window.__o; const f = o.frames.sort((a, b) => a - b); const r = { jumps: o.jumps.length, which: o.jumps.slice(0, 8).join(" "), bare: `${o.empty}/${o.seen}`, most: o.most, lost: o.lost, p50: f[f.length >> 1], p95: f[Math.floor(f.length * 0.95)], max: f.at(-1), elements: o.elements, now: document.querySelectorAll("#root *").length, rows: window.bench.rows, end: Math.round(window.bench.atEnd()), follows: window.bench.following }; Object.assign(o, { frames: [], jumps: [], empty: 0, seen: 0, most: 0, elements: 0, lost: 0 }); return r; });
	console.log(what.padEnd(8), JSON.stringify(r));
};
await page.waitForTimeout(500); await say("rest");
const wheel = async (by, times, wait = 16) => { for (let i = 0; i < times; i++) { await page.mouse.wheel(0, by); await page.waitForTimeout(wait); } };
for (let n = 0; n < 3; n++) { await wheel(-pace, 50); await page.waitForTimeout(600); await say(`up ${n}`); await wheel(pace, 70); await page.waitForTimeout(900); await say(`down ${n}`); }
await wheel(-30, 80); await page.waitForTimeout(400); await say("slow up"); await wheel(30, 110); await page.waitForTimeout(600); await say("slow dn");
await wheel(-pace, 160); await page.waitForTimeout(800); await say("far up"); await page.waitForTimeout(1500); await say("rest");
await wheel(pace, 200); await page.waitForTimeout(1200); await say("far dn"); if (process.env.H) console.log((await page.evaluate(() => window.__h ?? [])).filter((x) => !x.includes("a:") || x.includes("IN")).slice(-40).join("\n"));
if (process.env.PICTURE) await page.screenshot({ path: process.env.PICTURE });
await b.close();
