// The page's error collector (`src/web/page-errors.ts`), with mocked timers and no browser: an error keyed by kind,
// message and first frame, the same key again counted; new errors sent within a second, batched; counts at most every
// ten seconds; at most 20 new keys a minute, the rest counted as dropped; messages, stacks and component stacks cut;
// one error object taken once (a boundary's report of a render error React reported); nothing sent before the page
// connects; keys forgotten when the page takes a new script set; the browser's note about its ResizeObserver no error.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { PAGE_COMPONENTS_MAX, PAGE_FRAMES_MAX, PAGE_MESSAGE_MAX, type PageErrorsReport } from "../src/page-errors.ts";
import { COUNTS_MS, NEW_MS, NEW_PER_MINUTE, PageErrorCollector } from "../src/web/page-errors.ts";

let collector: PageErrorCollector;
let sent: PageErrorsReport[];

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
	collector = new PageErrorCollector();
	sent = [];
	collector.connect((report) => sent.push(report));
});

afterEach(() => mock.timers.reset());

/** An error thrown at `line` of acme's script, from a handler in the base. */
function thrown(message: string, line = 41): Error {
	const error = new TypeError(message);
	error.stack = [
		`TypeError: ${message}`,
		`    at Xc (https://pi.test/_chord/web/plugin/acme.1.js:${line}:22)`,
		"    at onClick (https://pi.test/_chord/web/base.2.js:1:900)",
	].join("\n");
	return error;
}

describe("sending", () => {
	it("sends a new error within a second, batched; the same key again is counted, later hits as counts", () => {
		collector.rejection(thrown("a"));
		collector.rejection(thrown("a"));
		collector.rejection(thrown("b"));
		mock.timers.tick(NEW_MS - 1);
		assert.equal(sent.length, 0);
		mock.timers.tick(1);
		assert.equal(sent.length, 1);
		assert.deepEqual(
			sent[0]!.errors.map(({ kind, message, count, frames }) => ({ kind, message, count, first: frames[0] })),
			[
				{
					kind: "rejection",
					message: "TypeError: a",
					count: 2,
					first: { fn: "Xc", url: "https://pi.test/_chord/web/plugin/acme.1.js", line: 41, column: 22 },
				},
				{
					kind: "rejection",
					message: "TypeError: b",
					count: 1,
					first: { fn: "Xc", url: "https://pi.test/_chord/web/plugin/acme.1.js", line: 41, column: 22 },
				},
			],
		);
		collector.rejection(thrown("a"));
		collector.rejection(thrown("a"));
		mock.timers.tick(COUNTS_MS - NEW_MS - 1);
		assert.equal(sent.length, 1, "counts wait ten seconds from the last report");
		mock.timers.tick(NEW_MS + 1);
		assert.equal(sent.length, 2);
		assert.deepEqual(sent[1]!.errors, []);
		assert.deepEqual(
			sent[1]!.counts.map(({ message, count, frame }) => ({ message, count, line: frame?.line })),
			[{ message: "TypeError: a", count: 2, line: 41 }],
		);
		assert.equal(sent[1]!.page, sent[0]!.page);
	});

	it("waits for the page to connect", () => {
		const waiting = new PageErrorCollector();
		const later: PageErrorsReport[] = [];
		waiting.rejection(thrown("early"));
		mock.timers.tick(COUNTS_MS);
		waiting.connect((report) => later.push(report));
		mock.timers.tick(NEW_MS);
		assert.deepEqual(
			later.map(({ errors }) => errors.map(({ message }) => message)),
			[["TypeError: early"]],
		);
	});
});

describe("the browser's own events", () => {
	/** An `error` event with no error object, as the browser fires for what no code threw. */
	const event = (message: string) =>
		({ error: null, message, filename: "https://pi.test/w/a", lineno: 0, colno: 0 }) as unknown as ErrorEvent;

	it("sends nothing for its note that sizes changed while sizes were told, and sends any other", () => {
		collector.uncaught(event("ResizeObserver loop completed with undelivered notifications."));
		mock.timers.tick(COUNTS_MS);
		assert.equal(sent.length, 0);
		collector.uncaught(event("Script error."));
		// Code that throws the same words is an error like any.
		const error = new Error("ResizeObserver loop completed with undelivered notifications.");
		collector.uncaught({ ...event(error.message), error } as unknown as ErrorEvent);
		mock.timers.tick(NEW_MS);
		assert.deepEqual(
			sent.flatMap(({ errors }) => errors.map(({ message }) => message)),
			["Script error.", "Error: ResizeObserver loop completed with undelivered notifications."],
		);
	});
});

describe("bounds", () => {
	it("sends at most 20 new keys a minute, the rest counted as dropped; the next minute new keys go again", () => {
		for (let index = 0; index <= NEW_PER_MINUTE; index++) collector.rejection(thrown(`e${index}`));
		mock.timers.tick(NEW_MS);
		assert.equal(sent[0]!.errors.length, NEW_PER_MINUTE);
		assert.equal(sent[0]!.dropped, 1);
		mock.timers.tick(60_000);
		collector.rejection(thrown("next minute"));
		mock.timers.tick(NEW_MS);
		assert.deepEqual(
			sent.at(-1)!.errors.map(({ message }) => message),
			["TypeError: next minute"],
		);
	});

	it("cuts a message, a stack and a component stack", () => {
		const error = new Error("x".repeat(PAGE_MESSAGE_MAX));
		error.stack = Array.from({ length: 30 }, (_, line) => `    at f (https://pi.test/a.js:${line + 1}:1)`).join("\n");
		const components = Array.from(
			{ length: 30 },
			(_, line) => `\n    at C (https://pi.test/a.js:${line + 1}:1)`,
		).join("");
		collector.render(error, components);
		mock.timers.tick(NEW_MS);
		const [sentError] = sent[0]!.errors;
		assert.equal(sentError!.message.length, PAGE_MESSAGE_MAX);
		assert.equal(sentError!.frames.length, PAGE_FRAMES_MAX);
		assert.equal(sentError!.frames[0]!.line, 1, "the innermost frames");
		assert.equal(sentError!.components.length, PAGE_COMPONENTS_MAX);
	});
});

describe("keys", () => {
	it("take one error object once: a boundary's report of a render error React reported", () => {
		const error = thrown("render");
		collector.render(error, "\n    at Xc (https://pi.test/_chord/web/plugin/acme.1.js:40:3)\n    at div");
		collector.reported("chrome: the page's view failed", error);
		collector.reported("acme: a load failed", thrown("other"));
		mock.timers.tick(NEW_MS);
		assert.deepEqual(
			sent[0]!.errors.map(({ kind, message, components }) => ({ kind, message, components: components.length })),
			[
				{ kind: "render", message: "TypeError: render", components: 1 },
				{ kind: "reported", message: "acme: a load failed: TypeError: other", components: 0 },
			],
		);
	});

	it("are forgotten when the page takes a new script set: the same error after it is new", () => {
		collector.rejection(thrown("a"));
		mock.timers.tick(NEW_MS);
		collector.scriptsChanged();
		collector.rejection(thrown("a"));
		mock.timers.tick(NEW_MS);
		assert.deepEqual(
			sent.map(({ errors, counts }) => ({ errors: errors.length, counts: counts.length })),
			[
				{ errors: 1, counts: 0 },
				{ errors: 1, counts: 0 },
			],
		);
	});

	it("name an uncaught error another origin's script hides by where it was", () => {
		collector.uncaught({
			error: null,
			message: "Script error.",
			filename: "https://elsewhere.test/x.js",
			lineno: 3,
			colno: 4,
		} as ErrorEvent);
		mock.timers.tick(NEW_MS);
		assert.deepEqual(sent[0]!.errors, [
			{
				kind: "uncaught",
				message: "Script error.",
				frames: [{ fn: "", url: "https://elsewhere.test/x.js", line: 3, column: 4 }],
				components: [],
				count: 1,
			},
		]);
	});
});
