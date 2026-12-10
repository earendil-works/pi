// The transcript's numbers (ERNDL-1267; performance.md): a real server with the sessions, harness and
// transcript plugins and the transcript probe (`test/plugins/transcript-probe`), a session whose main conversation
// holds the fixture (2,000 entries: 30 % person messages, 30 % answers with Markdown and code, 40 % tool calls with
// outputs up to 200 lines; 300 in a quick run), the probe's page in a headless Chromium at the phone's viewport with
// its CPU slowed 4 times and at the desktop's unslowed. Measured, per viewport:
// - opening: the page opened to the newest rows painted (targets 150 ms desktop, 400 ms phone);
// - streaming at the end, one growing answer, a delta every 20 ms (50 a second): the page's script time per frame at
//   the 95th percentile (a CPU profile of the page's main thread sampled every 100 µs, its script samples summed per
//   frame the page drew, from one `requestAnimationFrame` timestamp to the next, the clocks tied by a mark:
//   `support/frame-script.ts`; targets 4 ms desktop, 12 ms phone), its long tasks over 50 ms (target none), and the
//   frames' intervals at the 95th percentile;
// - scrolling the fully loaded conversation from its end to its start at 3,000 px/s, after a wheel turn left following
//   the end: the frames dropped (target at most 5 % on the phone);
// - the page's heap with every entry loaded, over an empty session's page (target at most 60 MiB);
// and on the worker's side, in Node, the view's mapping (images as references) per commit of a 100-entry window.
// Run from apps/p4 with Node 26 and CHROMIUM_BIN set, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/transcript.ts

import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Source, sessionOf } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { type Browser, DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/worker";
import { viewMapper } from "../plugins/sessions/image-references.ts";
import { pageWorld } from "../plugins/things/test/page-world.ts";
import { leaveTheEnd, loadAll } from "../plugins/transcript/test/page-tools.ts";
import { TranscriptProbe } from "../test/plugins/transcript-probe/contract.ts";
import { CLOCK_MARK, type CpuProfile, pageClock, scriptP95 } from "./support/frame-script.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("transcript");
const ENTRIES = results.runs(2_000, 300);
const OPENINGS = results.runs(10, 3);
const DELTAS = results.runs(500, 100);

const PROBE = fileURLToPath(new URL("../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the sessions: the bench. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };

/** An answer streamed at the end: long enough to keep its open block busy. */
const STREAMED = Array.from(
	{ length: 40 },
	(_, i) => `Paragraph ${i}: the build failed because the theme moved, and two scripts still imported it.`,
).join("\n\n");

/**
 * Records long tasks (`window.longTasks`) and frames' start times (`window.recordFrames`, `window.stopFrames`), and
 * gives the clock's mark (`window.markClock()`: `CLOCK_MARK` runs 3 ms; its span in the page's time).
 */
const LONG_TASKS = `(() => {
	window.longTasks = 0;
	new PerformanceObserver((list) => { window.longTasks += list.getEntries().filter((e) => e.duration > 50).length; }).observe({ type: "longtask" });
	let recording = false;
	window.recordFrames = () => {
		recording = true; window.frameTimes = [];
		const frame = (t) => { if (!recording) return; window.frameTimes.push(t); requestAnimationFrame(frame); };
		requestAnimationFrame(frame);
	};
	window.stopFrames = () => { recording = false; };
	const mark = function ${CLOCK_MARK}(until) { while (performance.now() < until) {} };
	window.markClock = () => { const from = performance.now(); mark(from + 3); return { from, to: performance.now() }; };
})()`;

/** The CPU profile's sampling interval, in microseconds. */
const SAMPLING = 100;

/** A delta of the streamed answer every this many milliseconds: 50 a second. */
const DELTA_EVERY = 20;

/** How long one call of `SCROLL_UP` scrolls at most, in ms: well inside a DevTools call's answer time. */
const SCROLL_SPAN = 10_000;

/**
 * Scrolls the transcript up from where it is at 3,000 px/s, one step per frame, for at most `SCROLL_SPAN` ms or until
 * its start: the frames drawn and dropped, and where it stopped.
 */
const SCROLL_UP = `new Promise((resolve) => {
	const s = document.querySelector("[data-transcript-scroller]");
	let first; let last; let frames = 0; let dropped = 0;
	const step = (t) => {
		first ??= t;
		if (last !== undefined) { const gap = t - last; frames++; if (gap > 1.5 * (1000 / 60)) dropped += Math.round(gap / (1000 / 60)) - 1; s.scrollTop -= (3000 * gap) / 1000; }
		last = t;
		if (s.scrollTop <= 0 || t - first >= ${SCROLL_SPAN}) return resolve({ frames, dropped, top: s.scrollTop });
		requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
})`;

for (const [name, viewport, slowdown] of [
	["phone", PHONE, 4],
	["desktop", DESKTOP, 1],
] as const satisfies readonly (readonly [string, Viewport, number])[]) {
	const world = await pageWorld({ plugins: [PROBE], viewport });
	try {
		const browser = world.page.browser;
		await browser.call("Emulation.setCPUThrottlingRate", { rate: slowdown });
		const session = async (title: string) =>
			sessionOf(
				await world.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: world.team, name: title, input: {}, by: BY },
						ctx,
					),
				),
			);
		const empty = await session("Empty");
		const deploy = await session("Deploy fix");
		await world.page.server.host.root(
			async (ctx) => (await ctx.get(TranscriptProbe, { session: deploy })).seed({ count: ENTRIES }, ctx),
			context,
		);
		// Opened once `ready` holds: the newest answer drawn, or an empty conversation's start.
		const open = async (id: string, ready: string) => {
			const started = performance.now();
			await world.page.open(`/probe?session=${id}`);
			await browser.wait(`document.querySelector(${JSON.stringify(ready)}) !== null`);
			await nextFrame(browser);
			return performance.now() - started;
		};
		const openings: number[] = [];
		for (let i = 0; i <= OPENINGS; i++) openings.push(await open(deploy, "[data-transcript-answer]"));
		results.time(`${name}: opening, to the newest rows painted`, openings.slice(1), { cold: openings[0]! });

		await browser.evaluate(LONG_TASKS);
		await browser.call("Profiler.enable");
		await browser.call("Profiler.setSamplingInterval", { interval: SAMPLING });
		await browser.call("Profiler.start");
		await browser.evaluate("window.recordFrames()");
		const marked = await browser.evaluate<{ from: number; to: number }>("window.markClock()");
		await world.page.server.host.root(async (ctx) => {
			const probe = await ctx.get(TranscriptProbe, { session: deploy });
			await probe.stream({ text: STREAMED, deltas: DELTAS, commit: false, every: DELTA_EVERY }, ctx);
			await probe.busy({ on: false }, ctx);
		}, context);
		const { profile } = (await browser.call("Profiler.stop")) as { profile: CpuProfile };
		await browser.call("Profiler.disable");
		const frames = await browser.evaluate<number[]>("(window.stopFrames(), window.frameTimes)");
		const clock = pageClock(profile, marked.from, marked.to, SAMPLING);
		results.time(`${name}: streaming at 50 deltas a second, the page's script time per frame (p95)`, [
			scriptP95(profile, frames.map(clock)),
		]);
		results.count(`${name}: streaming, long tasks over 50 ms`, [await browser.evaluate<number>("window.longTasks")]);
		results.time(`${name}: streaming, frame interval at the 95th percentile`, [percentile(intervals(frames), 0.95)]);

		await loadAll(browser);
		results.count(`${name}: scrolling end to start at 3,000 px/s, frames dropped (per 100)`, [
			await scrollToStart(browser),
		]);

		const full = await heap(browser);
		await open(empty, "[data-transcript-edge='start']");
		const bare = await heap(browser);
		results.memory(`${name}: the page's heap with every entry loaded, over an empty session's`, [full - bare]);
	} finally {
		await world.close();
	}
}

// The worker's view mapping per commit: a 100-entry window over the fixture, one entry appended per commit.
{
	const entries: EntryRecord[] = Array.from({ length: 2_000 }, (_, i) => ({
		id: (i + 1) as never,
		conversationId: 1 as never,
		kind: "pi.user",
		model: [{ role: "user", content: `message ${i}`, timestamp: i }],
	}));
	const mapped = viewMapper();
	let at = 100;
	results.allocated(
		"the worker's view mapping per commit (a window of 100 entries)",
		() => {
			at = at >= entries.length ? 100 : at + 1;
			mapped({ conversation: {} as never, entries: entries.slice(at - 100, at), docs: {} } as ConversationView);
		},
		10_000,
	);
}

await results.write();

/** The page's JS heap after a full collection, in bytes. */
async function heap(browser: Browser): Promise<number> {
	await browser.call("HeapProfiler.collectGarbage");
	const { usedSize } = (await browser.call("Runtime.getHeapUsage")) as { usedSize: number };
	return usedSize;
}

/**
 * Scrolls the loaded conversation from its end to its start at 3,000 px/s: back to the end ("Jump to latest"), a wheel
 * turn up to leave following it, then up from there, in spans of `SCROLL_SPAN` (each must move the list); the frames
 * dropped per 100.
 */
async function scrollToStart(browser: Browser): Promise<number> {
	await browser.click("[data-transcript-jump]");
	await browser.wait(
		`(() => { const s = document.querySelector("[data-transcript-scroller]"); return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })()`,
	);
	await leaveTheEnd(browser);
	let frames = 0;
	let dropped = 0;
	let top = await browser.evaluate<number>(`document.querySelector("[data-transcript-scroller]").scrollTop`);
	while (top > 0) {
		const span = await browser.evaluate<{ frames: number; dropped: number; top: number }>(SCROLL_UP);
		if (span.top >= top) throw new Error(`transcript bench: the scroll stopped at ${span.top} px`);
		frames += span.frames;
		dropped += span.dropped;
		top = span.top;
	}
	return Math.round((dropped * 100) / Math.max(frames + dropped, 1));
}

/** Waits for the page's next frame. */
async function nextFrame(browser: Browser): Promise<void> {
	await browser.evaluate("new Promise((resolve) => requestAnimationFrame(() => resolve(true)))");
}

/** The intervals between frame times. */
function intervals(times: readonly number[]): number[] {
	return times.slice(1).map((time, i) => time - times[i]!);
}

/** The `share` percentile of `values`; none is no measurement, and throws. */
function percentile(values: readonly number[], share: number): number {
	if (values.length === 0) throw new Error("transcript bench: a percentile of no values");
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!;
}
