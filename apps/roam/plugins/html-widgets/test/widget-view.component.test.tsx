// The widget view (`widget-view.tsx`, `widget-frame.tsx`) and the make form (`widget-make.tsx`) in a page, over a real widget
// of two versions: its frame fills a session's pane to the edges, and an older version, opened by its address,
// the same. In Team: a version whose frame address is refused shows the refusal's words in the frame's place, at
// once and after a version that loaded (never the loading placeholder for good, nor the version before in this
// version's place); a return to a version shown before waits for its own new one-time address, never the one already
// used; a value holding one of the frame's changes, come before the change's answer, reaches the frame after `changed`,
// and another person's value waits only for the changes sent before it came (a frame changing all the time still sees
// it), never for a frame loaded before; a live value set before the frame's report succeeded goes once it did, and never
// from a frame loaded since. What a frame says is its own window's: the widget's script passes on what a case has it say
// (`says`), and tells what the view posted into it (`heard`). More of the frame in a browser: `widget-view.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { WidgetFrame, type WidgetId, WidgetKind } from "../contract.ts";
import { BRIDGE_CHANNEL } from "../own.ts";
import { WidgetMake } from "../widget-make.tsx";
import { WIDGET_READ, WidgetScreen } from "../widget-view.tsx";

/** A widget that says what it is asked to say, runs `drawChart` when told, and tells whatever else it hears. */
const HTML = `<!doctype html><html><body><p>Chart</p><script>
addEventListener("message", ({ data }) => {
	if (data.say) parent.postMessage(data.say, "*");
	else if (data.echo) parent.postMessage({ heard: { echo: data.echo, state: pi.state.value !== undefined } }, "*");
	else if (data.reload) location.reload();
	else if (data.draw) setTimeout(() => drawChart());
	else parent.postMessage({ heard: data }, "*");
});
</script></body></html>`;

/** What the view posted into a frame, as the frame heard it. */
type Heard = {
	readonly kind?: string;
	readonly id?: string;
	readonly revision?: number;
	/** The answer to an echo: all posted before it was heard; whether its `pi.state` has a value. */
	readonly echo?: number;
	readonly state?: boolean;
	readonly from: MessageEventSource | null;
};
let heard: Heard[] = [];
/** What a frame's own bridge said it hit. */
let hit: string[] = [];
/** The revision of the state whose effects the view ran last: only then has the frame's bridge taken it (`took`). */
let taken: number | undefined;

const listen = ({ data, source }: MessageEvent) => {
	if (data?.heard !== undefined) heard.push({ ...data.heard, from: source });
	else if (data?.channel === BRIDGE_CHANNEL && data.kind === "error") hit.push(data.text);
};
beforeEach(() => {
	heard = [];
	hit = [];
	taken = undefined;
	window.addEventListener("message", listen);
});
afterEach(() => window.removeEventListener("message", listen));

/** The page of an Editor of Team, with a widget there of versions 1 and 2, both `HTML`. */
async function opened() {
	return worldPage({ as: "editor", builtIns: ["things"] }, async ({ team, thing }) => {
		const widget = (await thing(WidgetKind, "Chart", team, { html: HTML })) as WidgetId;
		await ownerCalls(WidgetKind.name, { workspace: team, thing: widget }, "writeVersion", { html: HTML });
		return { widget };
	});
}

/** Draws the view of `widget` at `version`, over the page's own hold of it. */
function show(page: ComponentPage, widget: WidgetId, version: "newest" | number): void {
	page.render(<View version={version} widget={widget} workspace={page.team} />);
}

function View({
	version,
	widget,
	workspace,
}: {
	readonly version: "newest" | number;
	readonly widget: WidgetId;
	readonly workspace: ComponentPage["team"];
}) {
	const hold = useThing(WidgetKind, workspace, widget, WIDGET_READ);
	const revision = hold.kind === "ready" ? hold.held.data.widgetState.revision : undefined;
	// After the frame's own: a component's effects run after those of the ones in it.
	useEffect(() => {
		taken = revision;
	}, [revision]);
	if (hold.kind !== "ready") return null;
	const route = { value: version, inner: [], go: () => {}, replace: () => {} };
	return <WidgetScreen held={hold.held} route={route} thing={widget} workspace={workspace} />;
}

/** Resolves once the view took the state of `revision`: a change its frame sends from then on comes after it. */
const took = (revision: number) => waitFor(() => assert.equal(taken, revision));

/** What the view shows: its version, the frame's version, a loading placeholder, an error line. */
function frameState() {
	return {
		shown: document.querySelector("[data-html-widgets-view]")?.getAttribute("data-html-widgets-view"),
		frame: document.querySelector("[data-html-widgets-frame]")?.getAttribute("data-html-widgets-frame") ?? null,
		src: document.querySelector("[data-html-widgets-frame]")?.getAttribute("src") ?? null,
		loading: document.querySelector("[data-html-widgets-loading]") !== null,
		error: document.querySelector("[data-error-line]")?.textContent ?? null,
	};
}

/** The frame of `version`, once its widget listens and the view gave it the state. */
async function framed(version: number): Promise<Window> {
	const frame = (await present(`iframe[data-html-widgets-frame="${version}"]`)) as HTMLIFrameElement;
	const inside = frame.contentWindow!;
	// The state may come before the widget's own script listens: asked of its `pi.state`, until it answers.
	await waitFor(async () => assert.ok((await echoed(inside)).state, "the state once it listens"));
	return inside;
}

/** `inside`'s answer to an echo: everything posted into it before was heard. */
let echoes = 0;
async function echoed(inside: Window): Promise<Heard> {
	const echo = ++echoes;
	const answer = () => heard.find((message) => message.from === inside && message.echo === echo);
	await waitFor(() => {
		// A window still loading hears nothing: asked again.
		if (answer() === undefined) inside.postMessage({ echo }, "*");
		assert.ok(answer() !== undefined, "an echo");
	});
	return answer()!;
}

/**
 * Has the next frame load before the effects React runs after a commit (`useEffect`), as on a slow page: from the frame's
 * making on, React's scheduler finds its time used up, so it puts off all that isn't part of the commit, and what it puts
 * off waits until the frame loaded and its bridge said `ready`. Resolves then.
 */
function loadsBeforeEffects(t: TestContext): Promise<void> {
	const { postMessage } = MessagePort.prototype;
	const now = performance.now.bind(performance);
	const create = document.createElement.bind(document);
	const waiting: (() => void)[] = [];
	const ready = Promise.withResolvers<void>();
	const load = Promise.withResolvers<void>();
	const saysReady = ({ data }: MessageEvent) => {
		if (data?.channel === BRIDGE_CHANNEL && data.kind === "ready") ready.resolve();
	};
	const made = t.mock.method(document, "createElement", (...args: Parameters<typeof create>) => {
		const element = create(...args);
		if (!(element instanceof HTMLIFrameElement)) return element;
		made.mock.restore();
		element.addEventListener("load", () => load.resolve(), { once: true });
		window.addEventListener("message", saysReady);
		const clock = t.mock.method(performance, "now", () => now() + 1000);
		// A `function`: the port is its `this`.
		const posts = t.mock.method(MessagePort.prototype, "postMessage", function (this: MessagePort, message: unknown) {
			waiting.push(() => postMessage.call(this, message));
		});
		void Promise.all([ready.promise, load.promise]).then(() => {
			window.removeEventListener("message", saysReady);
			clock.mock.restore();
			posts.mock.restore();
			for (const post of waiting) post();
		});
		return element;
	});
	return Promise.all([ready.promise, load.promise]).then(() => {});
}

/** Has the widget in `inside` post `message` on the bridge's channel to the view. */
const says = (inside: Window, message: Record<string, unknown>) =>
	inside.postMessage({ say: { channel: BRIDGE_CHANNEL, ...message } }, "*");

/** The changes answered, each with the revision that holds it, and the states `inside` heard of from now on, in order, as `shown` once all posted so far came. */
function watching(inside: Window) {
	const after = heard.length;
	return async () => {
		await echoed(inside);
		return heard
			.slice(after)
			.filter((message) => message.from === inside)
			.flatMap(({ kind, id, revision }) =>
				kind === "changed" ? [`changed ${id} in ${revision}`] : kind === "state" ? [`state ${revision}`] : [],
			);
	};
}

/** The arguments of the page's calls of `method`. */
const calls = (page: ComponentPage, method: string) =>
	page.calls.log.filter((call) => call.method === method).map(({ args }) => args[0]);

/** Another person's change of the widget's state; the revision that holds it. */
async function theirs(page: ComponentPage, widget: WidgetId, value: number): Promise<number> {
	const at = { workspace: page.team, thing: widget };
	const { revision } = (await ownerCalls(WidgetKind.name, at, "changeState", {
		ops: [["s", ["theirs"], value]],
	})) as { readonly revision: number };
	return revision;
}

/** The box of the one element matching `selector`: its left, top, width and height. */
function box(selector: string) {
	const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
	return { x, y, width, height };
}

describe("the widget view in a session's pane", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`fills it with the frame alone, an older version's address too (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const { page } = await codingPage(
				{ viewport, builtIns: ["html-widgets"] },
				async ({ pi, p3, deployFix, thing }) => {
					const widget = (await thing(WidgetKind, "Chart", deployFix, { html: HTML })) as WidgetId;
					await ownerCalls(WidgetKind.name, { workspace: deployFix, thing: widget }, "writeVersion", {
						html: HTML,
					});
					return { address: at([pi, p3, deployFix]).replace("?", `/-/~thing/${widget}/1?`) };
				},
			);
			await present('[data-html-widgets-frame="1"]');
			await page.loaded();
			const pane = viewport.phone
				? "[data-coding-strip-body^='thing:']"
				: "[data-pane-body]:has([data-html-widgets-view])";
			assert.deepEqual(box("[data-html-widgets-frame]"), box(pane), "the frame is its pane's box");
			assert.equal(document.querySelector("[data-html-widgets-view]")!.children.length, 1, "nothing but the frame");
		});
});

describe("the widget view's frame", () => {
	// Astra, final round: a refused address left the placeholder for good, or the version before in its place.
	it("shows a refused first address's words in the frame's place", async () => {
		const { page, widget } = await opened();
		// Asked twice at the mount: StrictMode's replay.
		for (let ask = 0; ask < 2; ask++) page.calls.refuse(WidgetKind, "frame", new Error("version 2 refused"));
		show(page, widget, "newest");
		await waitFor(() => assert.match(frameState().error ?? "", /version 2 refused/, "the refusal's words"));
		const state = frameState();
		assert.equal(state.shown, "2");
		assert.equal(state.frame, null, "no frame");
		assert.equal(state.loading, false, "not loading for good");
	});

	it("shows a refused address's words after a version that loaded, not that version's frame", async () => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		await waitFor(() => assert.equal(frameState().frame, "1", "version 1 framed"));
		const two = page.calls.hold(WidgetKind, "frame");
		show(page, widget, "newest");
		// While version 2's address is out: its placeholder, version 1's frame gone.
		await waitFor(() => assert.equal(frameState().frame, null, "no frame of version 1 in version 2's place"));
		assert.equal(frameState().loading, true, "version 2's placeholder while its address is out");
		two.refuse(new Error("version 2 refused"));
		await waitFor(() => assert.match(frameState().error ?? "", /version 2 refused/, "the refusal's words"));
		const state = frameState();
		assert.equal(state.shown, "2");
		assert.equal(state.frame, null, "no frame of version 1 in version 2's place");
	});

	// Astra, final round's recheck: back to version 1 while version 2's address was out drew version 1's first address
	// again, a one-time address already used.
	it("waits for a new address on a return to a version shown before, never the one already used", async () => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		await waitFor(() => assert.equal(frameState().frame, "1", "version 1 framed"));
		const first = frameState().src;
		const two = page.calls.hold(WidgetKind, "frame");
		show(page, widget, "newest");
		await waitFor(() => assert.equal(frameState().loading, true, "version 2's placeholder"));
		await two.made;
		const again = page.calls.hold(WidgetKind, "frame");
		show(page, widget, 1);
		assert.deepEqual((await again.made).args, [{ version: 1 }], "version 1's address asked again");
		assert.equal(frameState().src, null, "not version 1's address already used");
		assert.equal(frameState().loading, true, "version 1's placeholder while its new address is out");
		two.release();
		again.release();
		await waitFor(() => assert.equal(frameState().frame, "1", "version 1 framed again"));
		await page.loaded();
		assert.equal(frameState().frame, "1", "version 2's late address stays undrawn");
		assert.notEqual(frameState().src, first, "version 1's new address");
	});

	it("asks a new address when the frame loads a second time (its pane moved, the widget reloaded itself)", async () => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		const inside = await framed(1);
		const first = frameState().src;
		inside.postMessage({ reload: true }, "*");
		await waitFor(() => assert.notEqual(frameState().src, first, "a new address for the load again"));
		// And it shows: the address used would show nothing.
		await waitFor(() => assert.ok(frameState().src !== null, "framed again"));
		await framed(1);
	});

	// Seen at a page slowed 12 times: the frame said `ready`, once, before the view's effects ran, and never got its state.
	it("is heard though it loads before the view's effects ran: its state goes in", async (t) => {
		const { page, widget } = await opened();
		const loaded = loadsBeforeEffects(t);
		show(page, widget, 1);
		await loaded;
		await framed(1);
	});

	it("counts a load before the view's effects ran: the next one asks a new address", async (t) => {
		const { page, widget } = await opened();
		const loaded = loadsBeforeEffects(t);
		show(page, widget, 1);
		await loaded;
		const frame = document.querySelector<HTMLIFrameElement>("[data-html-widgets-frame]")!;
		const first = frameState().src;
		await waitFor(async () => assert.ok(await echoed(frame.contentWindow!), "the widget listens"));
		frame.contentWindow!.postMessage({ reload: true }, "*");
		await waitFor(() => {
			const { src } = frameState();
			assert.ok(src !== null && src !== first, "a new address for the load again");
		});
		// And it shows: the address used would show nothing.
		await framed(1);
	});

	it("reports what a frame hit when the version shown changes before its batch went", async (t) => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		const inside = await framed(1);
		// The batch's second never comes: only the frame's end sends what it gathered.
		const { setTimeout: start } = window;
		t.mock.method(window, "setTimeout", (run: () => void, ms?: number, ...args: unknown[]) =>
			start(run, ms === 1000 ? 2 ** 31 - 1 : ms, ...args),
		);
		inside.postMessage({ draw: true }, "*");
		await waitFor(() => assert.equal(hit.length, 1, "the frame's bridge said it"));
		assert.match(hit[0]!, /drawChart is not defined/);
		assert.deepEqual(calls(page, "report"), [], "not reported yet");
		show(page, widget, "newest");
		await waitFor(() => assert.equal(calls(page, "report").length, 1));
		assert.deepEqual(calls(page, "report"), [{ version: 1, errors: [{ kind: "uncaught", text: hit[0] }] }]);
		// Its answer, before the page goes.
		await page.loaded();
	});
});

describe("the widget's state in its frame", () => {
	// Astra, review round 3: Chord delivers the value holding a change before the change's answer, so the frame replayed
	// its change onto a value already holding it, showing an append twice.
	it("reaches the frame after `changed` when the value holding the frame's change comes before its answer", async () => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		const inside = await framed(1);
		const shown = watching(inside);
		const change = page.calls.hold(WidgetKind, "changeState");
		says(inside, { kind: "change", id: "1", ops: [["s", ["list"], ["a"]]] });
		await change.made;
		assert.deepEqual(await shown(), [], "held while the change is out");
		change.release();
		await took(1);
		await page.loaded();
		assert.deepEqual(await shown(), ["changed 1 in 1", "state 1"]);
	});
});

describe("the widget's state while its frame keeps changing", () => {
	// Astra, review round 3 recheck: values waited until no change was out, so a frame changing all the time (a slider)
	// never saw another person's.
	it("posts another person's value once the changes sent before it are answered, though later ones are out", async () => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		const inside = await framed(1);
		const shown = watching(inside);
		/** Has the frame send its change `n`, held on its way to the server. */
		const changing = async (n: number) => {
			const change = page.calls.hold(WidgetKind, "changeState");
			says(inside, { kind: "change", id: String(n), ops: [["s", ["n"], n]] });
			await change.made;
			return change;
		};
		// Change 1 out; another person's value (revision 1) comes; change 2 goes out after it.
		const one = await changing(1);
		assert.equal(await theirs(page, widget, 1), 1);
		await took(1);
		const two = await changing(2);
		assert.deepEqual(await shown(), [], "held for change 1");
		one.release();
		await took(2);
		await waitFor(async () =>
			assert.deepEqual(await shown(), ["changed 1 in 2", "state 1"], "change 2 still out: the value goes"),
		);
		// Another value (revision 3) comes while change 2 is out, then change 3 goes out: it waits for change 2 alone.
		assert.equal(await theirs(page, widget, 2), 3);
		await took(3);
		const three = await changing(3);
		two.release();
		await took(4);
		await waitFor(async () =>
			assert.deepEqual(await shown(), ["changed 1 in 2", "state 1", "changed 2 in 4", "state 3"]),
		);
		three.release();
		await took(5);
		await waitFor(async () =>
			assert.deepEqual(await shown(), [
				"changed 1 in 2",
				"state 1",
				"changed 2 in 4",
				"state 3",
				"changed 3 in 5",
				"state 5",
			]),
		);
	});
});

describe("the widget's state in a frame loaded since", () => {
	// Astra, final recheck: the held values were the view's, so a frame loaded since waited for its predecessor's answers.
	it("goes into the new frame at once, while the frame before's change is still out", async () => {
		const { page, widget } = await opened();
		show(page, widget, 1);
		const first = await framed(1);
		const change = page.calls.hold(WidgetKind, "changeState");
		says(first, { kind: "change", id: "1", ops: [["s", ["n"], 1]] });
		await change.made;
		show(page, widget, "newest");
		// Its state at once: the change before is still held.
		await framed(2);
		change.release();
	});
});

describe("a frame's live value", () => {
	// Astra, review round 3: a value set before the first report claimed the frame (or after a report anew) was dropped
	// and never sent again.
	it("set before a report of the frame succeeded goes once one did, and at once after that", async () => {
		const { page, widget } = await opened();
		// The first report fails (the server not there yet); the next, as the frame's size is told, is still out.
		const first = page.calls.hold(WidgetFrame, "seen");
		const next = page.calls.hold(WidgetFrame, "seen");
		show(page, widget, 1);
		await first.made;
		first.refuse(new Error("html-widgets: not yet"));
		await next.made;
		const inside = await framed(1);
		says(inside, { kind: "presence-set", json: '{"cursor":1}' });
		// What the frame said came before this echo.
		await watching(inside)();
		assert.deepEqual(calls(page, "present"), [], "nothing before a report claimed the frame");
		// Taken: the value set before goes.
		next.release();
		await waitFor(() => assert.deepEqual(calls(page, "present"), [{ json: '{"cursor":1}' }]));
		says(inside, { kind: "presence-set", json: '{"cursor":2}' });
		await waitFor(() =>
			assert.deepEqual(
				calls(page, "present"),
				[{ json: '{"cursor":1}' }, { json: '{"cursor":2}' }],
				"at once once claimed",
			),
		);
	});
});

describe("a frame's live value across frames", () => {
	// Astra, review round 3 recheck: the kept value outlived its frame, and version 2's new frame sent version 1's cursor.
	it("is the frame's own: a frame loaded for another version sends none of the one before", async () => {
		const { page, widget } = await opened();
		/** The page's calls of `method` on its open frames, each its frame and its version. */
		const frames = (method: string) =>
			page.calls.log
				.filter((call) => call.contract === WidgetFrame.name && call.method === method)
				.map(({ params, args }) => {
					const { frame, version } = params as { readonly frame: string; readonly version: number };
					return { frame, version, args: args[0] };
				});
		show(page, widget, 1);
		const inside = await framed(1);
		await waitFor(() => assert.ok(frames("seen").length > 0, "version 1's frame reported"));
		const [first] = frames("seen");
		assert.equal(first!.version, 1);
		says(inside, { kind: "presence-set", json: '{"cursor":1}' });
		const sent = [{ frame: first!.frame, version: 1, args: { json: '{"cursor":1}' } }];
		await waitFor(() => assert.equal(frames("present").length, 1));
		assert.deepEqual(frames("present"), sent);
		show(page, widget, "newest");
		await framed(2);
		await waitFor(() =>
			assert.ok(
				frames("seen").some(({ frame, version }) => frame !== first!.frame && version === 2),
				"version 2's frame reported",
			),
		);
		await page.loaded();
		assert.deepEqual(frames("present"), sent, "version 2's frame sent no value of version 1's");
	});
});

describe("the make form", () => {
	it("is missing its HTML while the field is empty, and ready with it once it holds some", async () => {
		const page = await componentPage({ builtIns: ["things"] });
		const states: unknown[] = [];
		page.render(
			<WidgetMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={page.team}
			/>,
		);
		await waitFor(() => assert.equal((states.at(-1) as { kind?: string } | undefined)?.kind, "missing"));
		await page.user.type(await present("[data-html-widgets-make] textarea"), "<p>hi</p>");
		await waitFor(() => assert.deepEqual(states.at(-1), { kind: "ready", input: { html: "<p>hi</p>" } }));
	});
});
