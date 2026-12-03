// The transcript's numbers (ERNDL-1267; performance.md, "The transcript"): a real server with the sessions, harness and
// transcript plugins and the transcript probe (`test/plugins/transcript-probe`), a session whose main conversation holds
// the fixture (2,000 entries: 30 % person messages, 30 % answers with Markdown and code, 40 % tool calls with outputs up
// to 200 lines; 300 in a quick run), the probe's page in a headless Chromium at the phone's viewport with its CPU slowed
// 4 times and at the desktop's unslowed. Measured, per viewport:
// - opening: the page opened to the newest rows painted (targets 150 ms desktop, 400 ms phone);
// - streaming at the end, 50 deltas a second, one growing answer: the main thread's work per frame at the 95th
//   percentile (from the frame's start to the first task after its rendering: the frame's callbacks, React's commit,
//   style, layout and paint; targets 4 ms desktop, 12 ms phone), its long tasks over 50 ms (target none), and the
//   frames' intervals at the 95th percentile;
// - scrolling the fully loaded conversation from its end to its start at 3,000 px/s: the frames dropped (target at most
//   5 % on the phone);
// - the page's heap with every entry loaded, over an empty session's page (target at most 60 MiB);
// and on the worker's side, in Node, the view's mapping (images as references) per commit of a 100-entry window.
// Run from apps/p4 with Node 26 and CHROMIUM_BIN set, through heavy.sh bench:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/transcript.ts

import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/p4/v1";
import { type Browser, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/worker";
import { pageWorld } from "../plugins/things/test/page-world.ts";
import { viewMapper } from "../plugins/transcript/image-references.ts";
import { TranscriptProbe } from "../test/plugins/transcript-probe/contract.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("transcript");
const ENTRIES = results.runs(2_000, 300);
const OPENINGS = results.runs(10, 3);
const DELTAS = results.runs(500, 100);

const PROBE = fileURLToPath(new URL("../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the sessions: the bench. */
const BY: Source = { kind: "plugin", plugin: "bench" };

/** An answer streamed at the end: long enough to keep its open block busy. */
const STREAMED = Array.from(
	{ length: 40 },
	(_, i) => `Paragraph ${i}: the build failed because the theme moved, and two scripts still imported it.`,
).join("\n\n");

/**
 * Records long tasks (`window.longTasks`) and frames (`window.recordFrames`, `window.stopFrames`): each frame's start
 * (`frameTimes`) and its work (`frameWork`: from the frame's start to a task posted then, which runs once the frame's
 * rendering is done).
 */
const LONG_TASKS = `(() => {
	window.longTasks = 0;
	new PerformanceObserver((list) => { window.longTasks += list.getEntries().filter((e) => e.duration > 50).length; }).observe({ type: "longtask" });
	let recording = false;
	const after = new MessageChannel();
	let started = 0;
	after.port1.onmessage = () => window.frameWork.push(performance.now() - started);
	window.recordFrames = () => {
		recording = true; window.frameTimes = []; window.frameWork = [];
		const frame = (t) => { if (!recording) return; window.frameTimes.push(t); started = performance.now(); after.port2.postMessage(0); requestAnimationFrame(frame); };
		requestAnimationFrame(frame);
	};
	window.stopFrames = () => { recording = false; };
})()`;

/** Scrolls the transcript from its end to its start at 3,000 px/s, one step per frame; the frames dropped per 100. */
const SCROLL_TO_START = `new Promise((resolve) => {
	const s = document.querySelector("[data-transcript-scroller]");
	s.scrollTop = s.scrollHeight;
	let last; let frames = 0; let dropped = 0;
	const step = (t) => {
		if (last !== undefined) { const gap = t - last; frames++; if (gap > 1.5 * (1000 / 60)) dropped += Math.round(gap / (1000 / 60)) - 1; s.scrollTop -= (3000 * gap) / 1000; }
		last = t;
		if (s.scrollTop <= 0) return resolve(Math.round((dropped * 100) / Math.max(frames + dropped, 1)));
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
			world.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: "sessions.session", workspace: world.team, name: title, input: {}, by: BY },
					ctx,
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
		await browser.evaluate("window.recordFrames()");
		await world.page.server.host.root(async (ctx) => {
			const probe = await ctx.get(TranscriptProbe, { session: deploy });
			// 50 deltas a second: the probe writes as fast as it can, so the bench paces the calls.
			// One growing answer: each call goes on from where the last one left the text.
			const chunk = 10;
			const at = Date.now();
			let shown = 0;
			for (let sent = 0; sent < DELTAS; sent += chunk) {
				const started = performance.now();
				const text = STREAMED.slice(0, Math.ceil(((sent + chunk) * STREAMED.length) / DELTAS));
				await probe.stream({ text, deltas: chunk, commit: false, at, from: shown }, ctx);
				shown = text.length;
				await sleepUntil(started + (chunk * 1000) / 50);
			}
			await probe.busy({ on: false }, ctx);
		}, context);
		const { frames, work } = await browser.evaluate<{ frames: number[]; work: number[] }>(
			"(window.stopFrames(), { frames: window.frameTimes, work: window.frameWork })",
		);
		results.time(`${name}: streaming at 50 deltas a second, the main thread's work per frame (p95)`, [
			percentile(work, 0.95),
		]);
		results.count(`${name}: streaming, long tasks over 50 ms`, [await browser.evaluate<number>("window.longTasks")]);
		results.time(`${name}: streaming, frame interval at the 95th percentile`, [percentile(intervals(frames), 0.95)]);

		await loadAll(browser);
		const dropped = await browser.evaluate<number>(SCROLL_TO_START);
		results.count(`${name}: scrolling end to start at 3,000 px/s, frames dropped (per 100)`, [dropped]);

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

/** Scrolls up until the conversation's start is loaded. */
async function loadAll(browser: Browser): Promise<void> {
	for (;;) {
		const edge = await browser.evaluate<string | null>(
			`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge ?? null`,
		);
		if (edge === "start") return;
		await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 0`);
		await browser.wait(`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`);
		await nextFrame(browser);
	}
}

/** Waits for the page's next frame. */
async function nextFrame(browser: Browser): Promise<void> {
	await browser.evaluate("new Promise((resolve) => requestAnimationFrame(() => resolve(true)))");
}

/** Waits until `at` (a `performance.now()` time): the deltas' pace. */
function sleepUntil(at: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, Math.max(at - performance.now(), 0)));
}

/** The intervals between frame times. */
function intervals(times: readonly number[]): number[] {
	return times.slice(1).map((time, i) => time - times[i]!);
}

/** The `share` percentile of `values` (0 for none). */
function percentile(values: readonly number[], share: number): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!;
}
