// The widget view (`widget-view.tsx`, `widget-frame.tsx`) and the make form (`widget-make.tsx`) on page stand-ins: a version whose frame address is refused shows
// the refusal's words in the frame's place, at once and after a version that loaded (never the loading placeholder for
// good, nor the version before under this version's label); a return to a version shown before waits for its own new
// one-time address, never the one already used; a value holding one of the frame's changes, come before the change's
// answer, reaches the frame after `changed`, and another person's value waits only for the changes sent before it came
// (a frame changing all the time still sees it), never for a frame loaded before; a live value set before the frame's report succeeded goes once it did,
// and never from a frame loaded since. The
// frame in a browser: `widget-view.test.ts`. Run with
// `node --conditions=source --import @earendil-works/pi-roam/v1/testing/page --test
// plugins/html-widgets/test/widget-view.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { WidgetFrame, WidgetKind } from "../contract.ts";
import { BRIDGE_CHANNEL } from "../own.ts";
import { WidgetMake } from "../widget-make.tsx";
import { WidgetScreen } from "../widget-view.tsx";

let page: PageStandIns | undefined;
afterEach(async () => {
	taken = undefined;
	await page?.close(context);
});

/** The widget's newest version: 2, no errors reported, its state `{}` at 0, nobody else there. */
const DATA = {
	newest: { version: 2 },
	errors: { version: 2, errors: [] },
	widgetState: { value: {}, revision: 0 },
	present: [],
};

/** Read whose version 1 has a frame address and version 2 is refused once `refusal` lets it answer. */
function readOf(refusal: Promise<void>) {
	return {
		frame: async ({ version }: { readonly version: number }) => {
			if (version === 1) return { version, url: "about:blank#v1" };
			await refusal;
			throw new Error("version 2 refused");
		},
		report: async () => null,
	};
}

/** What a stand-in Read gives the view: a version's frame address, a report it takes, a change of the state. */
type ReadStandIn = {
	readonly frame: (args: { readonly version: number }) => Promise<{ version: number; url: string }>;
	readonly report: (args: { version: number; errors: { text: string }[] }) => Promise<null>;
	readonly changeState?: (args: { ops: unknown[] }) => Promise<{ revision: number }>;
};

/** The revision of the state whose effects the view ran last: only then has the frame's bridge taken it (`took`). */
let taken: number | undefined;

/** Resolves once the view took the state of `revision`: a change its frame sends from then on comes after it. */
const took = (revision: number) => waitFor(() => assert.equal(taken, revision));

/**
 * The view at `version`, over a held widget whose Read is `read` and whose state is `state` (the view's props as a host
 * gives them, cast once).
 */
function View({
	version,
	read,
	state = DATA.widgetState,
}: {
	readonly version: "newest" | number;
	readonly read: ReadStandIn;
	readonly state?: { readonly value: Record<string, unknown>; readonly revision: number };
}) {
	const props = {
		// Where the widget is seen from: its frame's hold names them.
		workspace: ids.workspace("w1"),
		thing: ids.thing("pg1", WidgetKind),
		held: { data: { ...DATA, widgetState: state }, can: { read } },
		route: { value: version, go: () => {}, replace: () => {} },
	} as unknown as Parameters<typeof WidgetScreen>[0];
	// After the frame's own: a component's effects run after those of the ones in it.
	useEffect(() => {
		taken = state.revision;
	}, [state]);
	return <WidgetScreen {...props} />;
}

/** What the frame's place shows: the version in the bar, the frame's version, a loading placeholder, an error line. */
function frameState() {
	return {
		label: document.querySelector("[data-html-widgets-version]")?.getAttribute("data-html-widgets-version"),
		frame: document.querySelector("[data-html-widgets-frame]")?.getAttribute("data-html-widgets-frame") ?? null,
		src: document.querySelector("[data-html-widgets-frame]")?.getAttribute("src") ?? null,
		loading: document.querySelector("[data-html-widgets-loading]") !== null,
		error: document.querySelector("[data-error-line]")?.textContent ?? null,
	};
}

describe("the widget view's frame", () => {
	// Astra, final round: a refused address left the placeholder for good, or the version before under this label.
	it("shows a refused first address's words in the frame's place", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		page.render(<View read={readOf(Promise.resolve())} version="newest" />);
		await waitFor(() => assert.match(frameState().error ?? "", /version 2 refused/, "the refusal's words"));
		const state = frameState();
		assert.equal(state.label, "2");
		assert.equal(state.frame, null, "no frame");
		assert.equal(state.loading, false, "not loading for good");
		assert.deepEqual(page.errors, []);
	});

	it("shows a refused address's words after a version that loaded, not that version's frame", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const refusal = Promise.withResolvers<void>();
		const read = readOf(refusal.promise);
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.equal(frameState().frame, "1", "version 1 framed"));
		page.render(<View read={read} version="newest" />);
		// While version 2's address is out: its placeholder, version 1's frame gone.
		await waitFor(() => assert.equal(frameState().frame, null, "no frame of version 1 under version 2's label"));
		assert.equal(frameState().loading, true, "version 2's placeholder while its address is out");
		refusal.resolve();
		await waitFor(() => assert.match(frameState().error ?? "", /version 2 refused/, "the refusal's words"));
		const state = frameState();
		assert.equal(state.label, "2");
		assert.equal(state.frame, null, "no frame of version 1 under version 2's label");
		assert.deepEqual(page.errors, []);
	});

	// Astra, final round's recheck: back to version 1 while version 2's address was out drew version 1's first address
	// again, a one-time address already used.
	it("waits for a new address on a return to a version shown before, never the one already used", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const two = Promise.withResolvers<{ version: number; url: string }>();
		const again = Promise.withResolvers<{ version: number; url: string }>();
		// Version 1's first address until it was framed (asked twice at the mount: StrictMode's replay), then a new one.
		let framed = false;
		let askedAgain = 0;
		const read = {
			frame: ({ version }: { readonly version: number }) => {
				if (version === 2) return two.promise;
				if (!framed) return Promise.resolve({ version, url: "about:blank#first" });
				askedAgain++;
				return again.promise;
			},
			report: async () => null,
		};
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.equal(frameState().src, "about:blank#first", "version 1 framed"));
		framed = true;
		page.render(<View read={read} version="newest" />);
		await waitFor(() => assert.equal(frameState().loading, true, "version 2's placeholder"));
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.equal(askedAgain, 1, "version 1's address asked again"));
		assert.equal(frameState().src, null, "not version 1's address already used");
		assert.equal(frameState().loading, true, "version 1's placeholder while its new address is out");
		two.resolve({ version: 2, url: "about:blank#late" });
		again.resolve({ version: 1, url: "about:blank#again" });
		await waitFor(() => assert.equal(frameState().src, "about:blank#again", "version 1's new address"));
		assert.deepEqual(page.errors, []);
	});

	it("asks a new address when the frame loads a second time (its pane moved, the widget reloaded itself)", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		let asked = 0;
		const read = {
			frame: async ({ version }: { readonly version: number }) => {
				asked++;
				return { version, url: `about:blank#${asked}` };
			},
			report: async () => null,
		};
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.ok(frameState().src !== null, "framed"));
		const first = frameState().src;
		const frame = () => document.querySelector("iframe[data-html-widgets-frame]")!;
		frame().dispatchEvent(new window.Event("load"));
		frame().dispatchEvent(new window.Event("load"));
		await waitFor(() => assert.notEqual(frameState().src, first, "a new address for the load again"));
		assert.deepEqual(page.errors, []);
	});

	it("reports what a frame hit when the version shown changes before its batch went", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const reports: { version: number; texts: string[] }[] = [];
		const read = {
			frame: async ({ version }: { readonly version: number }) => ({ version, url: `about:blank#v${version}` }),
			report: async ({ version, errors }: { version: number; errors: { text: string }[] }) => {
				reports.push({ version, texts: errors.map(({ text }) => text) });
				return null;
			},
		};
		// The bridge's listener attaches in an effect after the frame shows: counted as it attaches.
		let listening = 0;
		const listen = window.addEventListener.bind(window);
		window.addEventListener = ((type: string, ...rest: [EventListener, AddEventListenerOptions?]) => {
			if (type === "message") listening++;
			listen(type, ...rest);
		}) as typeof window.addEventListener;
		try {
			page.render(<View read={read} version={1} />);
			await waitFor(() => assert.ok(frameState().frame === "1" && listening > 0, "framed and listening"));
		} finally {
			window.addEventListener = listen;
		}
		const frame = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
		const hit = new window.MessageEvent("message", {
			data: { channel: BRIDGE_CHANNEL, kind: "error", source: "uncaught", text: "drawChart is not defined" },
		});
		Object.defineProperty(hit, "source", { value: frame.contentWindow });
		window.dispatchEvent(hit);
		// At once, well before the batch's second: the version before's errors still go.
		page.render(<View read={read} version="newest" />);
		await waitFor(() => assert.deepEqual(reports, [{ version: 1, texts: ["drawChart is not defined"] }]));
		assert.deepEqual(page.errors, []);
	});
});

describe("the widget's state in its frame", () => {
	// Astra, review round 3: Chord delivers the value holding a change before the change's answer, so the frame replayed
	// its change onto a value already holding it, showing an append twice.
	it("reaches the frame after `changed` when the value holding the frame's change comes before its answer", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const answer = Promise.withResolvers<{ revision: number }>();
		const read: ReadStandIn = {
			frame: async ({ version }) => ({ version, url: `about:blank#v${version}` }),
			report: async () => null,
			changeState: () => answer.promise,
		};
		const listening = countListeners();
		try {
			page.render(<View read={read} state={{ value: { list: [] }, revision: 1 }} version={1} />);
			await waitFor(() => assert.ok(frameState().frame === "1" && listening.count > 0, "framed and listening"));
		} finally {
			listening.stop();
		}
		const frame = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
		const into: { kind: string; revision?: number }[] = [];
		frame.contentWindow!.postMessage = ((message: { kind: string; revision?: number }) => {
			into.push(message);
		}) as Window["postMessage"];
		fromFrame(frame, { kind: "ready" });
		await waitFor(() =>
			assert.ok(
				into.some(({ kind }) => kind === "state"),
				"the state once it listens",
			),
		);
		into.length = 0;
		fromFrame(frame, { kind: "change", id: "1", ops: [["p", ["list"], 0, 0, ["a"]]] });
		// The value holding the change first, then the change's answer.
		page.render(<View read={read} state={{ value: { list: ["a"] }, revision: 2 }} version={1} />);
		await took(2);
		assert.deepEqual(into, [], "held while the change is out");
		answer.resolve({ revision: 2 });
		await waitFor(() => assert.equal(into.length, 2));
		assert.deepEqual(
			into.map(({ kind, revision }) => [kind, revision]),
			[
				["changed", 2],
				["state", 2],
			],
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("the widget's state while its frame keeps changing", () => {
	// Astra, review round 3 recheck: values waited until no change was out, so a frame changing all the time (a slider)
	// never saw another person's.
	it("posts another person's value once the changes sent before it are answered, though later ones are out", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const answers: PromiseWithResolvers<{ revision: number }>[] = [];
		const read: ReadStandIn = {
			frame: async ({ version }) => ({ version, url: `about:blank#v${version}` }),
			report: async () => null,
			changeState: () => {
				const answer = Promise.withResolvers<{ revision: number }>();
				answers.push(answer);
				return answer.promise;
			},
		};
		const listening = countListeners();
		try {
			page.render(<View read={read} state={{ value: { n: 0 }, revision: 1 }} version={1} />);
			await waitFor(() => assert.ok(frameState().frame === "1" && listening.count > 0, "framed and listening"));
		} finally {
			listening.stop();
		}
		const frame = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
		const into: { kind: string; id?: string; revision?: number }[] = [];
		frame.contentWindow!.postMessage = ((message: { kind: string; id?: string; revision?: number }) => {
			into.push(message);
		}) as Window["postMessage"];
		fromFrame(frame, { kind: "ready" });
		await waitFor(() =>
			assert.ok(
				into.some(({ kind }) => kind === "state"),
				"the state once it listens",
			),
		);
		into.length = 0;
		const shown = () =>
			into.map(({ kind, id, revision }) => (kind === "changed" ? `changed ${id}` : `state ${revision}`));
		// Change 1 out; another person's value (revision 2) comes; change 2 goes out after it.
		fromFrame(frame, { kind: "change", id: "1", ops: [["s", ["n"], 1]] });
		await waitFor(() => assert.equal(answers.length, 1));
		page.render(<View read={read} state={{ value: { n: 0, theirs: 1 }, revision: 2 }} version={1} />);
		await took(2);
		fromFrame(frame, { kind: "change", id: "2", ops: [["s", ["n"], 2]] });
		await waitFor(() => assert.equal(answers.length, 2));
		assert.deepEqual(shown(), [], "held for change 1");
		answers[0]!.resolve({ revision: 3 });
		await waitFor(() => assert.deepEqual(shown(), ["changed 1", "state 2"], "change 2 still out: the value goes"));
		// The value holding change 2 comes while change 3 goes out: it waits for change 2 alone.
		page.render(<View read={read} state={{ value: { n: 2, theirs: 1 }, revision: 4 }} version={1} />);
		await took(4);
		fromFrame(frame, { kind: "change", id: "3", ops: [["s", ["n"], 3]] });
		await waitFor(() => assert.equal(answers.length, 3));
		answers[1]!.resolve({ revision: 4 });
		await waitFor(() => assert.deepEqual(shown(), ["changed 1", "state 2", "changed 2", "state 4"]));
		answers[2]!.resolve({ revision: 5 });
		await waitFor(() => assert.deepEqual(shown().at(-1), "changed 3"));
		assert.deepEqual(page.errors, []);
	});
});

describe("the widget's state in a frame loaded since", () => {
	// Astra, final recheck: the held values were the view's, so a frame loaded since waited for its predecessor's answers.
	it("goes into the new frame at once, while the frame before's change is still out", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const answer = Promise.withResolvers<{ revision: number }>();
		const read: ReadStandIn = {
			frame: async ({ version }) => ({ version, url: `about:blank#v${version}` }),
			report: async () => null,
			changeState: () => answer.promise,
		};
		const listening = countListeners();
		try {
			page.render(<View read={read} state={{ value: { n: 0 }, revision: 1 }} version={1} />);
			await waitFor(() => assert.ok(frameState().frame === "1" && listening.count > 0, "framed and listening"));
		} finally {
			listening.stop();
		}
		const first = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
		first.contentWindow!.postMessage = (() => {}) as Window["postMessage"];
		fromFrame(first, { kind: "ready" });
		fromFrame(first, { kind: "change", id: "1", ops: [["s", ["n"], 1]] });
		await new Promise((frame) => requestAnimationFrame(frame));
		const again = countListeners();
		try {
			page.render(<View read={read} state={{ value: { n: 0 }, revision: 1 }} version="newest" />);
			await waitFor(() =>
				assert.ok(frameState().frame === "2" && again.count > 0, "version 2 framed and listening"),
			);
		} finally {
			again.stop();
		}
		const second = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
		const into: { kind: string }[] = [];
		second.contentWindow!.postMessage = ((message: { kind: string }) => {
			into.push(message);
		}) as Window["postMessage"];
		try {
			fromFrame(second, { kind: "ready" });
			await waitFor(() =>
				assert.ok(
					into.some(({ kind }) => kind === "state"),
					"its state at once",
				),
			);
		} finally {
			// Answered at last: the page closes with no call out.
			answer.resolve({ revision: 2 });
		}
		assert.deepEqual(page.errors, []);
	});
});

describe("a frame's live value", () => {
	// Astra, review round 3: a value set before the first report claimed the frame (or after a report anew) was dropped
	// and never sent again.
	it("set before a report of the frame succeeded goes once one did, and at once after that", async () => {
		const presents: string[] = [];
		let seen = 0;
		page = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [
					{
						serve: (host, calls) =>
							host.serve(
								WidgetFrame,
								(params) => ({
									asks: constant([]),
									seen: (args, ctx) =>
										calls.answer({ contract: WidgetFrame.name, params, method: "seen", args }, ctx),
									answer: async () => null,
									closed: async () => null,
									present: async ({ json }) => {
										presents.push(json);
										return null;
									},
								}),
								{ admit: () => constant(allow({})) },
							),
					},
				],
				// The first report fails (the server not there yet), the next ones are taken.
				answers: ({ method }) => {
					if (method !== "seen") return undefined;
					seen += 1;
					if (seen === 1) throw new Error("html-widgets: not yet");
					return null;
				},
			},
			context,
		);
		// jsdom has no `checkVisibility`: every element is in view.
		const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "checkVisibility");
		Object.defineProperty(HTMLElement.prototype, "checkVisibility", { value: () => true, configurable: true });
		try {
			const read: ReadStandIn = {
				frame: async ({ version }) => ({ version, url: `about:blank#v${version}` }),
				report: async () => null,
			};
			const listening = countListeners();
			try {
				page.render(<View read={read} version={1} />);
				await waitFor(() => assert.ok(frameState().frame === "1" && listening.count > 0, "framed and listening"));
			} finally {
				listening.stop();
			}
			const frame = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
			await waitFor(() => assert.equal(seen, 1, "its first report, refused"));
			fromFrame(frame, { kind: "presence-set", json: '{"cursor":1}' });
			await new Promise((frame) => requestAnimationFrame(frame));
			assert.deepEqual(presents, [], "nothing before a report claimed the frame");
			// A change of what the frame says reports it again: taken, so the value set before goes.
			document.dispatchEvent(new window.Event("visibilitychange"));
			await waitFor(() => assert.deepEqual(presents, ['{"cursor":1}']));
			fromFrame(frame, { kind: "presence-set", json: '{"cursor":2}' });
			await waitFor(() => assert.deepEqual(presents, ['{"cursor":1}', '{"cursor":2}'], "at once once claimed"));
			assert.deepEqual(page.errors, []);
		} finally {
			if (own === undefined) Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
			else Object.defineProperty(HTMLElement.prototype, "checkVisibility", own);
		}
	});
});

describe("a frame's live value across frames", () => {
	// Astra, review round 3 recheck: the kept value outlived its frame, and version 2's new frame sent version 1's cursor.
	it("is the frame's own: a frame loaded for another version sends none of the one before", async () => {
		const presents: { frame: string; json: string }[] = [];
		const reports: string[] = [];
		page = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [
					{
						serve: (host) =>
							host.serve(
								WidgetFrame,
								(params) => ({
									asks: constant([]),
									seen: async () => {
										reports.push(params.frame);
										return null;
									},
									answer: async () => null,
									closed: async () => null,
									present: async ({ json }) => {
										presents.push({ frame: params.frame, json });
										return null;
									},
								}),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "checkVisibility");
		Object.defineProperty(HTMLElement.prototype, "checkVisibility", { value: () => true, configurable: true });
		try {
			const read: ReadStandIn = {
				frame: async ({ version }) => ({ version, url: `about:blank#v${version}` }),
				report: async () => null,
			};
			const listening = countListeners();
			try {
				page.render(<View read={read} version={1} />);
				await waitFor(() => assert.ok(frameState().frame === "1" && listening.count > 0, "framed and listening"));
			} finally {
				listening.stop();
			}
			await waitFor(() => assert.equal(reports.length, 1, "version 1's frame reported"));
			const first = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
			fromFrame(first, { kind: "presence-set", json: '{"cursor":1}' });
			await waitFor(() => assert.deepEqual(presents, [{ frame: reports[0], json: '{"cursor":1}' }]));
			page.render(<View read={read} version="newest" />);
			await waitFor(() => assert.equal(frameState().frame, "2", "version 2 framed"));
			await waitFor(() =>
				assert.ok(
					reports.some((frame) => frame !== reports[0]),
					"version 2's frame reported",
				),
			);
			await new Promise((frame) => requestAnimationFrame(frame));
			assert.deepEqual(presents.length, 1, "version 2's frame sent no value of version 1's");
			assert.deepEqual(page.errors, []);
		} finally {
			if (own === undefined) Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
			else Object.defineProperty(HTMLElement.prototype, "checkVisibility", own);
		}
	});
});

/** Counts the `message` listeners added to the window from now on, until `stop`: the bridge's attaches in an effect. */
function countListeners() {
	const counted = { count: 0, stop: () => {} };
	const listen = window.addEventListener.bind(window);
	window.addEventListener = ((type: string, ...rest: [EventListener, AddEventListenerOptions?]) => {
		if (type === "message") counted.count++;
		listen(type, ...rest);
	}) as typeof window.addEventListener;
	counted.stop = () => {
		window.addEventListener = listen;
	};
	return counted;
}

/** Posts `message` on the bridge's channel to the view, as `frame`'s window. */
function fromFrame(frame: HTMLIFrameElement, message: Record<string, unknown>): void {
	const event = new window.MessageEvent("message", { data: { channel: BRIDGE_CHANNEL, ...message } });
	Object.defineProperty(event, "source", { value: frame.contentWindow });
	window.dispatchEvent(event);
}

describe("the make form", () => {
	it("is missing its HTML while the field is empty, and ready with it once it holds some", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const states: unknown[] = [];
		page.render(
			<WidgetMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={ids.workspace("w1")}
			/>,
		);
		await waitFor(() => assert.equal((states.at(-1) as { kind?: string } | undefined)?.kind, "missing"));
		const field = document.querySelector<HTMLTextAreaElement>("[data-html-widgets-make] textarea")!;
		fireEvent.change(field, { target: { value: "<p>hi</p>" } });
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { html: "<p>hi</p>" } }));
		assert.deepEqual(page.errors, []);
	});
});
