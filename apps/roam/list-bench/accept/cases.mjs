// What an acceptance run does, row by row of `/home/badlogic/scratch/scroll-climb/acceptance.md`. A case opens a page, moves as a reader would and answers one
// `{ ok, px?, note? }` per try; what the page wrote down meanwhile (`watch.mjs`) goes along for the rows that hold for every run.

import { rest, watched, watchRow, wheel } from "./watch.mjs";

/** The acceptance list's chats: rows as it counts them. */
const SHORT = { chat: 45, mix: "ordinary" };
const MIDDLE = { chat: 450, mix: "mixed" };
const LONG = { chat: 2250, mix: "mixed" };
const CODE = { chat: 2250, mix: "code" };

/** An agent's line of several steps, which turns with the wheel. */
const STEPS = "[data-transcript-activity][data-turnable]";

/** Numbers that are the same in every run. */
function numbers(seed) {
	let a = seed;
	return (from, to) => {
		a = (a * 1103515245 + 12345) % 2147483648;
		return Math.round(from + ((to - from) * a) / 2147483648);
	};
}

const at = (page) => page.evaluate(() => ({ end: Math.round(window.bench.atEnd()), following: window.bench.following }));
const follows = ({ end, following }) => following && Math.abs(end) < 40;

/**
 * The pointer over the list but beside its column: on an activity line it would stop the wheel (row 6.1 tries that, and no other row may hang
 * on it).
 */
async function aside(page) {
	const { left, top, bottom } = await page.evaluate(() => {
		const { left, top, bottom } = window.bench.area;
		return { left, top, bottom };
	});
	await page.mouse.move(left + 14, (top + bottom) / 2);
}

/** Leaves the end and comes to rest above it, the page's watch on. */
async function away(page, px = 900) {
	await aside(page);
	await wheel(page, -px / 3, 3, 40);
	await page.waitForTimeout(500);
	await page.evaluate(watchRow);
}

/** Up until older rows came in `batches` times above, or the chat's start; in bursts with a rest, or without one. */
async function upTo(page, batches, step, pause) {
	for (let n = 0; n < 90; n++) {
		await wheel(page, step, 12);
		if (pause) await rest(page);
		const done = await page.evaluate(
			(batches) => window.watch.batches >= batches || document.querySelector('[data-transcript-edge="start"]') !== null,
			batches,
		);
		if (done) break;
	}
	await rest(page);
}

/** A watch's jumps of more than 2 px, and those that are this WebKit's own (`watch.mjs`, `runaway`). */
const jumpsOf = (seen) => seen.jumps.filter(({ by, runaway }) => Math.abs(by) > 2 && !(seen.webkit && runaway));
const runaways = (seen) => seen.jumps.filter(({ by, runaway }) => Math.abs(by) > 2 && seen.webkit && runaway).length;

/** Older rows coming in: each batch is a try, each jump a try that failed. */
function batchTries(seen) {
	const failed = jumpsOf(seen);
	const tries = Math.max(seen.batches, failed.length);
	return Array.from({ length: tries }, (_, n) => (n < failed.length ? { ok: false, px: failed[n].by } : { ok: true }));
}

/** One run through a chat: no jump in it, or each of them. */
const wholeTry = (seen) => {
	const failed = jumpsOf(seen);
	return failed.length === 0 ? [{ ok: true }] : failed.map(({ by }) => ({ ok: false, px: by }));
};

/** Hard down onto an answer growing at `rate`, `times` times: it follows after each. */
function onto(rate, times) {
	return {
		chat: { ...LONG, mix: "ordinary", answer: 1_000_000, mid: 0.002, rate },
		run: async ({ page }) => {
			await page.waitForTimeout(800);
			await aside(page);
			const tries = [];
			let short = 0;
			while (tries.length < times && short < times) {
				await wheel(page, -500, 8);
				await page.waitForTimeout(300);
				await landings(page);
				await wheel(page, 600, 14);
				await page.waitForTimeout(1500);
				const now = await at(page);
				// A wheel that never got near the end is no landing: told, not counted.
				if (!(await landed(page))) short += 1;
				else tries.push({ ok: follows(now), px: now.end });
				// A try that failed is no start for the next one.
				if (!follows(now)) await backToEnd(page);
			}
			return { tries, short };
		},
	};
}

/** Has the page keep how near the end came from now on. */
const landings = (page) =>
	page.evaluate(() => {
		window.endNear?.();
		window.nearest = Number.POSITIVE_INFINITY;
		window.endNear = window.bench.eachFrame(() => {
			window.nearest = Math.min(window.nearest, window.bench.atEnd());
		});
	});
/** Whether the end, or the end as it was up to a third of a second before, was reached since `landings`. */
const landed = (page) => page.evaluate(() => window.nearest < 350);

/** To the end by the list's own button, or by the wheel where it has none. */
async function backToEnd(page) {
	await page.evaluate(() => document.querySelector("[data-transcript-to-end][data-shown] button, button[data-transcript-to-end][data-shown]")?.click());
	await page.waitForFunction(() => Math.abs(window.bench.atEnd()) < 40, null, { timeout: 4000 }).catch(() => {});
	for (let n = 0; n < 40 && !follows(await at(page)); n++) await wheel(page, 900, 6);
	await page.waitForTimeout(400);
}

/** A turn upward of each of `turns` px right after a landing on a growing end: it stays where the hand brought it. */
function turns(px, steps) {
	return {
		chat: { ...LONG, mix: "ordinary", answer: 1_000_000, mid: 0.002, rate: 150 },
		run: async ({ page }) => {
			await page.waitForTimeout(800);
			await aside(page);
			const tries = [];
			for (const [n, by] of px.entries()) {
				await wheel(page, -700, 4);
				await page.waitForTimeout(250);
				await wheel(page, 700, 8);
				// From right after the landing to well after it.
				await page.waitForTimeout([60, 150, 400, 900][n % 4]);
				const before = await at(page);
				const each = steps[n % steps.length];
				await wheel(page, -by / each, each, 24);
				await page.waitForTimeout(1800);
				const now = await at(page);
				tries.push({ ok: !now.following && now.end >= by * 0.8, px: now.end, note: `${by} px up, before it ${before.end} px from the end` });
				await backToEnd(page);
			}
			return { tries };
		},
	};
}

/**
 * The reader rests in the middle of an answer being written (`above` 0) or above it (1), and it ends: what he reads stays to the pixel until 5 s after. In turns
 * the next one starts 3 s later, none does, or one does at once.
 */
function ends(above) {
	return {
		row: "2.9",
		chat: { ...MIDDLE, answer: 6000, rate: 450, mid: 0.1 },
		run: async ({ page, act }) => {
			const tries = [];
			for (let n = 0; n < 9; n++) {
				await backToEnd(page);
				await act("start");
				await act("speed", 3);
				await until(act, ({ written }) => written > 3200 && written < 4200);
				await act("speed", 1);
				await aside(page);
				const tall = await page.evaluate(() => [...window.bench.units()].at(-1).closest("[data-row-key]").getBoundingClientRect().height);
				await wheel(page, above === 0 ? -130 : -(tall + 500) / 7, 7);
				await page.waitForTimeout(1200);
				const words = await page.evaluate(watchWords);
				const { turns } = await act("state");
				const how = ["the next starts 3 s later", "none starts", "the next starts at once"][n % 3];
				if (n % 3 === 0) {
					await until(act, ({ written }) => written === 0);
					await until(act, (now) => now.turns > turns);
				} else {
					await act("stop");
					if (n % 3 === 2) await act("start");
				}
				await page.waitForTimeout(5000);
				const seen = await page.evaluate(() => window.words.end());
				tries.push({ ok: words !== undefined && seen.frames > 100 && seen.gone === 0 && Math.abs(seen.by) <= 1, px: seen.by, note: `${how}${words === undefined ? "; no words to watch" : seen.frames <= 100 ? `; ${seen.frames} frames` : ""}${seen.gone > 0 ? `; not there in ${seen.gone} of ${seen.frames} frames` : ""}${seen.by === 0 ? "" : `; off in ${seen.off} of ${seen.frames} frames, then ${seen.last}`}` });
			}
			return { tries };
		},
	};
}

/** Asks what the chat is at until `done` holds for it. */
async function until(act, done) {
	for (let n = 0; n < 900; n++) {
		if (done(await act("state"))) return;
		await new Promise((next) => setTimeout(next, 50));
	}
	throw new Error("the chat never came to where the try begins");
}

/**
 * In the page: follows words in view wherever an element with them stands (an answer's row is another element once it has ended) and keeps the
 * most they moved. Answers the words.
 */
function watchWords() {
	const { bench } = window;
	const { top, bottom } = bench.area;
	const list = [...document.querySelectorAll("[data-transcript-scroller]")].find((each) => each.clientHeight > 0) ?? document;
	const said = (element) => element.textContent.trim().slice(0, 60);
	const places = (words, tag) => [...list.querySelectorAll(tag)].filter((each) => said(each) === words);
	const all = [...list.querySelectorAll("p, li, pre, h2, h3, h4, td")].filter((each) => said(each).length > 12);
	const own = (each) => places(said(each), each.localName).length === 1;
	const at = (each) => each.getBoundingClientRect();
	// What begins in view, or what fills it.
	let it =
		all.find((each) => at(each).top > top + 60 && at(each).top < bottom - 60 && own(each)) ??
		all.find((each) => at(each).top <= top + 60 && at(each).bottom > top + 60 && own(each));
	window.words = { end: () => ({ by: 0, last: 0, gone: 0, frames: 0, there: false }) };
	if (it === undefined) return undefined;
	const words = said(it);
	const tag = it.localName;
	const from = it.getBoundingClientRect().top;
	const seen = { by: 0, last: 0, gone: 0, frames: 0, off: 0, there: true };
	const read = () => {
		if (!it?.isConnected) it = places(words, tag)[0];
		return it === undefined ? undefined : Math.round((at(it).top - from) * 10) / 10;
	};
	// Each frame is read twice, as its own resize observers are through and right behind it: a change that came in between frames, which the list
	// puts right in its resize observer before anything is painted, shows in one of the two only and was never seen.
	const beat = document.body.appendChild(document.createElement("div"));
	beat.style.cssText = "position:fixed;visibility:hidden;height:1px;width:1px";
	let painted;
	const sizes = new ResizeObserver(() => {
		painted = read();
	});
	sizes.observe(beat);
	const stop = bench.eachFrame(() => {
		const then = read();
		beat.style.width = beat.style.width === "1px" ? "2px" : "1px";
		seen.frames += 1;
		seen.there = then !== undefined;
		if (then === undefined || painted === undefined) {
			if (then === painted) seen.gone += 1;
			return;
		}
		seen.last = then;
		const by = Math.abs(then) < Math.abs(painted) ? then : painted;
		if (Math.abs(by) >= 1) seen.off += 1;
		if (Math.abs(by) > Math.abs(seen.by)) seen.by = by;
	});
	window.words.end = () => {
		stop();
		sizes.disconnect();
		beat.remove();
		return seen;
	};
	return words;
}

/** Has the page take `widths` in turn, and answers how far the words he read moved each time. */
async function widths(page, each) {
	await away(page, 2400);
	const tries = [];
	for (const width of each) {
		const words = await page.evaluate(watchWords);
		await page.setViewportSize({ width, height: 900 });
		await page.waitForTimeout(900);
		const { last, there } = await page.evaluate(() => window.words.end());
		tries.push({ ...stays(there ? last : undefined), note: `to ${width} px${words === undefined ? ", no words to watch" : there ? "" : ", the words aren't there any more"}` });
	}
	return { tries };
}

/** In the page: the element under the reader's eye, the first row that begins in view or the one that fills it, kept as `window.eye`, and where it is. */
const mark = (page, wholeRow = false) =>
	page.evaluate((wholeRow) => {
		const { top, bottom } = window.bench.area;
		const rows = [...document.querySelectorAll("[data-row-key]")].filter((each) => each.dataset.rowKey !== "edge");
		const begins = rows.find((each) => {
			const at = each.getBoundingClientRect().top;
			return at > top + 40 && at < bottom - 40;
		});
		// A long answer may fill the view, and no row begins in it: a paragraph of it then, as its own top moves with the width of what is above.
		const inIt = [...document.querySelectorAll("[data-row-key] :is(p, li, pre, h2, h3, h4)")].find((each) => {
			const at = each.getBoundingClientRect().top;
			return at > top + 40 && at < bottom - 40;
		});
		const row = begins ?? (wholeRow ? undefined : inIt) ?? rows.find((each) => each.getBoundingClientRect().top <= top + 40 && each.getBoundingClientRect().bottom > top + 40);
		window.eye = row;
		return row === undefined ? undefined : row.getBoundingClientRect().top - top;
	}, wholeRow);
const moved = (page, before) =>
	page.evaluate((before) => (window.eye?.isConnected ? Math.round((window.eye.getBoundingClientRect().top - window.bench.area.top - before) * 10) / 10 : undefined), before);

/** A try that holds while the row under the eye stays within 2 px. */
const stays = (by) => ({ ok: by !== undefined && Math.abs(by) <= 2, px: by });

/** Writes `text` into the page's message field, sends it and gives the page time; whether it is in the chat then. */
async function send(page, text) {
	await page.locator('[role="textbox"][contenteditable="true"]').last().click();
	await page.keyboard.type(text);
	await page.keyboard.press("Enter");
	await page.waitForTimeout(2500);
	return page.evaluate((text) => [...document.querySelectorAll("[data-row-key]")].some((row) => row.textContent.includes(text)), text);
}

const WIDE = { width: 1280, height: 900 };

export const CASES = {
	"older, with rests": {
		row: "1.1",
		chat: LONG,
		run: async ({ page }) => {
			await away(page);
			await upTo(page, 20, -700, true);
			const seen = await watched(page);
			return { tries: batchTries(seen), seen };
		},
	},
	"older, without a rest": {
		row: "1.1",
		chat: LONG,
		run: async ({ page }) => {
			await away(page);
			await upTo(page, 20, -900, false);
			const seen = await watched(page);
			return { tries: batchTries(seen), seen, waits: seen.waits };
		},
	},
	"older, no answer running": {
		row: "1.1",
		onlyHere: "webkit",
		chat: { ...LONG, stream: false, mid: undefined },
		run: async ({ page }) => {
			await away(page);
			await upTo(page, 20, -700, true);
			const seen = await watched(page);
			return { tries: batchTries(seen), seen };
		},
	},
	"older, the server slow (300 ms)": {
		row: "1.1",
		only: "bench",
		chat: { ...LONG, older: 300 },
		run: async ({ page }) => {
			await away(page);
			await upTo(page, 20, -900, false);
			const seen = await watched(page);
			return { tries: batchTries(seen), seen, slowWaits: seen.waits };
		},
	},
	"older, the server slow (1,000 ms)": {
		row: "1.1",
		only: "bench",
		chat: { ...LONG, older: 1000 },
		run: async ({ page }) => {
			await away(page);
			await upTo(page, 15, -900, false);
			const seen = await watched(page);
			return { tries: batchTries(seen), seen, slowWaits: seen.waits };
		},
	},
	...Object.fromEntries(
		Object.entries({ middle: MIDDLE, long: LONG, code: CODE }).map(([name, chat]) => [
			`hard up and down, ${name}`,
			{
				row: "1.2",
				times: 3,
				chat: { ...chat, answer: 64_000, mid: 0.5 },
				run: async ({ page }) => {
					await away(page);
					for (const [by, times] of [[-900, 50], [900, 30], [-900, 50], [900, 60], [-900, 20], [900, 40]]) {
						await wheel(page, by, times);
						await rest(page);
					}
					const seen = await watched(page);
					return { tries: wholeTry(seen), seen };
				},
			},
		]),
	),
	"answers end and blocks close below": {
		row: "1.3",
		chat: { ...MIDDLE, answer: 1500, rate: 600, speed: 3 },
		run: async ({ page, act }) => {
			await away(page);
			const from = (await act("state")).turns;
			for (let n = 0; n < 70 && (await act("state")).turns < from + 21; n++) await page.waitForTimeout(2000);
			const ended = (await act("state")).turns - from;
			const seen = await watched(page);
			const failed = jumpsOf(seen);
			return { tries: Array.from({ length: Math.max(ended, failed.length) }, (_, n) => (n < failed.length ? { ok: false, px: failed[n].by } : { ok: true })), seen };
		},
	},
	"the height changes": {
		row: "1.4",
		chat: MIDDLE,
		run: async ({ page }) => {
			await away(page, 2400);
			const tries = [];
			for (let n = 0; n < 5; n++) {
				const before = await mark(page);
				await page.setViewportSize({ width: 1280, height: n % 2 === 0 ? 620 : 900 });
				await page.waitForTimeout(700);
				tries.push(stays(await moved(page, before)));
			}
			return { tries };
		},
	},
	"the width changes": {
		row: "1.4",
		chat: MIDDLE,
		run: async ({ page }) => {
			await away(page, 2400);
			const tries = [];
			for (const width of [1000, 1280, 860, 1100, 1280]) {
				const before = await mark(page, true);
				await page.setViewportSize({ width, height: 900 });
				await page.waitForTimeout(900);
				tries.push(stays(await moved(page, before)));
			}
			return { tries };
		},
	},
	// The row stays; within a long answer the lines above break anew, and what he reads goes with them.
	"the words as the width changes": {
		row: "1.4b",
		chat: MIDDLE,
		run: ({ page }) => widths(page, [1000, 1280, 860, 1100, 1280]),
	},
	// Under 768 px the app's page is another one, and the chat's list in it a new one.
	"the words as the page becomes a phone's and back": {
		row: "1.4b",
		chat: MIDDLE,
		run: ({ page }) => widths(page, [760, 1280, 700, 1280]),
	},
	"a message above is opened and closed": {
		row: "1.4",
		chat: MIDDLE,
		run: async ({ page }) => {
			await away(page, 900);
			const tries = [];
			const fold = '[data-row-key^="e:"] button[aria-expanded]';
			for (let n = 0; n < 40; n++) {
				const off = await page.evaluate((fold) => {
					const { top, bottom } = window.bench.area;
					window.fold = [...document.querySelectorAll(fold)].find((each) => each.getBoundingClientRect().bottom > top && each.getBoundingClientRect().top < bottom) ?? window.fold;
					return window.fold?.isConnected ? top - window.fold.closest("[data-row-key]").getBoundingClientRect().bottom : undefined;
				}, fold);
				// Just above the view: near enough to be drawn in full.
				if (off !== undefined && off > 20 && off < 500) break;
				await wheel(page, off === undefined || off > 500 ? -300 : 120, 2);
				await rest(page);
			}
			for (let n = 0; n < 5; n++) {
				const before = await mark(page);
				const pressed = await page.evaluate(() => {
					const row = window.fold?.closest("[data-row-key]");
					if (!window.fold?.isConnected || row.getBoundingClientRect().bottom > window.bench.area.top) return false;
					window.fold.click();
					return true;
				});
				if (!pressed) break;
				await page.waitForTimeout(800);
				tries.push(stays(await moved(page, before)));
			}
			return { tries };
		},
	},
	"Back from another chat": {
		row: "1.5",
		only: "app",
		chat: LONG,
		run: async ({ page }) => {
			const tries = [];
			await away(page, 2400);
			for (let n = 0; n < 5; n++) {
				// The pointer stood on the other chat's name.
				await aside(page);
				await wheel(page, n % 2 === 0 ? -700 : 500, 3);
				await rest(page);
				const before = await page.evaluate(() => window.bench.firstVisible());
				await page.locator("a", { hasText: "Another chat" }).first().click();
				await page.waitForTimeout(1500);
				await page.goBack();
				await page.waitForTimeout(1800);
				const top = await page.evaluate((key) => window.bench.topOf(key), before.key);
				tries.push(stays(top === undefined ? undefined : Math.round((top - before.top) * 10) / 10));
				await page.evaluate(watchRow);
			}
			return { tries };
		},
	},
	"hard down, 450 a second": { row: "2.1", ...onto(450, 24) },
	"hard down, 200 a second": { row: "2.1", ...onto(200, 8) },
	"hard down, 20 a second": { row: "2.1", ...onto(20, 8) },
	"hard down, 2,500 a second": { row: "2.1", says: "told only", ...onto(2500, 14) },
	"the button": {
		row: "2.2",
		chat: { ...LONG, rate: 300, answer: 64_000 },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			for (let n = 0; n < 5; n++) {
				await wheel(page, -900, 4 + 6 * n);
				await page.waitForTimeout(700);
				const found = await page.evaluate(() => {
					const button = document.querySelector("[data-transcript-to-end][data-shown] button, button[data-transcript-to-end][data-shown]");
					button?.click();
					return button !== null;
				});
				await page.waitForTimeout(2500);
				const now = await at(page);
				tries.push({ ok: found && follows(now), px: now.end });
			}
			return { tries };
		},
	},
	"the End key": {
		row: "2.2",
		chat: { ...LONG, rate: 300, answer: 64_000 },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			for (let n = 0; n < 5; n++) {
				await wheel(page, -900, 4 + 6 * n);
				await page.waitForTimeout(700);
				await focusList(page);
				await page.keyboard.press("End");
				await page.waitForTimeout(2500);
				const now = await at(page);
				tries.push({ ok: follows(now), px: now.end });
				if (!follows(now)) await backToEnd(page);
			}
			return { tries };
		},
	},
	"sending a message at the end": {
		row: "2.2",
		only: "app",
		chat: { ...LONG, stream: false, mid: undefined },
		run: async ({ page }) => {
			const tries = [];
			for (let n = 0; n < 5; n++) {
				const sent = await send(page, `Message ${n} of the acceptance run`);
				const now = await at(page);
				tries.push({ ok: sent && follows(now), px: now.end, note: sent ? undefined : "the message isn't there" });
				if (!follows(now)) await backToEnd(page);
			}
			return { tries };
		},
	},
	// Mario, 2 January: who reads above stays there, his own message is no reason to move him.
	"sending a message while reading above": {
		row: "2.2b",
		only: "app",
		chat: { ...LONG, stream: false, mid: undefined },
		run: async ({ page }) => {
			const tries = [];
			for (let n = 0; n < 5; n++) {
				// From the message field back over the list, each time.
				await aside(page);
				await wheel(page, -900, 4 + 6 * n);
				await page.waitForTimeout(1200);
				const before = await mark(page);
				const sent = await send(page, `Message ${n} of the acceptance run`);
				const by = await moved(page, before);
				const { end } = await at(page);
				tries.push({ ...stays(by), ...(end > 400 ? {} : { ok: false, note: "the wheel didn't leave the end" }), ...(sent ? {} : { ok: false, note: "the message isn't there" }) });
			}
			return { tries };
		},
	},
	"away and back in one go": {
		row: "2.3",
		chat: { ...LONG, mix: "ordinary", answer: 1_000_000, mid: 0.002, rate: 150 },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			const between = numbers(3);
			for (let n = 0; n < 12; n++) {
				const up = between(2, 9);
				await wheel(page, -400, up);
				await landings(page);
				await wheel(page, 500, up + 6);
				await page.waitForTimeout(1800);
				const now = await at(page);
				if (await landed(page)) tries.push({ ok: follows(now), px: now.end });
				if (!follows(now)) await backToEnd(page);
			}
			return { tries };
		},
	},
	"clear turns upward at the end": { row: "2.4", ...turns(Array.from({ length: 20 }, (_, n) => [60, 80, 120, 200, 350, 600][n % 6]), [1, 2, 4]) },
	"small turns upward at the end": { row: "2.5", ...turns(Array.from({ length: 20 }, (_, n) => [7, 12, 20, 30, 45, 60][n % 6]), [1, 1, 2]) },
	"a throw that stops short": {
		row: "2.6",
		chat: { ...LONG, mix: "ordinary", answer: 1_000_000, mid: 0.002, rate: 150 },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			const between = numbers(5);
			for (let n = 0; n < 10; n++) {
				await wheel(page, -600, 4);
				await page.waitForTimeout(900);
				const { end } = await at(page);
				// Clearly off every end there was since: short of the one it had as the hand began.
				const short = between(30, 220);
				await wheel(page, (end - short) / 5, 5, 20);
				await page.waitForTimeout(1800);
				const now = await at(page);
				tries.push({ ok: !now.following && now.end >= short - 4, px: now.end, note: `stopped ${short} px short` });
				await backToEnd(page);
			}
			return { tries };
		},
	},
	"reading above for a minute": {
		row: "2.7",
		times: 3,
		chat: { ...MIDDLE, rate: 450, answer: 6000 },
		run: async ({ page }) => {
			await away(page, 2100);
			await page.waitForTimeout(60_000);
			const seen = await watched(page);
			return { tries: wholeTry(seen), seen };
		},
	},
	"the answer ends around the reader": ends(0),
	"the answer ends below the reader": ends(1),
	"an answer starts under the wheel": {
		row: "2.8",
		// A chat the list has drawn whole: no older rows come in beside what is tried here.
		chat: { chat: 70, mix: "mixed", stream: false, mid: undefined },
		run: async ({ page, act }) => {
			const tries = [];
			await aside(page);
			await wheel(page, -900, 60);
			await page.waitForTimeout(1500);
			await backToEnd(page);
			for (let n = 0; n < 10; n++) {
				await wheel(page, -500, 4);
				await page.waitForTimeout(700);
				await page.evaluate(watchRow);
				await wheel(page, n % 2 === 0 ? -240 : 160, 5);
				void act("start");
				await wheel(page, n % 2 === 0 ? -240 : 160, 8);
				await rest(page);
				await page.waitForTimeout(1200);
				const seen = await watched(page);
				const worst = jumpsOf(seen).reduce((most, { by }) => (Math.abs(by) > Math.abs(most) ? by : most), 0);
				tries.push({ ok: Math.abs(worst) <= 2, px: worst });
				await act("stop");
				await backToEnd(page);
			}
			return { tries };
		},
	},
	"opening a long chat": {
		row: "4.6",
		times: 5,
		chat: { ...LONG, stream: false, mid: undefined },
		run: async ({ page }) => opened(page),
	},
	"opening in mid-answer, the files late": {
		row: "4.6",
		times: 5,
		chat: { ...LONG, delay: 100 },
		run: async ({ page }) => opened(page),
	},
	"after sixty answers": {
		row: "4.7",
		chat: { ...MIDDLE, answer: 6000, speed: 60 },
		run: async ({ page, act }) => {
			await aside(page);
			const from = (await act("state")).turns;
			for (let n = 0; n < 60 && (await act("state")).turns < from + 60; n++) await page.waitForTimeout(2000);
			await act("speed", 1);
			const grown = (await act("state")).turns - from;
			await page.waitForTimeout(1500);
			const now = await at(page);
			const tries = [{ ok: follows(now), px: now.end, note: `at the end after ${grown} answers` }];
			await away(page);
			for (const [by, times] of [[-900, 50], [900, 30], [-900, 50], [900, 90]]) {
				await wheel(page, by, times);
				await rest(page);
			}
			const seen = await watched(page);
			tries.push(...wholeTry(seen));
			await backToEnd(page);
			for (let n = 0; n < 8; n++) {
				await wheel(page, -500, 8);
				await page.waitForTimeout(300);
				await landings(page);
				await wheel(page, 600, 14);
				await page.waitForTimeout(1500);
				const after = await at(page);
				if (await landed(page)) tries.push({ ok: follows(after), px: after.end });
				if (!follows(after)) await backToEnd(page);
			}
			return { tries, seen };
		},
	},
	...Object.fromEntries(
		Object.entries({
			"a file chip": "[data-mention-open], [data-chip-kind]",
			"wide code": "pre",
			"a table": "table",
			"a message": '[data-row-key^="e:"] p',
		}).map(([name, selector]) => [
			`the pointer on ${name}`,
			{
				row: "6.1",
				chat: MIDDLE,
				run: async ({ page }) => {
					const tries = [];
					await aside(page);
					await wheel(page, -900, 6);
					await page.waitForTimeout(600);
					for (let n = 0; n < 12 && tries.length < 6; n++) {
						const spot = await spotOf(page, selector, n % 2 === 0 ? 0.3 : 0.6);
						if (spot === undefined) break;
						await page.mouse.move(spot.x, spot.y);
						// The pointer rests there first: a gesture begun on it is the one that may be swallowed.
						await page.waitForTimeout(400);
						await page.evaluate(watchRow);
						await wheel(page, -200, 4, 30);
						await rest(page);
						const seen = await watched(page);
						const went = seen.asked - seen.lost;
						// Held at the loaded top meanwhile: that is row 4.5's, no fault of what the pointer is on.
						if (seen.waits.length > 0 || seen.atTop) {
							await wheel(page, 900, 3);
							await page.waitForTimeout(500);
							continue;
						}
						tries.push({ ok: went >= seen.asked * 0.9, px: Math.round(went), note: `of ${Math.round(seen.asked)} px asked` });
					}
					return { tries };
				},
			},
		]),
	),
	// Mario, 2 January: a wheel begun on an agent's line of steps turns its steps; only what was begun elsewhere goes on over it.
	"the wheel begun on a line of steps": {
		row: "6.1c",
		chat: MIDDLE,
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			await wheel(page, -900, 6);
			await page.waitForTimeout(600);
			for (let n = 0; n < 12 && tries.length < 6; n++) {
				const spot = await spotOf(page, STEPS, n % 2 === 0 ? 0.3 : 0.6);
				if (spot === undefined) break;
				await page.mouse.move(spot.x, spot.y);
				await page.waitForTimeout(400);
				const line = await page.evaluateHandle(([x, y, steps]) => document.elementFromPoint(x, y).closest(steps), [spot.x, spot.y, STEPS]);
				const before = await line.evaluate((line) => ({ value: line.dataset.value, top: line.getBoundingClientRect().top }));
				// A settled line shows its summary, the last of its items: up turns to the steps.
				await wheel(page, -60, 2, 30);
				await page.waitForTimeout(900);
				const after = await line.evaluate((line) => ({ value: line.dataset.value, top: line.getBoundingClientRect().top }));
				const by = Math.round(after.top - before.top);
				tries.push({ ok: after.value !== before.value && Math.abs(by) <= 2, px: by, note: after.value === before.value ? "its step stayed" : undefined });
				await aside(page);
				await wheel(page, -700, 3);
				await page.waitForTimeout(600);
			}
			return { tries };
		},
	},
	"a throw begun elsewhere over lines of steps": {
		row: "6.1",
		chat: MIDDLE,
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			await wheel(page, -900, 6);
			await page.waitForTimeout(600);
			for (let n = 0; n < 24 && tries.length < 12; n++) {
				const spot = await spotOf(page, STEPS, n % 2 === 0 ? 0.3 : 0.6);
				if (spot === undefined) break;
				const line = await page.evaluateHandle(([x, y, steps]) => document.elementFromPoint(x, y).closest(steps), [spot.x, spot.y, STEPS]);
				const before = await line.evaluate((line) => line.dataset.value);
				await aside(page);
				await page.waitForTimeout(400);
				await page.evaluate(watchRow);
				await page.evaluate(() => {
					const times = (window.times = []);
					window.hear?.abort();
					window.hear = new AbortController();
					addEventListener("wheel", (event) => times.push([event.timeStamp, performance.now()]), { capture: true, passive: true, signal: window.hear.signal });
				});
				// Begun beside the column; the pointer is on the line from the second step on, and the steps come closer than one gesture's pause.
				await page.mouse.wheel(0, -4);
				await page.mouse.move(spot.x, spot.y);
				await wheel(page, -200, 5, 30);
				await rest(page);
				const seen = await watched(page);
				const went = seen.asked - seen.lost;
				if (seen.waits.length > 0 || seen.atTop) {
					await aside(page);
					await wheel(page, 900, 3);
					await page.waitForTimeout(500);
					continue;
				}
				const turned = await line.evaluate((line, before) => line.isConnected && line.dataset.value !== before, before);
				// The longest pause between two steps, as they happened and as the page heard of them.
				const [made, heard] = await page.evaluate(() => [0, 1].map((of) => Math.round(Math.max(...window.times.slice(1).map((time, n) => time[of] - window.times[n][of])))));
				// Steps this far apart are two turns of the wheel, and the second is begun on the line: this machine was too busy for the try.
				if (made > 180) continue;
				tries.push({ ok: went >= seen.asked * 0.9 && !turned, px: Math.round(went), note: `of ${Math.round(seen.asked)} px asked${turned ? ", and its steps turned" : ""}; longest pause between steps ${made} ms, heard ${heard} ms` });
			}
			return { tries };
		},
	},
	"the pointer on the button to the end": {
		row: "6.1b",
		chat: MIDDLE,
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			for (let n = 0; n < 6; n++) {
				await wheel(page, -600, 4);
				await page.waitForTimeout(700);
				const spot = await page.evaluate(() => {
					const box = document.querySelector("[data-transcript-to-end][data-shown] button, button[data-transcript-to-end][data-shown]")?.getBoundingClientRect();
					return box === undefined ? undefined : { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
				});
				if (spot === undefined) break;
				await page.mouse.move(spot.x, spot.y);
				await page.waitForTimeout(300);
				await page.evaluate(watchRow);
				await wheel(page, -200, 4, 30);
				await rest(page);
				const seen = await watched(page);
				const went = seen.asked - seen.lost;
				tries.push({ ok: went >= seen.asked * 0.9, px: Math.round(went), note: `of ${Math.round(seen.asked)} px asked` });
				await aside(page);
			}
			return { tries };
		},
	},
	"sideways in code and tables, then up": {
		row: "6.2",
		chat: { ...MIDDLE, mix: "code" },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			await wheel(page, -900, 6);
			await page.waitForTimeout(600);
			for (let n = 0; n < 5; n++) {
				const spot = await page.evaluate((n) => {
					const wide = [...document.querySelectorAll("[data-row-key] [data-fade]")].filter((each) => each.scrollWidth > each.clientWidth + 60);
					const { top, bottom } = window.bench.area;
					const box = wide.reverse().find((each) => each.getBoundingClientRect().top < (top + bottom) / 2) ?? wide[0];
					if (box === undefined) return undefined;
					box.scrollIntoView({ block: "center" });
					window.wide = box;
					const { left, top: at, width, height } = box.getBoundingClientRect();
					return { x: left + width / 3, y: Math.min(Math.max(at + height / 2, top + 30), bottom - 30) };
				}, n);
				if (spot === undefined) break;
				await page.waitForTimeout(500);
				await page.mouse.move(spot.x, spot.y);
				await page.evaluate(watchRow);
				const from = await page.evaluate(() => window.wide.scrollLeft);
				for (let step = 0; step < 4; step++) {
					await page.mouse.wheel(n % 2 === 0 || from === 0 ? 60 : -60, 0);
					await page.waitForTimeout(30);
				}
				await page.waitForTimeout(400);
				const sideways = (await page.evaluate(() => window.wide.scrollLeft)) - from;
				await wheel(page, -150, 4, 30);
				await rest(page);
				const seen = await watched(page);
				const went = seen.asked - seen.lost;
				tries.push({ ok: Math.abs(sideways) > 20 && went >= seen.asked * 0.9, px: Math.round(went), note: `${Math.round(sideways)} px sideways, ${Math.round(went)} of ${Math.round(seen.asked)} up` });
				await wheel(page, -900, 1);
				await page.waitForTimeout(400);
			}
			return { tries };
		},
	},
	"the scrolling keys": {
		row: "6.3",
		chat: { ...LONG, rate: 60, answer: 64_000 },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			await wheel(page, -900, 12);
			await page.waitForTimeout(800);
			for (const [key, least, most] of [
				["PageUp", 0.5, 1.1],
				["PageDown", -1.1, -0.5],
				["Shift+Space", 0.5, 1.1],
				["Space", -1.1, -0.5],
				["ArrowUp", 0.01, 0.3],
				["ArrowDown", -0.3, -0.01],
			])
				for (let n = 0; n < 5; n++) {
					await focusList(page);
					await page.evaluate(() => {
						window.key = window.bench.track();
						window.key();
						window.sum = 0;
						window.endKey = window.bench.eachFrame(() => {
							window.sum += window.key() ?? 0;
						});
					});
					await page.keyboard.press(key);
					await page.waitForTimeout(700);
					const views = await page.evaluate(() => {
						window.endKey();
						const { top, bottom } = window.bench.area;
						return window.sum / (bottom - top);
					});
					tries.push({ ok: views >= least && views <= most, px: Math.round(views * 100) / 100, note: `${key}: views gone (up above 0)` });
				}
			for (let n = 0; n < 5; n++) {
				await focusList(page);
				await page.keyboard.press("End");
				await page.waitForTimeout(1500);
				const end = await at(page);
				tries.push({ ok: follows(end), px: end.end, note: "End: px from the end" });
				await focusList(page);
				await page.keyboard.press("Home");
				await page.waitForTimeout(1500);
				const first = await page.evaluate(() => document.querySelector('[data-row-key="edge"]')?.getBoundingClientRect().bottom > window.bench.area.top - window.bench.area.bottom);
				const now = await at(page);
				tries.push({ ok: !now.following && now.end > 400, px: now.end, note: `Home: px from the end${first ? "" : ", the upper edge not near"}` });
			}
			return { tries };
		},
	},
	"selecting past the edge while it writes": {
		row: "6.5",
		chat: { ...MIDDLE, rate: 300, answer: 64_000 },
		run: async ({ page }) => {
			const tries = [];
			await aside(page);
			for (let n = 0; n < 5; n++) {
				await wheel(page, -900, 3 + n);
				await page.waitForTimeout(700);
				const spot = await spotOf(page, '[data-transcript-markdown] p, [data-row-key^="e:"] p', 0.25);
				if (spot === undefined) break;
				await page.mouse.move(spot.x - spot.width / 2 + 8, spot.y);
				await page.mouse.down();
				const { bottom } = await page.evaluate(() => window.bench.area);
				for (let step = 1; step <= 10; step++) {
					await page.mouse.move(spot.x, spot.y + ((bottom - 20 - spot.y) * step) / 10);
					await page.waitForTimeout(30);
				}
				await page.mouse.move(spot.x + 40, bottom + 40);
				await page.waitForTimeout(900);
				await page.mouse.move(spot.x + 40, bottom - 60);
				await page.mouse.up();
				const first = await selected(page);
				await page.waitForTimeout(4000);
				const then = await selected(page);
				tries.push({
					ok: first.length > 40 && then.length === first.length && then.complete,
					px: then.length,
					note: `characters (${first.length} as the button went up), ${then.rows} rows${then.complete ? "" : `, not in it: ${then.missing}`}`,
				});
				await page.evaluate(() => getSelection().removeAllRanges());
			}
			return { tries };
		},
	},
	"find in page": {
		row: "6.6",
		// Chromium's `window.find` selects and doesn't scroll: its own find can't be reached from a page.
		engine: "webkit",
		why: "Chromium's window.find selects and doesn't scroll",
		chat: { ...MIDDLE, rate: 60, answer: 64_000 },
		run: async ({ page }) => {
			const tries = [];
			await away(page);
			await upTo(page, 3, -700, true);
			await wheel(page, 900, 8);
			await rest(page);
			for (let n = 0; n < 5; n++) {
				const words = await page.evaluate((n) => {
					const { top } = window.bench.area;
					const far = [...document.querySelectorAll("[data-row-key]")].filter((row) => row.getBoundingClientRect().bottom < top - 600 && row.textContent.trim().length > 30);
					const text = far[Math.floor((far.length * (n + 0.5)) / 5)]?.textContent.trim() ?? "";
					return text.slice(0, 26).trim();
				}, n);
				if (words === "") break;
				await page.evaluate(() => getSelection().removeAllRanges());
				const hit = await page.evaluate((words) => window.find(words, false, true, true), words);
				await page.waitForTimeout(900);
				const where = () =>
					page.evaluate(() => {
						const range = getSelection().rangeCount > 0 ? getSelection().getRangeAt(0).getBoundingClientRect() : undefined;
						const { top, bottom } = window.bench.area;
						return range === undefined ? undefined : { in: range.bottom > top && range.top < bottom, at: range.top - top };
					});
				const now = await where();
				await page.waitForTimeout(1500);
				const then = await where();
				tries.push({ ok: hit && now?.in === true && then?.in === true && Math.abs(then.at - now.at) <= 2, px: then === undefined ? undefined : Math.round(then.at - (now?.at ?? 0)), note: hit ? undefined : "no hit" });
			}
			return { tries };
		},
	},
	"Tab through what can be pressed": {
		row: "6.9",
		chat: { ...SHORT, stream: false, mid: undefined, mix: "mixed" },
		run: async ({ page }) => {
			await aside(page);
			await wheel(page, -900, 3);
			await page.waitForTimeout(600);
			await focusList(page);
			const tries = [];
			await page.evaluate(() => {
				window.last = undefined;
			});
			for (let n = 0; n < 20; n++) {
				await page.keyboard.press("Tab");
				await page.waitForTimeout(60);
				const step = await page.evaluate(() => {
					const now = document.activeElement;
					const row = now?.closest("[data-row-key]");
					const inOrder = window.last === undefined || !window.last.isConnected || (window.last.compareDocumentPosition(now) & 4) !== 0;
					const { top, bottom } = now?.getBoundingClientRect() ?? {};
					const box = now?.closest("[data-transcript-scroller]")?.getBoundingClientRect();
					const seen = box !== undefined && bottom > box.top && top < box.bottom;
					window.last = now;
					return row ? { inOrder, seen, what: now.getAttribute("aria-label") ?? now.textContent.slice(0, 30) } : undefined;
				});
				// Out of the rows: their order is told.
				if (step === undefined) break;
				tries.push({ ok: step.inOrder && step.seen, note: `${step.what}${step.inOrder ? "" : ": out of order"}${step.seen ? "" : ": not in view"}` });
			}
			return { tries };
		},
	},
	"typing while a long answer is written": {
		row: "6.10",
		only: "app",
		says: "told only",
		chat: { ...LONG, rate: 450, answer: 64_000 },
		run: async ({ page }) => {
			const field = page.locator('[role="textbox"][contenteditable="true"]').last();
			await field.click();
			await page.evaluate(() => {
				window.keys = [];
				addEventListener("keydown", (event) => {
					const from = event.timeStamp;
					requestAnimationFrame(() => setTimeout(() => window.keys.push(performance.now() - from)));
				}, true);
			});
			for (let n = 0; n < 200; n++) {
				await page.keyboard.press("abcdefghij"[n % 10]);
				await page.waitForTimeout(30);
			}
			const keys = (await page.evaluate(() => window.keys)).sort((a, b) => a - b);
			const median = Math.round(keys[keys.length >> 1]);
			return { tries: keys.map((ms) => ({ ok: ms <= 50, px: Math.round(ms) })), told: `median ${median} ms, longest ${Math.round(keys.at(-1))} ms` };
		},
	},
};

/** Opened: at the end from the first rows on, and still following eight seconds later. */
async function opened(page) {
	const off = [];
	const began = Date.now();
	while (Date.now() - began < 8000) {
		off.push((await at(page)).end);
		await page.waitForTimeout(Date.now() - began < 1500 ? 50 : 500);
	}
	const now = await at(page);
	const worst = off.slice(2).reduce((most, each) => (Math.abs(each) > Math.abs(most) ? each : most), 0);
	return { tries: [{ ok: follows(now) && Math.abs(worst) < 60, px: worst, note: `furthest from the end; ${now.end} px after 8 s` }] };
}

/** The focus on the list as a press on its rows gives it, without choosing anything. */
async function focusList(page) {
	await page.evaluate(() => {
		const list = [...document.querySelectorAll("[data-transcript-scroller]")].find((each) => each.clientHeight > 0) ?? document.body;
		list.focus({ preventScroll: true });
	});
}

/** The middle of an element of `selector` brought to `share` of the view's height by the list's own scrolling, and the width of it that shows. */
async function spotOf(page, selector, share) {
	for (let n = 0; n < 12; n++) {
		const spot = await page.evaluate(
			([selector, share]) => {
				const { top, bottom, left, width } = window.bench.area;
				const wanted = top + (bottom - top) * share;
				const near = [...document.querySelectorAll(`[data-row-key] :is(${selector})`)]
					.map((each) => ({ each, box: each.getBoundingClientRect() }))
					.filter(({ box }) => box.height > 0 && box.bottom > top + 20 && box.top < bottom - 20)
					.sort((a, b) => Math.abs(a.box.top - wanted) - Math.abs(b.box.top - wanted));
				// The pointer on it, not on what stands over it there (the button to the end, the fade at the top).
				for (const { each, box } of near) {
					const from = Math.max(box.left, left);
					const to = Math.min(box.right, left + width);
					const x = (from + to) / 2;
					const y = Math.min(Math.max((box.top + box.bottom) / 2, top + 40), bottom - 80);
					if (each.contains(document.elementFromPoint(x, y))) return { x, y, width: to - from };
				}
				return undefined;
			},
			[selector, share],
		);
		if (spot !== undefined) return spot;
		await aside(page);
		await wheel(page, -500, 2);
		await page.waitForTimeout(500);
	}
	return undefined;
}

/** What is selected, and whether it holds the whole text of every row between its two ends. */
function selected(page) {
	return page.evaluate(() => {
		const selection = getSelection();
		const text = selection.toString();
		if (selection.rangeCount === 0) return { length: 0, rows: 0, complete: false, missing: "everything" };
		const range = selection.getRangeAt(0);
		const plain = (of) => of.replace(/\s+/g, "");
		const inside = [...document.querySelectorAll("[data-row-key]")].filter((row) => range.intersectsNode(row) && !row.contains(range.startContainer) && !row.contains(range.endContainer));
		const held = plain(text);
		// A row's own words: what can be selected in it.
		const can = (each) => {
			const style = getComputedStyle(each);
			// WebKit says "none" under its own name only.
			return style.userSelect !== "none" && style.webkitUserSelect !== "none" && each.checkVisibility({ visibilityProperty: true });
		};
		const gone = inside.flatMap((row) => [...row.querySelectorAll("p, li, code")]).filter((each) => each.childElementCount === 0 && can(each) && !held.includes(plain(each.textContent)));
		return { length: text.length, rows: inside.length, complete: gone.length === 0, missing: gone[0]?.textContent.slice(0, 40) };
	});
}

/** The rows of the acceptance list: what each asks for, its tries and limit, and why slayer can't say it where it can't. */
export const ROWS = [
	["1.1", "Older rows come in while he scrolls", { tries: 60, must: true, limit: "0 moved over 2 px" }],
	["1.2", "Hard up and down through everything", { tries: 9, must: true, limit: "0 jumps over 2 px" }],
	["1.3", "A block closes, an answer ends below him", { tries: 20, must: true, limit: "0 moved over 2 px" }],
	["1.4", "Height, width, a message above opened", { tries: 15, must: true, limit: "within 2 px" }],
	["1.4b", "The words he reads as the width changes (not in the judge's list)", { tries: 9, limit: "within 2 px" }],
	["1.5", "Back from another chat", { tries: 5, must: true, limit: "the same row, within 2 px" }],
	["2.1", "Hard down onto the growing answer", { tries: 40, must: true, limit: "all follow" }],
	["2.2", "The button, End, sending a message at the end", { tries: 15, must: true, limit: "all follow" }],
	["2.2b", "Sending a message while reading above", { tries: 5, must: true, limit: "0 px" }],
	["2.3", "Away and back to the end in one go", { tries: 12, must: true, limit: "all follow" }],
	["2.4", "A clear turn upward at the end, 60 to 600 px", { tries: 20, must: true, limit: "0 taken back" }],
	["2.5", "A small turn, 7 to 60 px", { tries: 20, must: true, limit: "0 taken back" }],
	["2.6", "A throw that stops short of the end", { tries: 10, must: true, limit: "0 taken along" }],
	["2.7", "Reading above while it writes, 60 s", { tries: 3, must: true, limit: "0 px" }],
	["2.8", "An answer starts under the wheel", { tries: 10, must: true, limit: "0 px" }],
	["2.9", "The answer ends while he rests in it or above it", { tries: 18, must: true, limit: "0 px until 5 s after (1 in rounding)" }],
	["3.1", "Black in case one", { not: "painting happens on a Mac only" }],
	["3.3", "Code without its colours in view", { every: "bare", must: true, limit: "0 frames" }],
	["3.3b", "The same in the block being written", { every: "written", must: true, limit: "0 frames" }],
	["3.x", "No row, or a sleeping one, in view", { every: "empty", must: true, limit: "0 frames" }],
	["4.1", "The longest time the page stands still", { every: "longest", limit: "0.2 s on a Mac; here told only" }],
	["4.2", "Frames in the throws, slow scrolling", { not: "frame times here aren't a Mac's" }],
	["4.5", "Waiting at the loaded top, a fast server", { every: "waits", limit: "0.3 s" }],
	["4.5b", "The same, the server 0.3 and 1 s slow", { every: "slowWaits", limit: "told only" }],
	["4.6", "Opening a long chat; in mid-answer", { tries: 10, must: true, limit: "at the end at once, follows" }],
	["4.7", "After sixty answers, as at the start", { tries: 10, must: true, limit: "no jump, follows" }],
	["5.1", "Memory, WebKit's own releases", { not: "another system's memory" }],
	["5.4", "The page loads itself again", { every: "loads", must: true, limit: "never" }],
	["6.1", "The wheel with the pointer on things", { tries: 30, limit: "always moves the list" }],
	["6.1c", "A wheel begun on a line of steps", { tries: 6, limit: "turns them, the list stands" }],
	["6.1b", "The same on the button to the end (not in the judge's list)", { tries: 6, limit: "told" }],
	["6.2", "Sideways in code, then up", { tries: 5, limit: "both" }],
	["6.3", "The scrolling keys", { tries: 40, limit: "right way, right distance" }],
	["6.4", "Dragging the scroll bar", { not: "no scroll bar in a page without a window" }],
	["6.5", "Selecting past the edge while it writes", { tries: 5, limit: "stays, complete" }],
	["6.6", "Find in page, a hit far up", { tries: 5, limit: "in view, stays" }],
	["6.8", "Status bar, text size, zoom", { not: "a phone's" }],
	["6.9", "Tab through what can be pressed", { tries: 1, limit: "in order, in view" }],
	["6.9b", "VoiceOver", { not: "a Mac's and a phone's" }],
	["6.10", "Typing while a long answer is written", { tries: 200, limit: "told only: a time of this machine" }],
	["7", "Looks", { not: "its own command: accept-looks.mjs" }],
];

export { WIDE };
