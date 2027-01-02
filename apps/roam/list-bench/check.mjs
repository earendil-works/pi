// The checks without fingers, for every list, in WebKit 27.2 and Chromium on this machine: how far the reader's row moves that
// the wheel doesn't explain, whether the list follows its end and lets go of it, rows, elements, writes. Behaviour only: nothing here says how
// fast or how black a list is. `node check.mjs [--lists a,b] [--engines webkit,chromium] [--query "chat=1000&…"] [--only opens,rest,up,idle,edge,back,code,down450,down2500] [--phone] [--jobs 4]`

import { parseArgs } from "node:util";
import { rest, watched, watchRow, wheel } from "./accept/watch.mjs";
import { browser } from "./browsers.mjs";

const { values } = parseArgs({
	options: {
		lists: { type: "string", default: "" },
		engines: { type: "string", default: "webkit,chromium" },
		query: { type: "string", default: "" },
		only: { type: "string", default: "" },
		port: { type: "string", default: process.env.PORT ?? "4950" },
		jobs: { type: "string", default: "4" },
		phone: { type: "boolean", default: false },
	},
});
const base = `http://127.0.0.1:${values.port}`;
const known = [...(await (await fetch(`${base}/`)).text()).matchAll(/"name":"([^"]+)"/g)].map(([, name]) => name);
const lists = values.lists === "" ? known.filter((name) => name !== "bare") : values.lists.split(",");

/** Cases by name; `onto` is declared below. */
const CASES = {
	/** Hard down onto an answer growing three times, then seventeen times as fast as most do. */
	down450: onto(450),
	down2500: onto(2500),
	/** Opened in mid-answer: still at the end after 8 s, its chips late. */
	opens: {
		query: "chat=600&delay=100",
		run: async (page) => {
			const off = [];
			for (const wait of [1000, 2000, 5000]) {
				await page.waitForTimeout(wait);
				off.push(await page.evaluate(() => Math.round(window.bench.atEnd())));
			}
			return { ok: off.every((each) => Math.abs(each) <= 30), says: `px from the end after 1, 3, 8 s: ${off.join(", ")}` };
		},
	},
	/** Scrolled up, no hand on it, the answer growing, runs ending and starting: nothing may move. */
	rest: {
		query: "chat=600&answer=1500&mid=0.1",
		run: async (page) => {
			await wheel(page, -400, 6, 60);
			await page.waitForTimeout(800);
			await page.evaluate(watchRow);
			await page.waitForTimeout(22_000);
			return still(page, 2);
		},
	},
	/** Up through several older pages by the wheel with pauses, an answer growing all the time. */
	up: {
		query: "chat=1000",
		run: async (page) => {
			await wheel(page, -300, 2, 60);
			await page.waitForTimeout(500);
			await page.evaluate(watchRow);
			for (let n = 0; n < 14; n++) {
				await wheel(page, -400, 12, 16);
				await page.waitForTimeout(350);
			}
			await page.waitForTimeout(600);
			return still(page, 20);
		},
	},
	/**
	 * The same with no run going on. A list that stands on its end then is carried on by this WebKit, which glides after a wheel step by an
	 * animation of its own. Real Safari on a Mac (trackpad, notched wheel) and the iPhone simulator 26.5 don't do it (the judge, 2
	 * January; Page Up not tried): a jump here says nothing against a list.
	 */
	idle: {
		onlyHere: "webkit",
		query: "chat=1000&stream=off&mid=off",
		run: async (page) => {
			await page.evaluate(watchRow);
			for (let n = 0; n < 14; n++) {
				await wheel(page, -400, 12, 16);
				await page.waitForTimeout(700);
			}
			return still(page, 20);
		},
	},
	/** The same without a pause: into the upper edge again and again while the wheel goes on. */
	edge: {
		query: "chat=1000&older=300",
		run: async (page) => {
			await wheel(page, -300, 2, 60);
			await page.waitForTimeout(300);
			await page.evaluate(watchRow);
			await wheel(page, -900, 300, 16);
			await page.waitForTimeout(1500);
			return still(page, 20);
		},
	},
	/** Up and down through a chat full of code: none of it may show without its colours. */
	code: {
		query: "chat=600&mix=code&answer=64000&mid=0.02",
		run: async (page) => {
			await wheel(page, -900, 4, 30);
			await page.waitForTimeout(500);
			await page.evaluate(watchRow);
			for (const [by, times] of [[-900, 40], [-900, 40], [900, 30], [900, 20], [-900, 20], [900, 20]]) {
				await wheel(page, by, times, 16);
				await rest(page);
			}
			const { ok, says } = await still(page, 20);
			return { ok: ok && !/ [1-9]\d* px at most; no or/.test(says), says };
		},
	},
	/** From far up back to the end: it reaches the last line and follows again; a small step up lets go. */
	back: {
		query: "chat=600",
		run: async (page) => {
			await wheel(page, -700, 30, 16);
			await page.waitForTimeout(600);
			for (let n = 0; n < 60 && !(await page.evaluate(() => window.bench.following)); n++) await wheel(page, 900, 8, 16);
			await page.waitForTimeout(3000);
			const end = await page.evaluate(() => Math.round(window.bench.atEnd()));
			await wheel(page, -40, 2, 30);
			await page.waitForTimeout(2500);
			const away = await page.evaluate(() => [Math.round(window.bench.atEnd()), window.bench.following]);
			return {
				ok: Math.abs(end) <= 30 && away[0] > 30 && !away[1],
				says: `3 s after coming back ${end} px from the end; 2.5 s after a small step up ${away[0]} px, following ${away[1]}`,
			};
		},
	},
};

/**
 * Up a little and hard down again onto an answer that grows at `rate` characters a second, fourteen times (Scroll jumps' script): the end runs
 * away under the hand, and the list has to take the landing for one on its end and follow on.
 */
function onto(rate) {
	return {
		query: `chat=1000&answer=endless&mid=0.1&mix=ordinary&rate=${rate}`,
		run: async (page) => {
			await page.waitForTimeout(800);
			await page.mouse.move(20, 400);
			const off = [];
			for (let round = 0; round < 14; round++) {
				await wheel(page, -500, 8, 16);
				await page.waitForTimeout(300);
				await wheel(page, 600, 14, 16);
				await page.waitForTimeout(1200);
				const [end, following] = await page.evaluate(() => [Math.round(window.bench.atEnd()), window.bench.following]);
				if (!following || Math.abs(end) >= 40) off.push(end);
			}
			return { ok: off.length === 0, says: `follows after ${14 - off.length} of 14 flicks down${off.length > 0 ? `; px short of the end: ${off.join(", ")}` : ""}` };
		},
	};
}

async function still(page, allowed) {
	const { jumps, back, lost, gone, asked, bare, most, empty, emptiest, frames, now, elements } = await watched(page);
	const worst = jumps.reduce((most, { by }) => (Math.abs(by) > Math.abs(most) ? by : most), 0);
	const over = jumps.filter(({ by }) => Math.abs(by) > 20).length;
	return {
		ok: Math.abs(worst) <= allowed && back <= Math.max(20, allowed),
		says: `moved by itself: ${worst} px at most, ${over} times over 20; against the wheel ${back} px${gone > 0 ? `, ${gone} times gone` : ""}; wheel without effect ${Math.round(lost)} of ${Math.round(asked)} px; code without colour in ${bare} of ${frames} frames, ${most} px at most; no or sleeping rows in view in ${empty}, ${emptiest} px at most; ${now.rows} rows, ${elements} elements`,
	};
}

const only = values.only === "" ? Object.keys(CASES) : values.only.split(",");
const jobs = values.engines.split(",").flatMap((engine) => lists.map((list) => ({ engine, list })));
await Promise.all(Array.from({ length: Number(values.jobs) }, work));

/** One list after another, each in a browser of its own: one that crashes takes no other along. */
async function work() {
	for (let job = jobs.shift(); job !== undefined; job = jobs.shift()) {
		const { engine, list } = job;
		const lines = [];
		for (const name of only) {
			const { query, run, onlyHere } = CASES[name];
			const faults = [];
			let said;
			const b = await browser(engine);
			try {
				const page = await b.newPage({ viewport: values.phone ? { width: 390, height: 760 } : { width: 1200, height: 860 } });
				page.on("pageerror", (error) => {
					if (!String(error).includes("interactive-widget")) faults.push(String(error).slice(0, 200));
				});
				await page.goto(`${base}/bench.html?list=${list}&${query}${values.query === "" ? "" : `&${values.query}`}&run=check`);
				await page.waitForFunction(() => window.bench?.ready, null, { timeout: 60_000 });
				await page.waitForTimeout(700);
				await page.mouse.move(300, 400);
				said = await run(page);
			} catch (error) {
				said = { ok: false, says: `broke: ${String(error).slice(0, 160)}` };
			}
			await b.close().catch(() => {});
			const passed = said.ok && faults.length === 0;
			const only = !passed && faults.length === 0 && onlyHere === engine && !said.says.startsWith("broke");
			if (only) said.says += "; THIS WEBKIT ONLY, not so in real Safari";
			lines.push(`${passed ? "ok  " : only ? "note" : "FAIL"} ${engine.padEnd(8)} ${list.padEnd(7)} ${name.padEnd(8)} ${said.says}${faults.length > 0 ? ` ERRORS ${faults.join(" | ")}` : ""}`);
		}
		console.log(lines.join("\n"));
	}
}
