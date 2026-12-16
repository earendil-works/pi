// A long run watched live on a phone (ERNDL-1850): steps in one turn, each thinking before its call, some writing a
// few words first, some calls with large outputs, the run ending in an answer, below a long conversation. While the run
// goes on, the end holds only the room its rows gave back; once it is over, the list is as tall as its rows: no blank
// area below the last one (seen live: a screen-high one that stayed until a reload).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type Reference,
	type SessionId,
	sessionOf,
} from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { frames } from "../../../test/transcript-page.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Step `step`'s thought, `lines` lines. */
const thought = (step: number, lines: number) =>
	Array.from({ length: lines }, (_, i) => `Step ${step}, line ${i}: the build output says the theme moved.`).join(
		"\n",
	);

/** A command's output of `lines` lines of `width` characters. */
const output = (lines: number, width: number) =>
	Array.from({ length: lines }, (_, i) => `${i}: ${"x".repeat(width)}`).join("\n");

/** The run's final answer: a few paragraphs. */
const ANSWER = Array.from(
	{ length: 6 },
	(_, i) => `Paragraph ${i}: the build failed because the theme moved, and two scripts still imported it.`,
).join("\n\n");

/**
 * Records, each frame, the end's held room as laid out (`window.rooms`) and the run's thought below its line
 * (`window.thoughts`): the one row of the run that gets shorter.
 */
const ROOMS = `(() => {
	window.rooms = [];
	window.thoughts = [];
	const frame = () => {
		requestAnimationFrame(frame);
		const room = document.querySelector("[data-transcript-room]");
		if (room === null) return;
		window.rooms.push(room.offsetHeight);
		window.thoughts.push(document.querySelector("[data-transcript-thought]")?.offsetHeight ?? 0);
	};
	requestAnimationFrame(frame);
})()`;

/**
 * Holds the messages the page's links receive while `window.inbound.holding`, and while any is held, in order.
 * `window.drip()` delivers them one per frame until the list's `ResizeObserver` callback writes the end's held room (from
 * none to some), then every one still held right after the list's callback, in that delivery: as messages that arrive
 * before the list's redraw renders do.
 */
const INBOUND = `(() => {
	window.inbound = { holding: false, held: [], armed: false, raced: false };
	const delivered = new WeakSet();
	const Native = window.WebSocket;
	window.WebSocket = class extends Native {
		constructor(...args) {
			super(...args);
			this.addEventListener("message", (event) => {
				if (delivered.has(event) || (!window.inbound.holding && window.inbound.held.length === 0)) return;
				event.stopImmediatePropagation();
				window.inbound.held.push([this, event.data]);
			});
		}
	};
	const deliver = () => {
		const [socket, data] = window.inbound.held.shift();
		const event = new MessageEvent("message", { data });
		delivered.add(event);
		socket.dispatchEvent(event);
	};
	window.drip = () => {
		window.inbound.holding = false;
		window.inbound.armed = true;
		const next = () => {
			if (!window.inbound.armed) return;
			if (window.inbound.held.length > 0) deliver();
			requestAnimationFrame(() => setTimeout(next, 0));
		};
		next();
	};
	const Observer = window.ResizeObserver;
	window.ResizeObserver = class extends Observer {
		constructor(callback) {
			super((entries, observer) => {
				const room = document.querySelector("[data-transcript-room]");
				const before = room === null ? "" : room.style.height;
				callback(entries, observer);
				if (!window.inbound.armed || room === null || room.style.height === before || Number.parseFloat(before || "0") !== 0) return;
				window.inbound.armed = false;
				window.inbound.raced = true;
				while (window.inbound.held.length > 0) deliver();
			});
		}
	};
})()`;

/**
 * The list below its last row once the run is over: the blank between it and the scroller's end, the bottom spacer,
 * the end's held room (the height it is set to, which a closing room moves to), and whether at the end.
 */
type Below = { readonly gap: number; readonly spacer: number; readonly room: string; readonly atEnd: boolean };

const BELOW = `(() => {
	const s = document.querySelector("[data-transcript-scroller]");
	const last = [...s.querySelectorAll("[data-row-key]")].at(-1);
	const top = s.getBoundingClientRect().top - s.scrollTop;
	return {
		gap: Math.round(s.scrollHeight - (last.getBoundingClientRect().bottom - top)),
		spacer: document.querySelector('[data-transcript-spacer="bottom"]').offsetHeight,
		room: document.querySelector("[data-transcript-room]").style.height,
		atEnd: s.scrollHeight - s.clientHeight - s.scrollTop <= 4,
	};
})()`;

describe("a long run on a phone", { skip: BROWSER_SKIP }, () => {
	let w: PageWorld;
	let session: SessionId;
	const writer = <T>(fn: (probe: Reference<typeof TranscriptProbe>) => Promise<T>) =>
		w.page.server.host.root(async (ctx) => fn(await ctx.get(TranscriptProbe, { session })), context);
	before(async () => {
		w = await pageWorld({ plugins: [PROBE], viewport: PHONE, colorScheme: "light" });
		for (const source of [ROOMS, INBOUND])
			await w.page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source });
	});
	after(async () => {
		if (w === undefined) return;
		try {
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	/** The page's person, as the probe's inputs name it. */
	const reader = () => ({ kind: "person" as const, person: w.page.as.person, name: w.page.as.name });

	/** Opens a new session `name` of `count` entries and a message: the reader at its end, its earlier rows unseen. */
	async function open(name: string, count: number): Promise<void> {
		session = sessionOf(
			await w.store((store, ctx) =>
				store.makeWorkspace(
					{
						kind: SessionWorkspace.name,
						workspace: w.team,
						name,
						input: {},
						by: { kind: "plugin", plugin: ids.plugin("test.maker") },
					},
					ctx,
				),
			),
		);
		await writer((probe) => probe.seed({ from: reader(), count }, context));
		await writer((probe) => probe.say({ from: reader(), text: "fix the build" }, context));
		await w.page.open(`/probe?session=${session}`);
		await w.shows("[data-transcript-scroller] [data-row-key]");
	}

	/** A step of the run, as Durable writes it: its answer streams (`thinking`, then `text`), is committed with its call, and the call's `result` comes. */
	async function step(at: EpochMs, thinking: string, text: string, result: string): Promise<void> {
		await writer((probe) =>
			probe.stream({ text, thinking, deltas: 4, every: 30, commit: false, startedAt: at }, context),
		);
		const call = await writer((probe) =>
			probe.slot(
				{ tool: "bash", what: "make", status: "running", output: "", thinking, text, startedAt: at },
				context,
			),
		);
		await frames(w.page.browser, 2);
		await writer((probe) => probe.settle({ toolCall: call, result, goesOn: true }, context));
		await frames(w.page.browser, 2);
	}

	/** Waits until the run is over for the reader (its answer written in) and the end's room closed; what lies below. */
	async function over(): Promise<Below> {
		await w.page.browser.wait(`document.body.textContent.includes("Paragraph 5")`);
		await w.page.browser.wait(`document.querySelector("[data-revealing]") === null`);
		await w.page.browser.wait(`document.querySelector("[data-transcript-room]").dataset.closing !== undefined`);
		await w.page.browser.wait(`document.querySelector("[data-transcript-room]").getAnimations().length === 0`);
		await frames(w.page.browser, 4);
		return w.page.browser.evaluate<Below>(BELOW);
	}

	/** Asserts no blank below the last row: none held, no spacer, the scroller ending at the row (its padding aside). */
	function noBlank(below: Below): void {
		assert.ok(
			below.gap <= 8 && below.spacer === 0 && Number.parseFloat(below.room || "0") === 0,
			`blank below the last row: ${JSON.stringify(below)}`,
		);
		assert.equal(below.atEnd, true);
	}

	// The rows above the viewport were never drawn: estimated. The steps' rows measured meanwhile teach the estimator,
	// whose next layout estimates those rows anew; the end holds only what drawn rows gave back (the thought below the
	// run's line growing and shrinking), never what an estimate gave.
	it("holds no more room during a long run than its rows gave back, and none once it is over", async () => {
		await open("Long run", 300);
		await w.page.browser.evaluate("(window.rooms = [], window.thoughts = [], true)");
		const outputs = new Map([
			[3, output(400, 40)],
			[7, output(2, 10_000)],
		]);
		for (let n = 0; n < 15; n++) {
			const text = n % 2 === 0 ? `Step ${n}: ${"I will look at the build script next. ".repeat(1 + (n % 3))}` : "";
			await step(ids.epochMs(Date.now()), thought(n, n % 4 === 0 ? 12 : 3), text, outputs.get(n) ?? output(5, 30));
		}
		await writer((probe) => probe.stream({ text: ANSWER, deltas: 10, every: 30 }, context));
		const below = await over();
		const rooms = await w.page.browser.evaluate<number[]>("window.rooms");
		const thoughts = await w.page.browser.evaluate<number[]>("window.thoughts");
		const most = Math.max(...rooms);
		const gave = Math.max(...thoughts);
		assert.ok(most <= gave, `the end held ${most} px; the rows gave back ${gave} px at most`);
		noBlank(below);
	});

	// The shapes of the run seen live: forty steps, words before every third; a call whose result shows in place running
	// beside the steps for a while (as a subagent's does), then done; the run ending in a script that made calls.
	it("leaves no blank area after a run with a call shown in place beside it and a script at its end", async () => {
		await open("Shapes", 300);
		let beside: string | undefined;
		for (let n = 0; n < 40; n++) {
			if (n === 10)
				beside = await writer((probe) =>
					probe.slot({ tool: "probe_tool", what: "in place", status: "running", output: "working" }, context),
				);
			if (n === 16 && beside !== undefined) {
				const call = beside;
				await writer((probe) => probe.settle({ toolCall: call, result: output(3, 20), goesOn: true }, context));
			}
			const text = n % 3 === 0 ? `Step ${n}: ${"Next the theme import. ".repeat(1 + (n % 4))}` : "";
			await step(ids.epochMs(Date.now()), thought(n, n % 5 === 0 ? 12 : 2), text, output(n % 7 === 0 ? 400 : 5, 30));
		}
		await writer((probe) =>
			probe.script(
				{
					code: "// Checks the build.\nawait tools.bash({ command: 'make' });",
					calls: [
						{ name: "bash", args: "make", status: "ok" },
						{ name: "read", args: "build.log", status: "ok" },
					],
				},
				context,
			),
		);
		await writer((probe) => probe.stream({ text: ANSWER, deltas: 10, every: 30 }, context));
		noBlank(await over());
	});

	// Seen live: a subagent's run with a steer queued showed the steer at the top and the rest of the screen blank. A call's
	// output shown in place while it ran (a screen and more) folded to a few lines, and the end held all of that room for
	// the rest of the turn. The room is at most a quarter of the viewport.
	it("holds at most a quarter of the viewport when a call's output shown in place folds", async () => {
		await open("Folded", 60);
		const beside = await writer((probe) =>
			probe.slot({ tool: "probe_tool", what: "in place", status: "running", output: output(60, 40) }, context),
		);
		await frames(w.page.browser, 4);
		await w.page.browser.evaluate("(window.rooms = [], window.thoughts = [], true)");
		for (let n = 0; n < 6; n++) {
			if (n === 2)
				await writer((probe) => probe.queue({ text: "Also check the scripts.", from: reader() }, context));
			await step(ids.epochMs(Date.now()), thought(n, 2), "", output(5, 30));
		}
		await writer((probe) => probe.settle({ toolCall: beside, result: output(3, 20), goesOn: true }, context));
		await frames(w.page.browser, 6);
		const client = await w.page.browser.evaluate<number>(
			`document.querySelector("[data-transcript-scroller]").clientHeight`,
		);
		const most = Math.max(...(await w.page.browser.evaluate<number[]>("window.rooms")));
		assert.ok(most <= client / 4 + 1, `the end held ${most} px below the rows, the viewport ${client} px`);
	});

	// A row got shorter while the run went on (the list's observer set the end's room in the DOM, and asked for a redraw),
	// and the next messages (the answer, the run's end) arrived before that redraw rendered: their render left the room as
	// React last drew it, which was none, and the DOM's room stayed (until a reload).
	it("closes the end's room when the run's end arrives right after a row shrank", async () => {
		await open("Race", 60);
		const at = ids.epochMs(Date.now());
		const long = thought(0, 12);
		await step(at, long, "", output(5, 30));
		await w.page.browser.wait(
			`document.querySelector("[data-transcript-thought]")?.textContent.includes("line 11") === true`,
		);
		await w.page.browser.wait(`document.querySelector("[data-revealing]") === null`);
		await frames(w.page.browser, 4);
		// Held back: a shorter thought (the line shrinks), then the answer and the run's end.
		await w.page.browser.evaluate("(window.inbound.holding = true)");
		await writer((probe) =>
			probe.stream(
				{ text: "", thinking: "Short now.", deltas: 1, commit: false, startedAt: ids.epochMs(at + 1) },
				context,
			),
		);
		await writer((probe) => probe.stream({ text: ANSWER, deltas: 1, startedAt: ids.epochMs(at + 2) }, context));
		// Every message of those writes is held: the count stays over ten frames.
		const count = () => w.page.browser.evaluate<number>("window.inbound.held.length");
		for (let before = -1, now = await count(); now !== before; before = now, now = await count())
			await frames(w.page.browser, 10);
		await w.page.browser.evaluate("(window.drip(), true)");
		const below = await over();
		assert.equal(await w.page.browser.evaluate<boolean>("window.inbound.raced"), true, "the end came right after");
		noBlank(below);
	});
});
