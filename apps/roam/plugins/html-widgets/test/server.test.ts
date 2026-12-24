// The HTML widgets plugin on the server (`kindServer`: its server facet beside the things plugin's): the kind (made from
// Editor by people and agents, a make's first version written before the commit, its input checked; its versions and
// errors dropped when it goes, also when its `deleted` runs again), who gets what (a Viewer of a widget reads and reports
// and writes nothing; a Participant writes), versions (each write the next number, older ones read whole, the newest
// followed live, one run of the newest's query however many hold it), edits (in order, each old text exactly once,
// else nothing written), and errors (kept for the newest
// version only, each text once, the first 20; a new version clears them; a report for an older version is dropped; each
// with who reported it and whether they could write the widget), size (2 MiB of UTF-8, counted in bytes), who has a
// widget open (each frame a person who may read it holds, with what it said of itself, gone with its hold), code run in
// one frame (its answer, its error, no frame, no answer in time), and a send's refusals (not a person, no JSON, a widget
// living in no session). Its state (`widgetState` live for every reader, another's change and a reload of the plugin
// included; `changeState` under Read, a change that doesn't apply refused as invalid, nothing for whoever lost Read).
// Who has it open (`present`: a frame from its first report, with whether it is in front and its live value; the same
// array while nothing of the widget changed, another widget's change included) and the frame hub's live values: none
// before a frame's first report or after it closed, `null` clearing one, gone with the frame's hold (also while another
// frame of the same person stays), refused from another hold of the frame's id and for text that is no JSON.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { makeThing, ThingKinds, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { eventually } from "../../../test/until.ts";
import { ERRORS_MAX, type FrameId, WIDGET_BYTES_MAX, WidgetFrame, type WidgetId, WidgetKind } from "../contract.ts";
import { OpenFrames } from "../frames.ts";
import pagesServer from "../server.ts";
import { WidgetsStore } from "../store.ts";

/** The HTML widgets plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The HTML widgets plugin's name. */
const PAGES = "pi.html-widgets";

/** What Read grants: the tick and the members it gives. */
const READ = ["changeState", "errors", "frame", "newest", "present", "read", "report", "send", "widgetState"];

/** What Source grants, agents only: the tick and the member it gives. */
const SOURCE = ["readVersion", "source"];

/** What Write grants: the tick and the members it gives. */
const WRITE = ["edit", "frames", "run", "write", "writeVersion"];

/** Version `version` of widget `widget` (its newest when left out), read from the store: people get no HTML. */
async function htmlOf(widget: WidgetId, version?: number): Promise<string> {
	const store = await n.host.get(WidgetsStore, {}, context);
	return (await store.read({ widget, ...(version === undefined ? {} : { version }) }, context)).html;
}

/** Errors of kind `uncaught` with `texts`, as an open widget's bridge reports them. */
const uncaught = (...texts: string[]) => texts.map((text) => ({ kind: "uncaught" as const, text }));

/** A small widget. */
const HTML = "<!doctype html><html><head><title>t</title></head><body><p>one</p></body></html>";

let n: KindServer<typeof WidgetKind>;

beforeEach(async () => {
	n = await kindServer({ name: PAGES, root: ROOT, server: pagesServer }, WidgetKind, context);
});

afterEach(() => n.close());

/** Widget `widget`'s versions as stored, the newest first: their numbers. */
async function stored(widget: WidgetId): Promise<number[]> {
	const store = await n.host.get(WidgetsStore, {}, context);
	return (await store.versions.ofWidget.page({ widget }, 100, context)).items.map(({ version }) => version);
}

/** A widget made in Pi by the test with `HTML` as its first version. */
const widgetIn = (name = "Chart") => n.thingIn(n.pi, name, { html: HTML });

/** Runs `fn` with widget `widget` held in Pi by a new Editor there. */
async function asEditor<T>(
	widget: WidgetId,
	fn: (ref: Reference<typeof WidgetKind.contract>, ctx: Parameters<Parameters<typeof n.holding>[3]>[1]) => Promise<T>,
) {
	return n.holding(await n.person("Ann"), n.pi, widget, fn);
}

describe("the kind", () => {
	it("is registered by the HTML widgets plugin, made from Editor by people and agents", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(WidgetKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make],
			[PAGES, { atLeast: { people: "editor", agents: "editor" }, for: "all" }],
		);
	});

	it("writes a make's first version before the commit; refuses an input outside its schema", async () => {
		const ann = await n.person("Ann");
		const { thing } = await makeThing(
			await n.host.get(Things, {}, context),
			WidgetKind,
			{ workspace: n.pi, name: "Report", input: { html: HTML }, by: { kind: "person", person: ann.person } },
			context,
		);
		assert.deepEqual(await stored(thing), [1]);
		await refused(n.thingIn(n.pi, "Empty", { html: "" }), "invalid");
		await refused(n.thingIn(n.pi, "None", {}), "invalid");
	});

	it("drops a widget's versions and errors when it goes, and only its; its `deleted` may run again", async () => {
		const [widget, other] = [await widgetIn(), await widgetIn("Other")];
		await asEditor(widget, (ref, ctx) => ref.report!({ version: 1, errors: uncaught("boom") }, ctx));
		await n.things.remove({ workspace: n.pi, thing: widget }, context);
		await eventually(
			() => stored(widget),
			(versions) => versions.length === 0,
		);
		const store = await n.host.get(WidgetsStore, {}, context);
		assert.deepEqual((await store.errors.ofWidget.page({ widget }, 1, context)).items, []);
		const { deleted } = await kindHooks(n.host, WidgetKind.name, context);
		await n.host.root((ctx) => deleted!(widget, ctx), context);
		assert.deepEqual(await stored(other), [1]);
	});
});

describe("who gets what in a widget", () => {
	it("leaves Leo, a Viewer of the widget, a reader who reports: no writing member", async () => {
		const leo = await n.person("Leo");
		const widget = await widgetIn();
		await n.role(n.pi, widget, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, widget, async (ref, ctx) => {
			assert.deepEqual([...ref.granted].sort(), READ);
			assert.deepEqual([ref.writeVersion, ref.edit], [undefined, undefined]);
			assert.equal(ref.readVersion, undefined, "no HTML for people: only the sandboxed frame runs it");
			await ref.report!({ version: 1, errors: uncaught("x is not defined") }, ctx);
			const [error] = (await until(ref.errors!, ({ errors }) => errors.length === 1, within("his report", ctx)))
				.errors;
			// Who sent it goes with it: Leo, who may only read the widget.
			assert.deepEqual(
				[error?.kind, error?.by, error?.name, error?.writes],
				["uncaught", { kind: "person", person: leo.person }, "Leo", false],
			);
		});
	});

	it("gives an Editor of Pi Read and Write, and no Source (agents' only)", async () => {
		const widget = await widgetIn();
		assert.deepEqual(await n.granted(await n.person("Ann"), n.pi, widget), [...READ, ...WRITE].sort());
	});

	it("gives the session's agents Source besides Read and Write: the HTML as text, for their tools", async () => {
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const widget = await n.thingIn(s1, "Theirs", { html: HTML });
		const agents = { kind: "worker", session } as const;
		assert.deepEqual(await n.granted(agents, s1, widget), [...READ, ...SOURCE, ...WRITE].sort());
		const read = await n.holding(agents, s1, widget, (ref, ctx) => ref.readVersion!({}, ctx));
		assert.deepEqual([read.version, read.html], [1, HTML]);
	});
});

describe("versions", () => {
	it("numbers each write, keeps every version, and follows the newest live", async () => {
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			assert.equal(ref.newest!.value.version, 1);
			assert.equal(await ref.writeVersion!({ html: "<p>two</p>" }, ctx), 2);
			await until(ref.newest!, ({ version }) => version === 2, within("version 2", ctx));
		});
		assert.deepEqual(
			[await htmlOf(widget, 1), await htmlOf(widget, 2), await htmlOf(widget)],
			[HTML, "<p>two</p>", "<p>two</p>"],
		);
		await refused(htmlOf(widget, 3), "invalid");
		assert.deepEqual(await stored(widget), [2, 1]);
	});

	it("applies edits in order to the newest, each old text exactly once; one that doesn't apply writes nothing", async () => {
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			const version = await ref.edit!(
				{
					edits: [
						{ old: "<p>one</p>", new: "<p>two</p><p>two</p>" },
						{ old: "<title>t</title>", new: "<title>T</title>" },
					],
				},
				ctx,
			);
			assert.equal(version, 2);
			assert.match(await htmlOf(widget), /<title>T<\/title><\/head><body><p>two<\/p><p>two<\/p>/);
			await refused(ref.edit!({ edits: [{ old: "<p>two</p>", new: "" }] }, ctx), "invalid");
			await refused(
				ref.edit!(
					{
						edits: [
							{ old: "<title>T</title>", new: "" },
							{ old: "absent", new: "" },
						],
					},
					ctx,
				),
				"invalid",
			);
		});
		assert.deepEqual(await stored(widget), [2, 1]);
	});

	it("refuses an edit that leaves the widget empty, as a write and a make refuse an empty version", async () => {
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			await refused(ref.edit!({ edits: [{ old: HTML, new: "" }] }, ctx), "invalid", "editEmpty");
		});
		assert.deepEqual(await stored(widget), [1]);
	});
});

describe("the cost of a new version", () => {
	it("is one run of the newest's query however many hold the widget", async () => {
		const persons = [await n.person("Ann"), await n.person("Ben"), await n.person("Cy")];
		const widget = await widgetIn();
		const holders = await n.holders(persons, n.pi, widget);
		try {
			const [ann] = holders.held;
			const before = n.count("chord.query.runs");
			await ann!.ref.writeVersion!({ html: "<p>two</p>" }, ann!.ctx);
			await Promise.all(
				holders.held.map(({ ref, ctx }) =>
					until(ref.newest!, ({ version }) => version === 2, within("version 2", ctx)),
				),
			);
			assert.equal(n.count("chord.query.runs") - before, 1, "one shared live query, run once");
		} finally {
			await holders.release();
		}
	});
});

describe("size", () => {
	it("refuses a version past 2 MiB of UTF-8, by its bytes: a make, a write, an edit that grows it; writes nothing", async () => {
		// 800,000 characters, under the schema's bound, but 2.4 MB of UTF-8: the store's check refuses it.
		const euros = "€".repeat(800_000);
		await refused(n.thingIn(n.pi, "Big", { html: euros }), "invalid");
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			await refused(ref.writeVersion!({ html: euros }, ctx), "invalid", "tooLarge");
			const under = `<b>x</b>${"a".repeat(WIDGET_BYTES_MAX - 18)}`;
			assert.equal(await ref.writeVersion!({ html: under }, ctx), 2);
			await refused(ref.edit!({ edits: [{ old: "<b>x</b>", new: "a".repeat(20) }] }, ctx), "invalid", "tooLarge");
		});
		assert.deepEqual(await stored(widget), [2, 1]);
	});
});

describe("errors", () => {
	it("keeps the newest version's errors, each text once, the first 20; a new version clears them", async () => {
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			await ref.report!({ version: 1, errors: uncaught("a", "b", "a") }, ctx);
			await ref.report!({ version: 1, errors: uncaught("b", "c") }, ctx);
			await until(ref.errors!, ({ errors }) => errors.length === 3, within("three errors", ctx));
			assert.deepEqual(
				ref.errors!.value.errors.map(({ text }) => text),
				["a", "b", "c"],
			);
			// Ann may write the widget: what she reports says so.
			assert.deepEqual(
				ref.errors!.value.errors.map(({ name, writes }) => [name, writes]),
				[
					["Ann", true],
					["Ann", true],
					["Ann", true],
				],
			);
			const many = Array.from({ length: ERRORS_MAX }, (_, i) => `e${i}`);
			await ref.report!({ version: 1, errors: uncaught(...many) }, ctx);
			await until(ref.errors!, ({ errors }) => errors.length === ERRORS_MAX, within("the cap", ctx));
			assert.deepEqual(ref.errors!.value.errors.at(-1)?.text, `e${ERRORS_MAX - 4}`);
			await ref.writeVersion!({ html: "<p>fixed</p>" }, ctx);
			await until(ref.errors!, (e) => e.version === 2 && e.errors.length === 0, within("cleared", ctx));
			// A frame still showing version 1 reports into nothing.
			await ref.report!({ version: 1, errors: uncaught("late") }, ctx);
			await ref.report!({ version: 2, errors: uncaught("new") }, ctx);
			await until(ref.errors!, ({ errors }) => errors.length === 1, within("version 2's error", ctx));
			assert.deepEqual(
				ref.errors!.value.errors.map(({ text }) => text),
				["new"],
			);
		});
	});
});

/** A frame id as a view mints one: the test names its own. */
const frameId = (name: string) => name as FrameId;

/** Runs `fn` as `who` with frame `frame` of widget `widget` (version 1, seen from Pi) held open, and the widget. */
function withFrame<T>(
	who: PiRoamPrincipal,
	widget: WidgetId,
	frame: FrameId,
	fn: (
		held: Reference<typeof WidgetFrame>,
		ref: Reference<typeof WidgetKind.contract>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<T>,
) {
	return n.host.root(
		async (ctx) => {
			const held = await ctx.get(WidgetFrame, { workspace: n.pi, widget, version: 1, frame });
			const ref = await ctx.get(WidgetKind.contract, { workspace: n.pi, thing: widget });
			return fn(held, ref, ctx);
		},
		context,
		{ principal: who },
	);
}

describe("a widget's open frames", () => {
	it("list each frame a person who may read it holds once it reported, with what it said; one that closed goes", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			assert.deepEqual(ref.frames!.value, [], "nothing guessed before its first report");
			await frame.seen({ width: 400, height: 300, visible: false }, ctx);
			const [row] = await until(ref.frames!, (rows) => rows.length === 1, within("Ann's frame", ctx));
			assert.deepEqual(
				[row?.frame, row?.by, row?.name, row?.version, row?.width, row?.height, row?.visible],
				["f1", { kind: "person", person: ann.person }, "Ann", 1, 400, 300, false],
			);
			const since = row!.since;
			await frame.seen({ width: 500, height: 300, visible: true }, ctx);
			const [moved] = await until(ref.frames!, (rows) => rows[0]?.width === 500, within("its new size", ctx));
			assert.equal(moved?.since, since, "since its first report, kept");
			// Its view unmounted: it says so, and leaves the list while its hold still lingers.
			await frame.closed(ctx);
			await until(ref.frames!, (rows) => rows.length === 0, within("closed", ctx));
		});
	});

	it("drop a frame whose hold ended", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), (frame, _ref, ctx) =>
			frame.seen({ width: 1, height: 1, visible: true }, ctx),
		);
		await asEditor(widget, (ref, ctx) => until(ref.frames!, (rows) => rows.length === 0, within("no frame", ctx)));
	});

	it("let no one hold a frame who may not read the widget, nor a worker, nor for a thing of another kind", async () => {
		const leo = await n.person("Leo");
		const widget = await widgetIn();
		await n.role(n.pi, widget, { kind: "person", person: leo.person }, "none");
		await refused(withFrame(leo, widget, frameId("f1"), async () => {}));
		await refused(withFrame({ kind: "worker", session: ids.session("s1") }, widget, frameId("f2"), async () => {}));
		const ann = await n.person("Ann");
		// Pi itself is a thing Ann may read, of no widget's kind.
		await refused(
			n.host.root(
				async (ctx) =>
					ctx.get(WidgetFrame, {
						workspace: n.pi,
						widget: n.pi as unknown as WidgetId,
						version: 1,
						frame: frameId("f3"),
					}),
				context,
				{ principal: ann },
			),
		);
	});
});

describe("code run in a frame", () => {
	it("answers what the frame's code returned or threw", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await until(ref.frames!, (rows) => rows.length === 1, within("listed", ctx));
			const ran = ref.run!({ frame: frameId("f1"), code: "return [1, 2]" }, ctx);
			const [ask] = await until(frame.asks, (asks) => asks.length === 1, within("the ask", ctx));
			assert.equal(ask?.code, "return [1, 2]");
			await frame.answer({ id: ask!.id, ok: true, json: "[1,2]" }, ctx);
			assert.deepEqual(await ran, { ok: true, value: [1, 2] });
			await until(frame.asks, (asks) => asks.length === 0, within("answered: gone", ctx));
			const threw = ref.run!({ frame: frameId("f1"), code: "throw new Error('x')" }, ctx);
			const [second] = await until(frame.asks, (asks) => asks.length === 1, within("the second ask", ctx));
			await frame.answer({ id: second!.id, ok: false, error: "Error: x" }, ctx);
			assert.deepEqual(await threw, { ok: false, error: "Error: x" });
		});
	});

	it("is an error for a frame not listed, one that doesn't answer in time, and one that closes meanwhile", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			assert.equal((await ref.run!({ frame: frameId("f1"), code: "return 1" }, ctx)).ok, false, "not reported yet");
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await until(ref.frames!, (rows) => rows.length === 1, within("listed", ctx));
			assert.equal((await ref.run!({ frame: frameId("f9"), code: "return 1" }, ctx)).ok, false);
			const late = await ref.run!({ frame: frameId("f1"), code: "return 1", waitMs: 100 }, ctx);
			assert.deepEqual(late, { ok: false, error: "html-widgets: the frame did not answer in time" });
			const cut = ref.run!({ frame: frameId("f1"), code: "return 1" }, ctx);
			await until(frame.asks, (asks) => asks.length === 1, within("the ask", ctx));
			await frame.closed(ctx);
			assert.deepEqual(await cut, { ok: false, error: "html-widgets: the frame closed" });
		});
	});
});

describe("a frame's id", () => {
	it("is the hold's that reported it first: another person's or another widget's hold of it gets no asks, and can't report, answer or close it", async () => {
		const [ann, bo] = [await n.person("Ann"), await n.person("Bo")];
		const [widget, other] = [await widgetIn(), await widgetIn("Other")];
		const f1 = frameId("f1");
		await withFrame(ann, widget, f1, async (frame, ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await until(ref.frames!, (rows) => rows.length === 1, within("Ann's frame", ctx));
			const ran = ref.run!({ frame: f1, code: "return 1" }, ctx);
			const [ask] = await until(frame.asks, (asks) => asks.length === 1, within("the ask", ctx));
			// Bo, who may read the widget too, holds the same id: no ask reaches him, and his calls are refused.
			await withFrame(bo, widget, f1, async (taken, _ref, bctx) => {
				assert.deepEqual(taken.asks.value, [], "no ask of Ann's frame");
				await refused(taken.answer({ id: ask!.id, ok: true, json: "666" }, bctx));
				await refused(taken.seen({ width: 9, height: 9, visible: true }, bctx));
				await refused(taken.closed(bctx));
			});
			// Ann's own hold of it for another widget: the id is this widget's.
			await withFrame(ann, other, f1, async (elsewhere, _ref, octx) => {
				assert.deepEqual(elsewhere.asks.value, []);
				await refused(elsewhere.answer({ id: ask!.id, ok: true, json: "666" }, octx));
			});
			await frame.answer({ id: ask!.id, ok: true, json: "1" }, ctx);
			assert.deepEqual(await ran, { ok: true, value: 1 }, "Ann's frame answered");
		});
	});

	it("takes ids named as an object's own properties are named, `constructor` too", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		const named = frameId("constructor");
		await withFrame(ann, widget, named, async (frame, ref, ctx) => {
			assert.deepEqual(frame.asks.value, []);
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await until(ref.frames!, (rows) => rows.length === 1, within("listed", ctx));
			const ran = ref.run!({ frame: named, code: "return 2" }, ctx);
			const [ask] = await until(frame.asks, (asks) => asks.length === 1, within("the ask", ctx));
			await frame.answer({ id: ask!.id, ok: true, json: "2" }, ctx);
			assert.deepEqual(await ran, { ok: true, value: 2 });
		});
	});
});

describe("a run's end", () => {
	it("is an error at once for a Stop of the call, its ask taken back", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		const f1 = frameId("f1");
		await withFrame(ann, widget, f1, async (frame, ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await until(ref.frames!, (rows) => rows.length === 1, within("listed", ctx));
			const stop = new AbortController();
			const ran = ref.run!({ frame: f1, code: "return 1" }, withAbortSignal(stop.signal, ctx));
			await until(frame.asks, (asks) => asks.length === 1, within("the ask", ctx));
			stop.abort();
			assert.equal((await ran.catch((error: unknown) => ({ ok: false, error: String(error) }))).ok, false);
			await until(frame.asks, (asks) => asks.length === 0, within("taken back", ctx));
		});
	});

	it("is an error at once when the frame's hold goes without a close (a tab gone, a dropped link)", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		const f1 = frameId("f1");
		// Asked from an editor's hold, which outlives the frame's.
		await asEditor(widget, async (editor, ectx) => {
			const waiting = await withFrame(ann, widget, f1, async (frame, ref, ctx) => {
				await frame.seen({ width: 1, height: 1, visible: true }, ctx);
				await until(ref.frames!, (rows) => rows.length === 1, within("listed", ctx));
				const asked = editor.run!({ frame: f1, code: "return 1", waitMs: 60_000 }, ectx);
				await until(frame.asks, (asks) => asks.length === 1, within("the ask", ctx));
				return { asked };
			});
			// The frame's hold ended with its root, never saying `closed`: the run doesn't wait its minute.
			assert.deepEqual(await waiting.asked, { ok: false, error: "html-widgets: the frame closed" });
		});
	});
});

describe("a send", () => {
	it("is refused for anyone but a person, for a value that is no JSON, and for a widget living in no session", async () => {
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			await refused(ref.send!({ version: 1, json: "{oops", requestId: "r1" }, ctx), "invalid");
			// JSON nested deeper than a send takes: refused before anything else is asked.
			const deep = `${"[".repeat(40)}${"]".repeat(40)}`;
			await assert.rejects(ref.send!({ version: 1, json: deep, requestId: "r4" }, ctx), /nests at most 32 deep/);
			await refused(ref.send!({ version: 1, json: "{}", requestId: "r2" }, ctx), "invalid");
		});
		const session = ids.session("s1");
		const s1 = await n.workspace(session);
		const theirs = await n.thingIn(s1, "Theirs", { html: HTML });
		await n.holding({ kind: "worker", session }, s1, theirs, (ref, ctx) =>
			refused(ref.send!({ version: 1, json: "{}", requestId: "r3" }, ctx)),
		);
	});
});

describe("a widget's state", () => {
	it("is live for a reader: `{}` at 0 until changed, then each change, another holder's too", async () => {
		const leo = await n.person("Leo");
		const widget = await widgetIn();
		await n.role(n.pi, widget, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, widget, async (ref, ctx) => {
			assert.deepEqual(ref.widgetState!.value, { value: {}, revision: 0 });
			// A Viewer changes it: whoever opens a widget uses it.
			const ops = [["s", ["done"], { a1: true }]];
			assert.deepEqual(await ref.changeState!({ ops }, ctx), { revision: 1 });
			await until(ref.widgetState!, ({ revision }) => revision === 1, within("his change", ctx));
			assert.deepEqual(ref.widgetState!.value.value, { done: { a1: true } });
			await asEditor(widget, (ann, actx) => ann.changeState!({ ops: [["s", ["done", "b2"], true]] }, actx));
			const shown = await until(ref.widgetState!, ({ revision }) => revision === 2, within("Ann's change", ctx));
			assert.deepEqual(shown.value, { done: { a1: true, b2: true } });
		});
	});

	it("refuses a change that doesn't apply as invalid, and leaves nothing to whoever lost Read", async () => {
		const leo = await n.person("Leo");
		const widget = await widgetIn();
		await n.role(n.pi, widget, { kind: "person", person: leo.person }, "viewer");
		await n.holding(leo, n.pi, widget, async (ref, ctx) => {
			await refused(ref.changeState!({ ops: [["s", ["missing", "key"], 1]] }, ctx), "invalid", "stateRefused");
			await refused(ref.changeState!({ ops: [["r", {}]] }, ctx), "invalid", "stateRefused");
			await n.role(n.pi, widget, { kind: "person", person: leo.person }, "none");
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
		await refused(n.holding(leo, n.pi, widget, async () => {}));
		const store = await n.host.get(WidgetsStore, {}, context);
		assert.equal(await store.states.get(widget, context), undefined, "nothing written");
	});

	it("keeps its value and its holders across a reload of the plugin", async () => {
		const widget = await widgetIn();
		await asEditor(widget, async (ref, ctx) => {
			await ref.changeState!({ ops: [["s", ["n"], 1]] }, ctx);
			await until(ref.widgetState!, ({ revision }) => revision === 1, within("the change", ctx));
			await n.reload();
			assert.deepEqual(await ref.changeState!({ ops: [["s", ["n"], 2]] }, ctx), { revision: 2 });
			const shown = await until(ref.widgetState!, ({ revision }) => revision === 2, within("after the reload", ctx));
			assert.deepEqual(shown.value, { n: 2 });
		});
	});
});

describe("who has a widget open", () => {
	it("lists a frame from its first report on, with whether it is in front and the live value it set last", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			assert.deepEqual(ref.present!.value, [], "nobody before a report");
			await frame.seen({ width: 400, height: 300, visible: false }, ctx);
			const [row] = await until(ref.present!, (rows) => rows.length === 1, within("Ann's frame", ctx));
			assert.deepEqual(
				[row?.frame, row?.by, row?.name, row?.version, row?.visible, row?.value],
				["f1", { kind: "person", person: ann.person }, "Ann", 1, false, null],
			);
			await frame.present({ json: '{"cursor":[3,4]}' }, ctx);
			const [set] = await until(ref.present!, (rows) => rows[0]?.value !== null, within("her value", ctx));
			assert.deepEqual(set?.value, { cursor: [3, 4] });
			await frame.seen({ width: 400, height: 300, visible: true }, ctx);
			const [front] = await until(ref.present!, (rows) => rows[0]?.visible === true, within("in front", ctx));
			assert.ok(row?.since !== undefined, "the frame has a start time");
			assert.deepEqual([front?.since, front?.value], [row.since, { cursor: [3, 4] }], "since and value kept");
		});
	});

	it("is the same array while nothing of the widget changes, another widget's frames and values included", async () => {
		const ann = await n.person("Ann");
		const [widget, other] = [await widgetIn(), await widgetIn("Other")];
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await frame.present({ json: "1" }, ctx);
			const before = await until(ref.present!, (rows) => rows[0]?.value === 1, within("listed", ctx));
			// The same report again, and a state change: nothing `present` shows.
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await ref.changeState!({ ops: [["s", ["n"], 1]] }, ctx);
			await until(ref.widgetState!, ({ revision }) => revision === 1, within("the state", ctx));
			assert.ok(Object.is(ref.present!.value, before), "the same rows after a report that changed nothing");
			await withFrame(ann, other, frameId("f2"), async (theirs, otherRef, octx) => {
				await theirs.seen({ width: 2, height: 2, visible: true }, octx);
				await theirs.present({ json: '"there"' }, octx);
				await until(otherRef.present!, (rows) => rows[0]?.value === "there", within("the other's value", octx));
				assert.ok(Object.is(ref.present!.value, before), "another widget's frame and value make no new array");
			});
			await frame.present({ json: "2" }, ctx);
			await until(ref.present!, (rows) => rows[0]?.value === 2, within("a change of its own", ctx));
			assert.ok(!Object.is(ref.present!.value, before), "a change of its own: new rows");
		});
	});
});

/** The frame hub's live values of `widget`'s frames (`undefined`: none set). */
async function valuesOf(widget: WidgetId) {
	const values = (await n.host.get(OpenFrames, {}, context)).values.value;
	return Object.hasOwn(values, widget) ? values[widget] : undefined;
}

describe("a frame's live value", () => {
	it("is ignored before the frame's first report and once it closed", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			await frame.present({ json: '"early"' }, ctx);
			assert.equal(await valuesOf(widget), undefined, "no claim yet: nobody to show it to");
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			const [row] = await until(ref.present!, (rows) => rows.length === 1, within("listed", ctx));
			assert.equal(row?.value, null, "the early value was dropped");
			await frame.present({ json: '"set"' }, ctx);
			assert.deepEqual(await valuesOf(widget), { f1: "set" });
			await frame.closed(ctx);
			assert.equal(await valuesOf(widget), undefined, "gone with the close");
			await frame.present({ json: '"late"' }, ctx);
			assert.equal(await valuesOf(widget), undefined, "closed: ignored");
			await until(ref.present!, (rows) => rows.length === 0, within("closed", ctx));
		});
	});

	it("is cleared by `null`", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await frame.present({ json: '{"x":1}' }, ctx);
			assert.deepEqual(await valuesOf(widget), { f1: { x: 1 } });
			await frame.present({ json: "null" }, ctx);
			assert.equal(await valuesOf(widget), undefined);
			const [row] = await until(ref.present!, (rows) => rows[0]?.value === null, within("cleared", ctx));
			assert.equal(row?.frame, "f1", "still listed");
		});
	});

	it("goes when the frame's hold ends without a close", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		await withFrame(ann, widget, frameId("f1"), async (frame, _ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await frame.present({ json: '"here"' }, ctx);
		});
		await eventually(
			() => valuesOf(widget),
			(values) => values === undefined,
		);
		await asEditor(widget, (ref, ctx) => until(ref.present!, (rows) => rows.length === 0, within("nobody", ctx)));
	});

	// Astra, review round 3: a frame's claim matched its widget and person only, so another frame of the same person kept
	// a dropped frame's claim, report and value.
	it("goes with its frame's hold while another frame of the same person stays", async () => {
		const ann = await n.person("Ann");
		const widget = await widgetIn();
		const [f1, f2] = [frameId("f1"), frameId("f2")];
		await withFrame(ann, widget, f1, async (frame, ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await frame.present({ json: '"one"' }, ctx);
			// A second frame of Ann's, its hold ending without a close (a tab gone).
			await withFrame(ann, widget, f2, async (second, _ref, sctx) => {
				await second.seen({ width: 2, height: 2, visible: true }, sctx);
				await second.present({ json: '"two"' }, sctx);
			});
			await eventually(
				() => valuesOf(widget),
				(values) => values !== undefined && !Object.hasOwn(values, "f2"),
			);
			assert.deepEqual(await valuesOf(widget), { f1: "one" });
			const rows = await until(ref.present!, (now) => now.length === 1, within("Ann's first frame alone", ctx));
			assert.deepEqual([rows[0]?.frame, rows[0]?.value], ["f1", "one"]);
			const claims = (await n.host.get(OpenFrames, {}, context)).claims.value;
			assert.deepEqual(Object.keys(claims), ["f1"], "the second frame's claim gone");
			assert.deepEqual(await ref.run!({ frame: f2, code: "return 1" }, ctx), {
				ok: false,
				error: "html-widgets: no open frame f2 of this widget (frames lists the open ones)",
			});
		});
	});

	it("is refused from another hold of the frame's id, and for text that is no JSON", async () => {
		const [ann, bo] = [await n.person("Ann"), await n.person("Bo")];
		const [widget, other] = [await widgetIn(), await widgetIn("Other")];
		const f1 = frameId("f1");
		await withFrame(ann, widget, f1, async (frame, _ref, ctx) => {
			await frame.seen({ width: 1, height: 1, visible: true }, ctx);
			await frame.present({ json: '"Ann\'s"' }, ctx);
			await refused(frame.present({ json: "{nope" }, ctx), "invalid");
			await withFrame(bo, widget, f1, (taken, _bref, bctx) => refused(taken.present({ json: '"Bo\'s"' }, bctx)));
			await withFrame(ann, other, f1, (elsewhere, _oref, octx) =>
				refused(elsewhere.present({ json: '"elsewhere"' }, octx)),
			);
			assert.deepEqual(await valuesOf(widget), { f1: "Ann's" });
			assert.equal(await valuesOf(other), undefined);
		});
	});
});
