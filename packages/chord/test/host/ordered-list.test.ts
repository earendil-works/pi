// Lists over an ordered source (`self.list(name, ref.rows, { first })`, `ordered-list.ts`; ERNDL-1317, design §11
// "Lists over an ordered source"): a reference's ordered member's rows from the start through one end, kept by the
// provider in memory. Rows arriving in front and between join, behind the end they do not; `more` reads the source's
// rows at its call; `moreAfter` is exact; a paused list lets its source go; the list's object and the provider restart
// through the kept end; a failure keeps the last rows and the next value heals; screens of one provider share one
// source; a list over the object's own source and a re-exposed ordered member are refused. Over a source of the owner's
// values (ERNDL-1381), a `project` that throws fails the lists it was making rows for, as a list's mapping. Over a
// changing input (ERNDL-1399), a new input starts the window again from a first page within the same list. A whole list
// (ERNDL-1411, no options) shows every row from its first value, with no end and no `more`.

import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../src/context/index.ts";
import { hostKind, listOf, local, method, type OrderedRows, ordered, remote, str } from "../../src/contracts/index.ts";
import { applyImmutable, type Op } from "../../src/delta/index.ts";
import {
	createHost,
	defineFacet,
	type FollowAttach,
	type FollowAttachment,
	type FollowObserver,
	type Host,
	type HostError,
	type OrderedValueObserver,
} from "../../src/host/index.ts";
import { ListRequests, type OrderedRead } from "../../src/host/list-requests.ts";
import { OrderedList } from "../../src/host/ordered-list.ts";
import type { ReferenceOrdered } from "../../src/host/ordered-member.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import { constant } from "../../src/state/index.ts";
import { Batch } from "../../src/state/internal.ts";
import {
	valuesOf as callValues,
	changesOf,
	delivered,
	expectCollected,
	fakeTimers,
	flushed,
	following,
	metered,
	transported,
} from "../support.ts";
import {
	idsOf,
	orderedWorld,
	Row,
	Rows,
	Runtime,
	row,
	rowsOf,
	Screen,
	Searched,
	SearchScreen,
	Source,
	screenPlugin,
	searchedPlugin,
	searchedWorld,
	searchScreenPlugin,
	slicesOf,
	sourcePlugin,
} from "./fixtures/ordered.ts";
import { projectedWorld } from "./fixtures/records.ts";

/** A world of one group "g" over `rows`, pages of `first`. */
async function world(rows: string, first: number) {
	const runtime = new Runtime(rowsOf(rows));
	const runtimes = new Map([["g", runtime]]);
	return { runtime, runtimes, ...(await orderedWorld(runtimes, first)) };
}

describe("rows through one end", () => {
	it("shows a first page and joins rows in front and between, not behind the end", async () => {
		const w = await world("bdfhj", 3);
		const screen = await w.screen("v");
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["bdf", true]);
		w.runtime.set([...w.runtime.rows, row("a"), row("e"), row("g"), row("z")]);
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abdef");
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("loses a row only when it left the source or moved behind the end", async () => {
		const w = await world("abcdef", 4);
		const screen = await w.screen("v");
		w.runtime.set(rowsOf("abdef"));
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abd");
		w.runtime.set([row("a"), row("b"), { ...row("d"), name: "zz" }, row("e"), row("f")]);
		await delivered();
		expect(idsOf(screen.list.value)).toBe("ab");
		await w.host.close(context);
	});

	it("takes in a row put in where a removal across the end stopped, as a change of split splices tells it", async () => {
		const w = await world("abcd", 2);
		const screen = await w.screen("v");
		const aa = row("aa");
		const ops: Op[] = [
			["p", [], 1, 2, []],
			["p", [], 1, 0, [aa]],
		];
		const after = [row("a"), aa, row("d")];
		expect(applyImmutable(w.runtime.rows, ops)).toEqual(after);
		w.runtime.change(after, ops);
		await delivered();
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["aaa", true]);
		await w.host.close(context);
	});

	it("takes a change whole when a splice is followed by another op kind or an overlapping splice", async () => {
		const w = await world("abcde", 2);
		const screen = await w.screen("v");
		for (const op of [
			["s", [0, "name"], "A"],
			["p", [], 0, 1, [row("0")]],
		] as Op[]) {
			const ops: Op[] = [["p", [], 4, 1, [row("z")]], op];
			const after = applyImmutable(w.runtime.rows, ops) as Row[];
			w.runtime.change(after, ops);
			await delivered();
			expect(screen.list.value.rows).toEqual(after.slice(0, 2));
		}
		await w.host.close(context);
	});

	it("sends one frame per change, the splices and a changed row's own diff", async () => {
		const w = await world("abcdef", 3);
		const screen = await w.screen("v");
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(call.ops);
		});
		w.runtime.set([...w.runtime.rows, row("Ab")]);
		await delivered();
		w.runtime.set(w.runtime.rows.map((each) => (each.id === "b" ? { ...each, name: "bb" } : each)));
		await delivered();
		// Two calls in one turn are one batch: one frame.
		w.runtime.set([...w.runtime.rows, row("A")]);
		w.runtime.set(w.runtime.rows.filter((each) => each.id !== "a"));
		await delivered();
		expect(frames).toEqual([
			[["p", ["rows"], 0, 0, [row("Ab")]]],
			[["a", ["rows", 2, "name"], "b"]],
			[
				["p", ["rows"], 0, 0, [row("A")]],
				["p", ["rows"], 2, 1, []],
			],
		]);
		await w.host.close(context);
	});

	it("knows exactly whether rows follow: moreAfter turns with the rows behind the end", async () => {
		const w = await world("abcd", 2);
		const screen = await w.screen("v");
		expect(screen.list.value.moreAfter).toBe(true);
		w.runtime.set(rowsOf("ab"));
		await delivered();
		expect(screen.list.value.moreAfter).toBe(false);
		w.runtime.set(rowsOf("abz"));
		await delivered();
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["ab", true]);
		await w.host.close(context);
	});
});

describe("more", () => {
	it("reads the next page from the source's rows now, the end gone when none follows", async () => {
		const w = await world("abcdefg", 3);
		const screen = await w.screen("v");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcdef");
		// A row arriving behind the end now joins the window it falls in.
		w.runtime.set([...w.runtime.rows, row("dd")]);
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abcdddef");
		await screen.more(context);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["abcdddefg", false]);
		// Showing every row now: a row behind joins.
		w.runtime.set([...w.runtime.rows, row("z")]);
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abcdddefgz");
		// Nothing to extend: answered at once.
		expect(await screen.more(context)).toBeNull();
		await w.host.close(context);
	});

	it("serves two calls in one turn with two pages, each resolving once its rows show", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		await Promise.all([screen.more(context), screen.more(context)]);
		expect(idsOf(screen.list.value)).toBe("abcdef");
		await w.host.close(context);
	});
});

describe("demand", () => {
	it("attaches the source only while a list reads it, and opens a first page when read again", async () => {
		const w = await world("abcdef", 2);
		const screen = await w.host.get(Screen, { view: "v", group: "g" }, context);
		await flushed();
		expect(w.runtime.attaches).toBe(0);
		const watch = await screen.list.watch(context);
		watch.start(async () => {});
		expect(w.runtime.attaches).toBe(1);
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		await watch.stop();
		await flushed();
		await flushed();
		expect(w.runtime.attached).toEqual([]);
		const again = await screen.list.watch(context);
		again.start(async () => {});
		expect(idsOf(again.value as never)).toBe("ab");
		expect(w.runtime.attaches).toBe(2);
		await w.host.close(context);
	});

	it("answers a paused list's more with null and asks nothing: read again, it is a first page (D3)", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.host.get(Screen, { view: "v", group: "g" }, context);
		const watch = await screen.list.watch(context);
		watch.start(async () => {});
		await screen.more(context);
		await watch.stop();
		await flushed();
		await flushed();
		expect(w.runtime.attached).toEqual([]);
		expect(await screen.more(context)).toBeNull();
		expect(await screen.more(context)).toBeNull();
		const again = await screen.list.watch(context);
		again.start(async () => {});
		expect(idsOf(again.value as never)).toBe("ab");
		await w.host.close(context);
	});

	it("answers a more with null at once on a list paused in its provider's gap: followed again, a first page (D3)", async () => {
		const runtime = new Runtime(rowsOf("abcdefgh"));
		const [opening, opened] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const provider = (slow: boolean) => ({
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_params, self) => {
					// The successor waits in its open: the list's window retired with the old attempt, a gap.
					if (slow) {
						self.open(
							async () => {
								opening.resolve();
								await opened.promise;
								return null;
							},
							() => {},
						);
					}
					return { rows: self.ordered<Row>(runtime.attach), touch: async () => null };
				}),
			),
		});
		const screens = screenPlugin(2, { sources: 0, screens: 0 });
		const host: Host = createHost({ onError: () => {} });
		await host.load([provider(false), screens], context);
		const screen = await host.get(Screen, { view: "v", group: "g" }, context);
		const watch = await screen.list.watch(context);
		watch.start(async () => {});
		await flushed();
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		const reloaded = host.reload([provider(true), screens], context);
		await opening.promise;
		await flushed();
		await watch.stop();
		await flushed();
		await flushed();
		let answered = false;
		const more = screen.more(context).then(() => {
			answered = true;
		});
		await delivered();
		expect(answered, "a paused list's more answers at once").toBe(true);
		opened.resolve();
		await reloaded;
		await more;
		const again = await screen.list.watch(context);
		again.start(async () => {});
		await flushed();
		await delivered();
		expect(idsOf(again.value as never), "followed again: a first page").toBe("ab");
		await again.stop();
		await host.close(context);
	});

	it("shares one source between the screens of one provider object, a window each", async () => {
		const { context: counting, counts } = await metered();
		const runtime = new Runtime(rowsOf("abcdef"));
		const other = new Runtime(rowsOf("xyz"));
		const runtimes = new Map([
			["g", runtime],
			["h", other],
		]);
		const w = await orderedWorld(runtimes, 2);
		const screens = await Promise.all(Array.from({ length: 30 }, (_, at) => w.screen(`v${at}`)));
		const third = await w.screen("w", "h");
		expect(runtime.attaches).toBe(1);
		expect(other.attaches).toBe(1);
		expect(w.counts.sources).toBe(2);
		await screens[0]!.more(context);
		expect(idsOf(screens[0]!.list.value)).toBe("abcd");
		expect(idsOf(screens[1]!.list.value)).toBe("ab");
		expect(idsOf(third.list.value)).toBe("xy");
		void counting;
		void counts;
		await w.host.close(context);
	});
});

describe("restarts", () => {
	it("opens the list's object's successor through the kept end, exactly", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		await screen.more(context);
		w.runtime.set(rowsOf("abdefgh"));
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abd");
		const factories = w.counts.screens;
		await w.host.reload([w.plugins.source, screenPlugin(2, w.counts)], context);
		await flushed();
		// Staging's rehearsal and the successor.
		expect(w.counts.screens).toBe(factories + 2);
		expect(idsOf(screen.list.value)).toBe("abd");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abdef");
		await w.host.close(context);
	});

	it("opens a first page when its object's successor reads another provider object of the same type", async () => {
		const runtimes = new Map([
			["g", new Runtime(rowsOf("abcdef"))],
			["h", new Runtime(rowsOf("bcdefg"))],
		]);
		const w = await orderedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		const toH = {
			name: "@test/screen",
			facet: defineFacet((h) =>
				h.serve(Screen, (_params, self) => {
					const list = self.list("rows", self.get(Source, { group: "h" }).rows, { first: 2 });
					return { list: list.value, more: (ctx) => list.more(ctx) };
				}),
			),
		};
		await w.host.reload([w.plugins.source, toH], context);
		await flushed();
		expect(runtimes.get("h")!.attaches).toBe(1);
		expect(idsOf(screen.list.value)).toBe("bc");
		await w.host.close(context);
	});

	it("opens a first page when its object's successor reads another ordered member of the same provider", async () => {
		const Pair = local("app.pair", { version: 1, params: {}, members: { rows: Rows, others: Rows } });
		const rows = new Runtime(rowsOf("abcdef"));
		const others = new Runtime(rowsOf("abcdef"));
		const reading = (member: "rows" | "others") => ({
			name: "@test/screen",
			facet: defineFacet((h) =>
				h.serve(Screen, (_params, self) => {
					const list = self.list("rows", self.get(Pair, {})[member], { first: 2 });
					return { list: list.value, more: (ctx) => list.more(ctx) };
				}),
			),
		});
		const pair = {
			name: "@test/pair",
			facet: defineFacet((h) =>
				h.serve(Pair, (_params, self) => ({
					rows: self.ordered<Row>(rows.attach),
					others: self.ordered<Row>(others.attach),
				})),
			),
		};
		const host: Host = createHost({ onError: () => {} });
		await host.load([pair, reading("rows")], context);
		const screen = await following(await host.get(Screen, { view: "v", group: "g" }, context), "list");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		await host.reload([pair, reading("others")], context);
		await flushed();
		expect(others.attaches).toBe(1);
		expect(idsOf(screen.list.value)).toBe("ab");
		await host.close(context);
	});

	it("keeps an end that went with no row behind it across its object's restart: rows behind join after it", async () => {
		const w = await world("abcd", 2);
		const screen = await w.screen("v");
		w.runtime.set(rowsOf("ab"));
		await delivered();
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["ab", false]);
		// Nothing behind the end: no frame, the end goes.
		await screen.more(context);
		await w.host.reload([w.plugins.source, screenPlugin(2, w.counts)], context);
		await flushed();
		w.runtime.set(rowsOf("abz"));
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abz");
		await w.host.close(context);
	});

	it("keeps the rows while its provider restarts, serves a more asked meanwhile, and switches in one frame", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(call.ops);
		});
		const gate = Promise.withResolvers<void>();
		w.runtime.gate = gate.promise;
		const reloaded = w.host.reload([sourcePlugin(w.runtimes, w.counts), w.plugins.screen], context);
		await reloaded;
		await flushed();
		expect(w.runtime.attaches).toBe(2);
		expect(idsOf(screen.list.value)).toBe("ab");
		const asked = screen.more(context);
		w.runtime.rows = [row("A"), ...w.runtime.rows];
		gate.resolve();
		await asked;
		expect(idsOf(screen.list.value)).toBe("Aabcd");
		expect(frames).toHaveLength(1);
		expect(w.runtime.attached).toHaveLength(1);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});
});

describe("restarts of both", () => {
	it("opens the successors' list through the kept end once the new source has rows, in one frame", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		await screen.more(context);
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(call.ops);
		});
		const gate = Promise.withResolvers<void>();
		w.runtime.gate = gate.promise;
		await w.host.reload([sourcePlugin(w.runtimes, w.counts), screenPlugin(2, w.counts)], context);
		await flushed();
		expect(idsOf(screen.list.value)).toBe("abcd");
		w.runtime.rows = [...rowsOf("Aabc"), ...rowsOf("defgh")];
		gate.resolve();
		await flushed();
		await delivered();
		expect(idsOf(screen.list.value)).toBe("Aabcd");
		expect(frames).toHaveLength(1);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("activates a successor whose wanted list waits for its source's first rows only once they came", async () => {
		const w = await world("abcdef", 2);
		const screen = await w.screen("v");
		const gate = Promise.withResolvers<void>();
		w.runtime.gate = gate.promise;
		const states: string[] = [];
		const watching = await screen.state.watch(context);
		watching.start(async (call) => {
			if (call.kind === "value") states.push(call.value.kind);
		});
		await w.host.reload([sourcePlugin(w.runtimes, w.counts), screenPlugin(2, w.counts)], context);
		await flushed();
		// The list's holder follows it: the successor opens it at its reader step and waits there.
		expect(screen.state.value.kind).toBe("loading");
		gate.resolve();
		await flushed();
		await delivered();
		expect(screen.state.value.kind).toBe("live");
		expect(states.at(-1)).toBe("live");
		expect(idsOf(screen.list.value)).toBe("ab");
		await watching.stop();
		await w.host.close(context);
	});

	it("opens a first page when the member's order changed", async () => {
		const RowsDown = ordered(Row, { key: ["id"], order: ["hidden", "name"], direction: "desc" });
		const SourceV2 = local("app.source", {
			version: 2,
			params: { group: str() },
			members: { rows: RowsDown, touch: method() },
		});
		const ScreenV2 = local("app.screen", {
			version: 2,
			params: { view: str(), group: str() },
			members: { list: listOf(Row), more: method() },
		});
		const w = await world("abcdef", 2);
		const screen = await w.screen("v");
		await screen.more(context);
		const down = new Runtime();
		down.rows = rowsOf("fedcba");
		const plugins = [
			{
				name: "@test/source",
				facet: defineFacet((h) =>
					h.serve(SourceV2, (_params, self) => ({
						rows: self.ordered<Row>(down.attach),
						touch: async () => null,
					})),
				),
			},
			{
				name: "@test/screen",
				facet: defineFacet((h) =>
					h.serve(ScreenV2, ({ group }, self) => {
						const list = self.list("rows", self.get(SourceV2, { group }).rows, { first: 2 });
						return { list: list.value, more: (ctx) => list.more(ctx) };
					}),
				),
			},
		];
		await w.host.reload(plugins, context);
		const next = await following(await w.host.get(ScreenV2, { view: "v", group: "g" }, context), "list");
		expect(idsOf(next.list.value)).toBe("fe");
		screen.release();
		await w.host.close(context);
	});
});

describe("failures", () => {
	fakeTimers();

	it("keeps its rows while its source failed; a more with an end rejects and its page is read at the heal", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		const calls: string[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			calls.push(call.kind);
		});
		w.runtime.fail(new Error("index down"));
		await vi.advanceTimersByTimeAsync(0);
		expect(calls).toEqual(["failed"]);
		expect(w.errors.map((error) => error.kind)).toEqual(["follow_failed"]);
		await expect(screen.more(context)).rejects.toThrow("index down");
		w.runtime.set(rowsOf("Xabcdefgh"));
		await vi.advanceTimersByTimeAsync(0);
		// Through the end (X, a, b) and the page the rejected call asked.
		expect(idsOf(screen.list.value)).toBe("Xabcd");
		expect(calls).toEqual(["failed", "value"]);
		await w.host.close(context);
	});

	it("reads a more asked after its provider's successor failed to attach behind the kept end, at the heal", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		w.runtime.refuse = "reject";
		await w.host.reload([sourcePlugin(w.runtimes, w.counts), w.plugins.screen], context);
		await vi.advanceTimersByTimeAsync(0);
		await expect(screen.more(context)).rejects.toThrow("the index is down");
		w.runtime.refuse = "no";
		await vi.advanceTimersByTimeAsync(1_000);
		expect(idsOf(screen.list.value)).toBe("abcdef");
		await w.host.close(context);
	});

	it("rejects a more on a list whose path failed (no window to read), as the SQL list does", async () => {
		const w = await world("abcd", 2);
		const ref = await w.host.get(Source, { group: "g" }, context);
		const kept = {
			name: "rows",
			pages: { kind: "pages", first: 2 } as const,
			memory: { memory: { kind: "none" } as const },
			serving: () => true,
		};
		const owner = { label: "app.screen", report: () => {} };
		const list = new OrderedList(
			new Batch(() => {}, undefined),
			owner,
			ref.rows as unknown as ReferenceOrdered,
			kept,
		);
		// What a reader does when its path failed (the provider failed or ended): the list fails, its windows closed.
		list.fail(new Error("the provider broke"), context);
		await expect(list.more(context)).rejects.toThrow("the provider broke");
		list.detach(new Error("ended"));
		await w.host.close(context);
	});

	it("rejects a more at once on a failed list without an end", async () => {
		const w = await world("ab", 5);
		const screen = await w.screen("v");
		w.runtime.fail(new Error("index down"));
		await vi.advanceTimersByTimeAsync(0);
		await expect(screen.more(context)).rejects.toThrow("index down");
		await w.host.close(context);
	});

	it("attaches again after the backoff when its attachment failed, healing the lists", async () => {
		const runtime = new Runtime(rowsOf("abcd"));
		runtime.refuse = "reject";
		const w = await orderedWorld(new Map([["g", runtime]]), 2);
		const screen = await w.host.get(Screen, { view: "v", group: "g" }, context);
		let opened = false;
		const watching = screen.list.watch(context).then((watch) => {
			opened = true;
			return watch;
		});
		await vi.advanceTimersByTimeAsync(0);
		// The watch waits through the failure (ERNDL-1797), following the list meanwhile, so the source retries.
		expect(opened).toBe(false);
		expect(() => screen.list.value).toThrow("the index is down");
		expect(w.errors.map((error) => error.kind)).toEqual(["follow_failed"]);
		runtime.refuse = "no";
		await vi.advanceTimersByTimeAsync(1_000);
		const watch = await watching;
		expect([idsOf(watch.value), idsOf(screen.list.value)]).toEqual(["ab", "ab"]);
		await w.host.close(context);
	});

	// Astra, ERNDL-1797 review round 1: the list told its failure, a value and a failure in one batch give it a last
	// value with no second failure call.
	it("opens a watch waiting through its first failure when a value and a failure in one turn give it a last value", async () => {
		const runtime = new Runtime(rowsOf("a"));
		const attach = runtime.attach;
		// The first attachment fails at once: the list's first outcome is a failure.
		Object.assign(runtime, {
			attach: async (...args: Parameters<typeof attach>) => {
				const attached = await attach(...args);
				runtime.fail(new Error("fail 1"));
				return attached;
			},
		});
		const w = await orderedWorld(new Map([["g", runtime]]), 2);
		const screen = await w.host.get(Screen, { group: "g", view: "v" }, context);
		let opened: unknown = "pending";
		const watching = screen.list.watch(context).then((watch) => {
			opened = watch.value;
			return watch;
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(opened).toBe("pending");
		expect(() => screen.list.value).toThrow("fail 1");
		// One turn, one batch: the rows, then a failure.
		runtime.set(rowsOf("b"));
		runtime.fail(new Error("fail 2"));
		const watch = await watching;
		expect(watch.value).toEqual({ rows: rowsOf("b"), moreAfter: false });
		expect(() => screen.list.value).toThrow("fail 2");
		expect((await screen.list.watch(context)).value).toEqual(watch.value);
		await w.host.close(context);
	});

	// Astra, ERNDL-1797 review round 1: what ten watches waiting on a failed list cost.
	it("retries once per backoff for any number of waiting watches, reports once, and stops when the last is cancelled", async () => {
		const runtime = new Runtime(rowsOf("a"));
		runtime.refuse = "reject";
		const w = await orderedWorld(new Map([["g", runtime]]), 2);
		const screen = await w.host.get(Screen, { group: "g", view: "v" }, context);
		const cancelled = withCancel(context);
		const waiting = Array.from({ length: 10 }, () => screen.list.watch(cancelled.context).catch(() => "cancelled"));
		await vi.advanceTimersByTimeAsync(0);
		for (const [at, seconds] of [1, 2, 4, 8, 16, 32, 60, 60].entries()) {
			expect(runtime.attaches).toBe(at + 1);
			await vi.advanceTimersByTimeAsync(seconds * 1000);
		}
		expect(runtime.attaches).toBe(9);
		expect(w.errors.map((error) => error.kind)).toEqual(["follow_failed"]);
		cancelled.cancel(new Error("cancelled"));
		expect(await Promise.all(waiting)).toEqual(Array.from({ length: 10 }, () => "cancelled"));
		await vi.advanceTimersByTimeAsync(120_000);
		expect(runtime.attaches).toBe(9);
		await w.host.close(context);
	});
});

/** A runtime that makes a new array of its rows for each attachment (`made`) and keeps every observer (`kept`). */
class Fresh extends Runtime {
	readonly made: WeakRef<object>[] = [];
	readonly kept: FollowObserver<unknown>[] = [];

	override readonly attach = async (observer: FollowObserver<unknown>): Promise<FollowAttachment<Row[]>> => {
		this.kept.push(observer);
		const rows = [...this.rows];
		this.made.push(new WeakRef(rows));
		return { value: rows, detach: () => {} };
	};
}

/** Runtimes by the words searched: "" the start, each other one a runtime of its own. */
function searches(byWords: Record<string, string>): Map<string, Runtime> {
	return new Map(Object.entries(byWords).map(([words, rows]) => [words, new Runtime(rowsOf(rows))]));
}

describe("over a changing input (ERNDL-1399)", () => {
	fakeTimers();

	it("starts a list that showed every row again at a first page of the new input, the rest reachable", async () => {
		// Astra's repro: every row loaded, then a search whose rows all sort before the old end.
		const runtimes = searches({ "": "abcdefgh", same: "abcdef" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		for (let at = 0; at < 4; at++) await screen.more(context);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["abcdefgh", false]);
		await screen.search("same", context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["ab", true]);
		await screen.more(context);
		await screen.more(context);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["abcdef", false]);
		// Back to the start: a first page of it, not the end it had.
		await screen.search("", context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["ab", true]);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("shows the rows of the input before until the new input's first value, then switches in one frame", async () => {
		const runtimes = searches({ "": "abcdef", x: "wxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.more(context);
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(call.value);
		});
		const gate = Promise.withResolvers<void>();
		runtimes.get("x")!.gate = gate.promise;
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), frames]).toEqual(["abcd", []]);
		gate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(frames).toEqual([{ rows: rowsOf("wx"), moreAfter: true }]);
		await w.host.close(context);
	});

	it("reads a more asked while the new input attaches as a page of it", async () => {
		const runtimes = searches({ "": "abcdef", x: "stuvwxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		const gate = Promise.withResolvers<void>();
		runtimes.get("x")!.gate = gate.promise;
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		let answered = false;
		const more = screen.more(context).then(() => {
			answered = true;
		});
		await vi.advanceTimersByTimeAsync(0);
		expect([answered, idsOf(screen.list.value)]).toEqual([false, "ab"]);
		gate.resolve();
		await more;
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["stuv", true]);
		await w.host.close(context);
	});

	it("drops the requests asked of the input before: their calls go on, the new input shows a first page", async () => {
		const runtimes = searches({ "": "abcdef", x: "stuvwxyz" });
		runtimes.get("")!.gate = new Promise(() => {});
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.host.get(SearchScreen, { view: "v", group: "g" }, context);
		const watched = following(screen, "list");
		await vi.advanceTimersByTimeAsync(0);
		// The start never attaches: a more asked of it waits.
		const more = screen.more(context);
		await screen.search("x", context);
		await more;
		await watched;
		expect(idsOf(screen.list.value)).toBe("st");
		await w.host.close(context);
	});

	it("lets go of the input before's attachment before the new one attaches: its calls reach no list", async () => {
		const runtimes = searches({ "": "abcdef", x: "wxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		const old = runtimes.get("")!;
		const [observation] = old.attached;
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		expect(w.log).toEqual(["attach ", "detach ", "attach x"]);
		expect(old.attached).toEqual([]);
		// The runtime calls the observer it kept: nothing reaches the list.
		observation!.observer.advance(
			{ kind: "value", value: rowsOf("A"), ops: [["r", rowsOf("A")]], retired: false },
			context,
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(idsOf(screen.list.value)).toBe("wx");
		await w.host.close(context);
	});

	it("never shows an input overtaken while it attaches; it is detached once it resolves", async () => {
		const runtimes = searches({ "": "abcdef", x: "wxyz", y: "mnop" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		const gate = Promise.withResolvers<void>();
		runtimes.get("x")!.gate = gate.promise;
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(idsOf(call.value));
		});
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		await screen.search("y", context);
		await vi.advanceTimersByTimeAsync(0);
		gate.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect([frames, runtimes.get("x")!.attached.length]).toEqual([["mn"], 0]);
		expect(w.log).toEqual(["attach ", "detach ", "attach x", "attach y", "detach x"]);
		await w.host.close(context);
	});

	it("changes nothing for an input set and set back in one turn", async () => {
		const runtimes = searches({ "": "abcdef", x: "wxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.more(context);
		const source = await w.host.get(Searched, { group: "g" }, context);
		await Promise.all([source.search("x", context), source.search("", context)]);
		await vi.advanceTimersByTimeAsync(0);
		expect([w.log, idsOf(screen.list.value)]).toEqual([["attach "], "abcd"]);
		source.release();
		await w.host.close(context);
	});

	it("fails the list with its last rows when the new input's attachment fails; its retry heals at a first page", async () => {
		const runtimes = searches({ "": "abcdef", x: "wxyz" });
		runtimes.get("x")!.refuse = "reject";
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.more(context);
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		expect(() => screen.list.value).toThrow("the index is down");
		expect(w.errors.map((error) => error.kind)).toEqual(["follow_failed"]);
		runtimes.get("x")!.refuse = "no";
		await vi.advanceTimersByTimeAsync(1_000);
		expect(idsOf(screen.list.value)).toBe("wx");
		await w.host.close(context);
	});

	it("heals a failed list with the new input's first page", async () => {
		const runtimes = searches({ "": "abcdef", x: "wxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		runtimes.get("")!.fail(new Error("index down"));
		await vi.advanceTimersByTimeAsync(0);
		expect(() => screen.list.value).toThrow("index down");
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["wx", true]);
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("wxyz");
		await w.host.close(context);
	});

	it("opens the list's object's successor through its kept end of the same input, exactly", async () => {
		const runtimes = searches({ "": "abcdef", x: "rstuvwxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("rstu");
		await w.host.reload([w.plugins.searched, searchScreenPlugin(2)], context);
		await vi.advanceTimersByTimeAsync(0);
		expect(idsOf(screen.list.value)).toBe("rstu");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("rstuvw");
		await w.host.close(context);
	});

	it("opens a first page of the initial input when the provider restarts: the input was its attempt's", async () => {
		const runtimes = searches({ "": "abcdef", x: "rstuvwxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		await screen.more(context);
		await w.host.reload([searchedPlugin(runtimes, w.log), w.plugins.screen], context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["ab", true]);
		await w.host.close(context);
	});

	it("lets go of the input before's rows once the new input shows (a kept observer holds none)", async () => {
		const runtimes = searches({ x: "wxyz" });
		const start = new Fresh(rowsOf("abcd"));
		runtimes.set("", start);
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		expect(idsOf(screen.list.value)).toBe("ab");
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), start.kept.length]).toEqual(["wx", 1]);
		vi.useRealTimers();
		await expectCollected(start.made[0]!);
		await w.host.close(context);
	});

	it("opens a first page of the initial input on the provider's restart, the input unchanged: it was the attempt's", async () => {
		const runtimes = searches({ "": "abcdef" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		await w.host.reload([searchedPlugin(runtimes, w.log), w.plugins.screen], context);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["ab", true]);
		await w.host.close(context);
	});

	it("reads a more asked right after a search in the same turn from the new input", async () => {
		const runtimes = searches({ "": "abcdef", x: "stuvwxyz" });
		const w = await searchedWorld(runtimes, 2);
		const screen = await w.screen("v");
		const searched = await w.host.get(Searched, { group: "g" }, context);
		await Promise.all([searched.search("x", context), screen.more(context)]);
		await vi.advanceTimersByTimeAsync(0);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["stuv", true]);
		searched.release();
		await w.host.close(context);
	});

	it("keeps nothing of an input a paused list read: the provider's input before is collected", async () => {
		let old: WeakRef<object> | undefined;
		const provider = {
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_params, self) => {
					const words = self.writable({ query: "", index: new Map<string, string>() });
					old = new WeakRef(words.value);
					return {
						rows: self.ordered(words, async () => ({ value: rowsOf("abc"), detach: () => {} })),
						touch: async () => {
							words.set({ query: "x", index: new Map() });
							return null;
						},
					};
				}),
			),
		};
		const host: Host = createHost({ onError: () => {} });
		await host.load([provider, screenPlugin(2, { sources: 0, screens: 0 })], context);
		const screen = await host.get(Screen, { group: "g", view: "v" }, context);
		const source = await host.get(Source, { group: "g" }, context);
		const watch = await screen.list.watch(context);
		watch.start(async () => {});
		expect(idsOf(screen.list.value)).toBe("ab");
		await watch.stop();
		await vi.advanceTimersByTimeAsync(0);
		await source.touch(context);
		await vi.advanceTimersByTimeAsync(0);
		vi.useRealTimers();
		await expectCollected(old!);
		expect(screen.state.value.kind).toBe("live");
		await host.close(context);
	});

	it("keeps nothing of the read a paused list's requests were asked of", async () => {
		const requests = new ListRequests();
		let read: OrderedRead | undefined = {
			kind: "ordered",
			provider: "p",
			member: "rows",
			order: Rows.data,
			input: {},
		};
		requests.reading(read);
		const ref = new WeakRef(read);
		read = undefined;
		requests.ended();
		vi.useRealTimers();
		await expectCollected(ref);
	});

	it("restarts a source of the owner's values over a changing input at a first page of the new input's projections", async () => {
		type Record = { readonly id: string; readonly name: string };
		const records = (names: string): Record[] => [...names].map((name) => ({ id: name, name }));
		const byInput: { [input: string]: Record[] } = { "": records("abcdef"), x: records("wxyz") };
		const { telemetry, counts } = await metered();
		const host: Host = createHost({ telemetry, onError: () => {} });
		const provider = {
			name: "@test/searched",
			facet: defineFacet((h) =>
				h.serve(Searched, (_params, self) => {
					const words = self.writable("");
					// Typed by its values: the attach's observer takes calls of records, `project` makes each one's row.
					const rows = self.ordered(
						words,
						async (input: string, _observer: OrderedValueObserver<Record>) => ({
							value: byInput[input]!,
							detach: () => {},
						}),
						{ project: (record: Record) => ({ id: record.id, name: record.name, hidden: false }) },
					);
					return {
						rows,
						search: async (input) => {
							words.set(input);
							return null;
						},
					};
				}),
			),
		};
		await host.load([provider, searchScreenPlugin(2)], context);
		const screen = await following(await host.get(SearchScreen, { view: "v", group: "g" }, context), "list");
		await screen.more(context);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["abcd", true]);
		const projected = counts()["chord.ordered.projected"] ?? 0;
		await screen.search("x", context);
		await vi.advanceTimersByTimeAsync(0);
		// A first page of the new input: its two records projected as they enter the window, none of the input before.
		expect([
			idsOf(screen.list.value),
			screen.list.value.moreAfter,
			(counts()["chord.ordered.projected"] ?? 0) - projected,
		]).toEqual(["wx", true, 2]);
		await host.close(context);
	});

	it("refuses an input that is no writable at activation and in a reload's staging, keeping the old code", async () => {
		const Bad = local("app.bad", { version: 1, params: {}, members: { rows: Rows } });
		const empty = async () => ({ value: [], detach: () => {} });
		const writable = defineFacet((h) =>
			h.serve(Bad, (_params, self) => ({ rows: self.ordered(self.writable(""), empty) })),
		);
		// Plugin code is bundled without type checks: a constant is no writable.
		const constant = defineFacet((h) =>
			h.serve(Bad, (_params, self) => ({ rows: self.ordered({ value: "x" } as never, empty) })),
		);
		const host: Host = createHost({ onError: () => {} });
		await host.load([{ name: "@test/bad", facet: constant }], context);
		await expect(host.get(Bad, {}, context)).rejects.toThrow("self.ordered(over, attach) takes a writable");
		await host.reload([{ name: "@test/bad", facet: writable }], context);
		const held = await host.get(Bad, {}, context);
		const report = await host.reload([{ name: "@test/bad", facet: constant }], context);
		expect(report.failed.map(({ error }) => (error as Error).message)).toEqual([
			expect.stringContaining("app.bad: self.ordered(over, attach) takes a writable as its input"),
		]);
		expect(held.state.value.kind).toBe("live");
		await host.close(context);
	});
});

describe("refusals", () => {
	it("refuses a list over its object's own ordered source", async () => {
		const Own = local("app.own", {
			version: 1,
			params: {},
			members: { rows: Rows, list: listOf(Row), more: method() },
		});
		const errors: HostError[] = [];
		const host: Host = createHost({ onError: (error) => errors.push(error) });
		const facet = defineFacet((h) =>
			h.serve(Own, (_params, self) => {
				const rows = self.ordered<Row>(new Runtime().attach);
				const list = self.list("rows", rows, { first: 2 });
				return { rows, list: list.value, more: (ctx) => list.more(ctx) };
			}),
		);
		await host.load([{ name: "@test/own", facet }], context);
		expect(errors.map((error) => (error.kind === "activation_failed" ? error.failure.error : error))).toEqual([
			expect.objectContaining({
				message: expect.stringContaining(
					"self.list reads a reference's ordered member, not this object's own self.ordered source",
				),
			}),
		]);
		await host.close(context);
	});

	it("refuses a facade re-exposing a reference's ordered member, and a member that is no ordered source", async () => {
		const Facade = local("app.facade", { version: 1, params: { group: str() }, members: { rows: Rows } });
		const runtime = new Runtime(rowsOf("ab"));
		const w = await orderedWorld(new Map([["g", runtime]]), 2);
		const facade = defineFacet((h) =>
			h.serve(Facade, ({ group }, self) => ({ rows: self.get(Source, { group }).rows })),
		);
		await w.host.reload([w.plugins.source, w.plugins.screen, { name: "@test/facade", facet: facade }], context);
		await expect(w.host.get(Facade, { group: "g" }, context)).rejects.toThrow(
			"rows: an ordered member is what self.ordered returned, not a reference's ordered member",
		);
		await w.host.close(context);
	});

	it("refuses an ordered member's implementation that another attempt's self.ordered made", async () => {
		const Thief = local("app.thief", { version: 1, params: {}, members: { rows: Rows } });
		let stolen: unknown;
		const host: Host = createHost({ onError: () => {} });
		const facet = defineFacet((h) => {
			h.serve(Source, (_params, self) => {
				stolen = self.ordered<Row>(new Runtime().attach);
				return { rows: stolen as never, touch: async () => null };
			});
			h.serve(Thief, () => ({ rows: stolen as never }));
		});
		await host.load([{ name: "@test/thief", facet }], context);
		await host.get(Source, { group: "g" }, context);
		await expect(host.get(Thief, {}, context)).rejects.toThrow(
			"rows: an ordered member is what this factory's self.ordered returned",
		);
		await host.close(context);
	});

	it("refuses a facade re-exposing an ordered member in a reload's staging, keeping the old code", async () => {
		const Facade = local("app.facade", { version: 1, params: { group: str() }, members: { rows: Rows } });
		const runtime = new Runtime(rowsOf("ab"));
		const w = await orderedWorld(new Map([["g", runtime]]), 2);
		const ownSource = defineFacet((h) =>
			h.serve(Facade, (_params, self) => ({ rows: self.ordered<Row>(runtime.attach) })),
		);
		await w.host.reload([w.plugins.source, w.plugins.screen, { name: "@test/facade", facet: ownSource }], context);
		const held = await w.host.get(Facade, { group: "g" }, context);
		const reexposing = defineFacet((h) =>
			h.serve(Facade, ({ group }, self) => ({ rows: self.get(Source, { group }).rows })),
		);
		const report = await w.host.reload(
			[w.plugins.source, w.plugins.screen, { name: "@test/facade", facet: reexposing }],
			context,
		);
		await flushed();
		expect(report.failed.map(({ error }) => (error as Error).message)).toEqual([
			expect.stringContaining(
				"rows: an ordered member is what self.ordered returned, not a reference's ordered member",
			),
		]);
		expect(held.state.value.kind).toBe("live");
		await w.host.close(context);
	});

	it("refuses in a reload's staging an ordered member another object's factory made, keeping the old code", async () => {
		const runtime = new Runtime(rowsOf("ab"));
		const w = await orderedWorld(
			new Map([
				["g", runtime],
				["h", runtime],
			]),
			2,
		);
		await w.host.get(Source, { group: "g" }, context);
		const held = await w.host.get(Source, { group: "h" }, context);
		// The factory of g keeps its own source, which h's then returns as its own.
		let kept: unknown;
		const stealing = defineFacet((h) =>
			h.serve(Source, ({ group }, self) => {
				if (group === "g") kept = self.ordered<Row>(runtime.attach);
				return { rows: kept as never, touch: async () => null };
			}),
		);
		const report = await w.host.reload([{ name: "@test/source", facet: stealing }, w.plugins.screen], context);
		await flushed();
		expect(report.failed.map(({ plugin, error }) => [plugin, (error as Error).message])).toEqual([
			[
				"@test/source",
				expect.stringContaining("rows: an ordered member is what this factory's self.ordered returned"),
			],
		]);
		expect(held.state.value.kind).toBe("live");
		await w.host.close(context);
	});

	it("refuses in a reload's staging a list over another factory's self.ordered source, keeping the old code", async () => {
		const w = await orderedWorld(new Map([["g", new Runtime(rowsOf("abc"))]]), 2);
		const held = await w.host.get(Screen, { view: "v", group: "g" }, context);
		// The source's factory keeps its own source, which the screen's factory (recorded after it) then lists.
		let kept: OrderedRows<Row> | undefined;
		const source = defineFacet((h) =>
			h.serve(Source, (_params, self) => {
				kept = self.ordered<Row>(new Runtime().attach);
				return { rows: kept, touch: async () => null };
			}),
		);
		const screen = defineFacet((h) =>
			h.serve(Screen, (_params, self) => {
				self.get(Source, { group: "g" });
				const list = self.list("rows", kept!, { first: 2 });
				return { list: list.value, more: (ctx) => list.more(ctx) };
			}),
		);
		const report = await w.host.reload(
			[
				{ name: "@test/source", facet: source },
				{ name: "@test/screen", facet: screen },
			],
			context,
		);
		await flushed();
		expect(report.failed.map(({ plugin }) => plugin)).toContain("@test/screen");
		expect(held.state.value.kind).toBe("live");
		await w.host.close(context);
	});

	it("refuses a list over its own source in a reload's staging, keeping the old code", async () => {
		const w = await world("ab", 2);
		await w.screen("v");
		const bad = {
			name: "@test/screen",
			facet: defineFacet((h) =>
				h.serve(Screen, (_params, self) => {
					const list = self.list("rows", self.ordered<Row>(new Runtime().attach), { first: 2 });
					return { list: list.value, more: (ctx) => list.more(ctx) };
				}),
			),
		};
		const report = await w.host.reload([w.plugins.source, bad], context);
		expect(report.failed.map(({ error }) => (error as Error).message)).toEqual([
			expect.stringContaining(
				"self.list reads a reference's ordered member, not this object's own self.ordered source",
			),
		]);
		await w.host.close(context);
	});
});

describe("over a link", () => {
	it("sends a remote list's frames as their splices", async () => {
		const Server = hostKind("server");
		const Board = remote("app.board", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { list: listOf(Row) },
			methods: { more: method() },
		});
		const runtime = new Runtime(rowsOf("bcdef"));
		const errors: HostError[] = [];
		const server: Host = createHost({
			address: Server(),
			principal: { kind: "server" },
			onError: (e) => errors.push(e),
		});
		const board = defineFacet((h) =>
			h.serve(Board, (_params, _principal, self) => {
				const list = self.list("rows", self.get(Source, { group: "g" }).rows, { first: 3 });
				return { list: list.value, more: (ctx) => list.more(ctx) };
			}),
		);
		await server.load(
			[sourcePlugin(new Map([["g", runtime]]), { sources: 0, screens: 0 }), { name: "@test/board", facet: board }],
			context,
		);
		const client: Host = createHost({ onError: (error) => errors.push(error) });
		await client.load([], context);
		const [up, down] = memoryLinkPair();
		server.accept(up, { principal: { kind: "owner" } }, context);
		client.connect(down, { principal: { kind: "server" } }, context);
		const held = await following(await client.get(Board, {}, context), "list");
		await transported();
		expect(idsOf(held.list.value)).toBe("bcd");
		runtime.set([...runtime.rows, row("a"), row("z")]);
		await transported();
		expect(idsOf(held.list.value)).toBe("abcd");
		await held.more(context);
		await transported();
		expect([idsOf(held.list.value), held.list.value.moreAfter]).toEqual(["abcdefz", false]);
		expect(errors).toEqual([]);
		held.release();
		await client.close(context);
		await server.close(context);
	});
});

describe("cost", () => {
	it("copies no row and sends no frame for a change behind every window", async () => {
		const runtime = new Runtime(Array.from({ length: 200 }, (_, at) => row(`r${String(at).padStart(3, "0")}`)));
		const { telemetry, counts } = await metered();
		const errors: HostError[] = [];
		const counted = { sources: 0, screens: 0 };
		const host: Host = createHost({ telemetry, onError: (error) => errors.push(error) });
		await host.load([sourcePlugin(new Map([["g", runtime]]), counted), screenPlugin(50, counted)], context);
		const screens = await Promise.all(
			Array.from({ length: 30 }, async (_, at) =>
				following(await host.get(Screen, { view: `v${at}`, group: "g" }, context), "list"),
			),
		);
		const frames: number[] = [];
		for (const screen of screens) {
			(await screen.list.watch(context)).start(async () => void frames.push(1));
		}
		const copied = counts()["chord.ordered.rows_copied"] ?? 0;
		runtime.set([...runtime.rows, row("zzz")]);
		await delivered();
		expect(counts()["chord.ordered.rows_copied"] ?? 0).toBe(copied);
		expect(frames).toEqual([]);
		// Inside every window: each copies its 50 rows once and sends one frame.
		runtime.set([...runtime.rows, row("a")]);
		await delivered();
		expect((counts()["chord.ordered.rows_copied"] ?? 0) - copied).toBe(30 * 51);
		expect(frames).toHaveLength(30);
		expect(counts()["chord.ordered.attaches"]).toBe(1);
		await host.close(context);
	});
});

describe("cost: op visits", () => {
	it("reads a change's splices once at the source, each window only up to the first past it", async () => {
		const rows = Array.from({ length: 128 }, (_, at) => row(String(at).padStart(3, "0")));
		const runtime = new Runtime(rows);
		const w = await orderedWorld(new Map([["g", runtime]]), 2);
		await Promise.all(Array.from({ length: 10 }, (_, at) => w.screen(`v${at}`)));
		const after = [...runtime.rows];
		const ops: Op[] = [];
		// 62 splices, every one behind every window's end (rows 0 and 1 shown).
		for (let at = 4; at < 128; at += 2) {
			const changed = { ...after[at]!, name: `${after[at]!.name}a` };
			after[at] = changed;
			ops.push(["p", [], at, 1, [changed]]);
		}
		let visits = 0;
		const counted = new Proxy(ops, {
			get(target, key) {
				if (typeof key === "string" && /^\d+$/.test(key)) visits++;
				return Reflect.get(target, key);
			},
		});
		runtime.change(after, counted);
		await flushed();
		// One pass over the ops at the source; the windows walk the splices it made, not the ops.
		expect(visits).toBe(ops.length);
		await w.host.close(context);
	});

	it("slices the new rows once per run several ops brought, whatever the lists, and not for one op's rows", async () => {
		const before = rowsOf("agmqz");
		const [b, d, h, j, s1] = [rowsOf("bc"), rowsOf("de"), rowsOf("hi"), rowsOf("jk"), rowsOf("st")];
		// b and d touch (one run of two ops), h and j too; s alone.
		const ops: Op[] = [
			["p", [], 1, 0, b],
			["p", [], 3, 0, d],
			["p", [], 6, 0, h],
			["p", [], 8, 0, j],
			["p", [], 12, 0, s1],
		];
		const after = applyImmutable(before, ops) as Row[];
		const { rows: counted, slices } = slicesOf(after);
		const runtime = new Runtime(before);
		const w = await orderedWorld(new Map([["g", runtime]]), 1);
		const screens = await Promise.all(Array.from({ length: 8 }, (_, at) => w.screen(`v${at}`)));
		runtime.change(counted, ops);
		await delivered();
		expect(screens.map((screen) => idsOf(screen.list.value))).toEqual(Array(8).fill("a"));
		expect(slices).toEqual([
			[1, 5],
			[6, 10],
		]);
		await w.host.close(context);
	});

	it("compares one row per window for a run put in at the windows' end, behind it", async () => {
		const w = await world("abz", 2);
		const screens = await Promise.all(Array.from({ length: 10 }, (_, at) => w.screen(`v${at}`)));
		let reads = 0;
		const run = Array.from(
			{ length: 62 },
			(_, at) =>
				new Proxy(row(`c${String(at).padStart(3, "0")}`), {
					get(target, key, receiver) {
						if (key === "name") reads++;
						return Reflect.get(target, key, receiver);
					},
				}),
		);
		// 62 rows in, each at the next place: of the rows before, every one at 2, every window's length.
		const ops: Op[] = run.map((each, at) => ["p", [], 2 + at, 0, [each]]);
		const [a, b, z] = w.runtime.rows;
		w.runtime.change([a!, b!, ...run, z!], ops);
		await delivered();
		expect(screens.every((screen) => idsOf(screen.list.value) === "ab")).toBe(true);
		expect(reads).toBe(screens.length);
		await w.host.close(context);
	});
});

describe("memory", () => {
	it("lets go of a released screen's window and list; its source lets go of its runtime", async () => {
		const w = await world("abcd", 2);
		// The released reference is not kept here: the last value it keeps goes with it.
		const list = await (async () => {
			const screen = await w.screen("v");
			const value = new WeakRef(screen.list.value as object);
			screen.release();
			return value;
		})();
		await flushed();
		await flushed();
		expect(w.runtime.attached).toEqual([]);
		await expectCollected(list);
		await w.host.close(context);
	});

	it("lets go of its closed host while a provider keeps an observer of an attachment that settled", async () => {
		const kept: FollowObserver<unknown>[] = [];
		let detaches = 0;
		const closedHost = async (attach: FollowAttach<Row[]>) => {
			const host = createHost({ onError: () => {} });
			const source = defineFacet((h) =>
				h.serve(Source, (_params, self) => ({ rows: self.ordered<Row>(attach), touch: async () => null })),
			);
			await host.load(
				[{ name: "@test/source", facet: source }, screenPlugin(2, { screens: 0, sources: 0 })],
				context,
			);
			await following(await host.get(Screen, { view: "v", group: "g" }, context), "list");
			await host.close(context);
			await flushed();
			return new WeakRef(host);
		};
		const host = await closedHost(async (observer) => {
			kept.push(observer);
			return { value: rowsOf("abc"), detach: () => void detaches++ };
		});
		expect([detaches, kept.length]).toEqual([1, 1]);
		// The observer holds its attachment's token, cut: neither the source nor anything of the host.
		await expectCollected(host);
		kept[0]!.end({ kind: "failed", error: "stale" });
	});

	it("lets go of a provider's source superseded while its own attachment is still pending", async () => {
		const host = createHost({ onError: () => {} });
		const made: WeakRef<object>[] = [];
		const screens = screenPlugin(2, { screens: 0, sources: 0 });
		const provider = (attach: FollowAttach<Row[]>) => ({
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_params, self) => {
					const source = self.ordered<Row>(attach);
					made.push(new WeakRef(source));
					return { rows: source, touch: async () => null };
				}),
			),
		});
		const rowsNow =
			(letters: string): FollowAttach<Row[]> =>
			async () => ({ value: rowsOf(letters), detach: () => {} });
		const gate = Promise.withResolvers<FollowAttachment<Row[]>>();
		let detaches = 0;
		await host.load([provider(rowsNow("abcd")), screens], context);
		const screen = await following(await host.get(Screen, { group: "g", view: "v" }, context), "list");
		// The second provider's attach answers a promise it settles later, keeping nothing of its observer.
		await host.reload([provider(() => gate.promise), screens], context);
		await flushed();
		const superseded = made.at(-1)!;
		await host.reload([provider(rowsNow("abce")), screens], context);
		await flushed();
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abce");
		// Its attachment has not settled: its settlement holds the attachment's token alone.
		await expectCollected(superseded);
		gate.resolve({ value: [], detach: () => void detaches++ });
		await flushed();
		expect(detaches).toBe(1);
		await host.close(context);
	});

	it("lets go of a retired provider's source while its successor's attachment is still pending", async () => {
		const runtime = new Runtime(rowsOf("abcdef"));
		const made: WeakRef<object>[] = [];
		const provider = () => ({
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_params, self) => {
					const rows = self.ordered<Row>(runtime.attach);
					made.push(new WeakRef(rows));
					return { rows, touch: async () => null };
				}),
			),
		});
		// The screens' plugin unchanged across the reload: only the provider restarts.
		const screens = screenPlugin(2, { sources: 0, screens: 0 });
		const host: Host = createHost({ onError: () => {} });
		await host.load([provider(), screens], context);
		const screen = await following(await host.get(Screen, { view: "v", group: "g" }, context), "list");
		const old = made.at(-1)!;
		const gate = Promise.withResolvers<void>();
		runtime.gate = gate.promise;
		await host.reload([provider(), screens], context);
		await flushed();
		expect(idsOf(screen.list.value)).toBe("ab");
		expect(runtime.attaches).toBe(2);
		await expectCollected(old);
		gate.resolve();
		await flushed();
		await host.close(context);
	});

	it("collects an ended provider attempt's source and its rows: a list's kept end holds neither", async () => {
		const runtime = new Runtime(rowsOf("abcd"));
		const made: WeakRef<object>[] = [];
		const provider = () => ({
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_params, self) => {
					const rows = self.ordered<Row>(runtime.attach);
					made.push(new WeakRef(rows));
					return { rows, touch: async () => null };
				}),
			),
		});
		const counts = { sources: 0, screens: 0 };
		const host: Host = createHost({ onError: () => {} });
		await host.load([provider(), screenPlugin(2, counts)], context);
		const screen = await following(await host.get(Screen, { view: "v", group: "g" }, context), "list");
		const first = made.at(-1)!;
		const rows = new WeakRef(runtime.rows);
		runtime.set(rowsOf("Aabcd"));
		await delivered();
		await host.reload([provider(), screenPlugin(2, counts)], context);
		await flushed();
		expect(idsOf(screen.list.value)).toBe("Aab");
		expect(first.deref()).not.toBe(made.at(-1)!.deref());
		await expectCollected(first, rows);
		await host.close(context);
	});
});

describe("a project that throws (ERNDL-1381)", () => {
	/** The messages of the host errors of `kind`. */
	const reports = (errors: readonly HostError[], kind: string) =>
		errors.filter((error) => error.kind === kind).map((error) => (error as { error: Error }).error.message);

	it("fails the list whose window it fills, keeping its last rows, reported once per episode; the next value heals it", async () => {
		const w = await projectedWorld(2);
		for (const id of "bdf") w.records.put({ id, name: id });
		const narrow = await following(await w.host.get(Screen, { view: "narrow", group: "records" }, context), "list");
		const wide = await w.host.get(Screen, { view: "wide", group: "records" }, context);
		const calls = changesOf(await wide.list.watch(context));
		await wide.more(context);
		await flushed();
		expect([idsOf(narrow.list.value), idsOf(wide.list.value)]).toEqual(["bd", "bdf"]);
		// "e", named to sort behind "f", enters only the wide window (the narrow one's splices stop before it): its
		// projection throws there, twice: one failure episode, one report.
		w.records.refused.add("e");
		w.records.put({ id: "e", name: "g" });
		w.records.put({ id: "e", name: "h" });
		await flushed();
		const told = callValues(calls);
		expect(told.at(-1)).toEqual({ failed: "no row for e" });
		expect(told.at(-2)).toMatchObject({ rows: [{ id: "b" }, { id: "d" }, { id: "f" }] });
		expect(idsOf(narrow.list.value)).toBe("bd");
		expect(reports(w.errors, "query_failed")).toEqual(["no row for e"]);
		// Fixed, the next value heals it, taken whole.
		w.records.refused.delete("e");
		w.records.put({ id: "a", name: "a" });
		await flushed();
		expect([idsOf(wide.list.value), idsOf(narrow.list.value)]).toEqual(["abdfe", "abd"]);
		// Throwing again is a new episode: reported again.
		w.records.refused.add("c");
		w.records.put({ id: "c", name: "i" });
		await flushed();
		expect(reports(w.errors, "query_failed")).toEqual(["no row for e", "no row for c"]);
		expect(reports(w.errors, "follow_failed")).toEqual([]);
		await w.host.close(context);
	});

	it("rejects a more whose page it fills and leaves the window as it was; the healed value reads its page", async () => {
		const w = await projectedWorld(2);
		for (const id of "bdfh") w.records.put({ id, name: id });
		const screen = await w.host.get(Screen, { view: "v", group: "records" }, context);
		const calls = changesOf(await screen.list.watch(context));
		await flushed();
		expect(idsOf(screen.list.value)).toBe("bd");
		w.records.refused.add("f");
		await expect(screen.more(context)).rejects.toThrow(/no row for f/);
		await flushed();
		// Its one call: the failure (no rows changed before it).
		expect(callValues(calls)).toEqual([{ failed: "no row for f" }]);
		w.records.refused.delete("f");
		w.records.put({ id: "a", name: "a" });
		await flushed();
		// The page asked while it failed is read by the value that heals it.
		expect(idsOf(screen.list.value)).toBe("abdfh");
		expect(reports(w.errors, "query_failed")).toEqual(["no row for f"]);
		await w.host.close(context);
	});

	it("leaves a source's failure to the source: reported once as its own, its lists quiet", async () => {
		const w = await projectedWorld(2);
		for (const id of "bdf") w.records.put({ id, name: id });
		const one = await following(await w.host.get(Screen, { view: "one", group: "records" }, context), "list");
		const two = await w.host.get(Screen, { view: "two", group: "records" }, context);
		const calls = changesOf(await two.list.watch(context));
		await flushed();
		w.records.fail(new Error("the view is down"));
		await flushed();
		expect(callValues(calls).at(-1)).toEqual({ failed: "the view is down" });
		expect(() => one.list.value).toThrow(/the view is down/);
		expect([reports(w.errors, "follow_failed"), reports(w.errors, "query_failed")]).toEqual([
			["the view is down"],
			[],
		]);
		await w.host.close(context);
	});
});

describe("a whole list (ERNDL-1411)", () => {
	/**
	 * The screens' plugin reading the whole list (`self.list(name, rows)`, no options); `handles` gets each list
	 * handle's keys. `Screen`'s `more` answers `null`: a whole list has none.
	 */
	function wholePlugin(handles: string[][] = []) {
		return {
			name: "@test/screen",
			facet: defineFacet((h) => {
				h.serve(Screen, ({ group }, self) => {
					const list = self.list("rows", self.get(Source, { group }).rows);
					// @ts-expect-error a whole list has no `more`
					void list.more;
					handles.push(Object.keys(list));
					return { list: list.value, more: async () => null };
				});
			}),
		};
	}

	/** A host serving group "g" over `rows` and whole screens of it. */
	async function wholeWorld(rows: Row[], handles?: string[][]) {
		const runtime = new Runtime(rows);
		const runtimes = new Map([["g", runtime]]);
		const errors: HostError[] = [];
		const counts = { sources: 0, screens: 0 };
		const host: Host = createHost({ onError: (error) => errors.push(error) });
		await host.load([sourcePlugin(runtimes, counts), wholePlugin(handles)], context);
		const screen = async (view: string) => following(await host.get(Screen, { view, group: "g" }, context), "list");
		return { runtime, runtimes, counts, errors, host, screen };
	}

	/** `count` rows named r000, r001, …: their order is their names'. */
	const numbered = (count: number): Row[] =>
		Array.from({ length: count }, (_, at) => row(`r${String(at).padStart(3, "0")}`));

	it("shows every row from its first value, moreAfter false, and its handle has no more", async () => {
		const handles: string[][] = [];
		const rows = numbered(200);
		const w = await wholeWorld(rows, handles);
		const screen = await w.screen("v");
		expect(screen.list.value).toEqual({ rows, moreAfter: false });
		expect(handles).toEqual([["value"]]);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("takes every row that arrives, in front, between and behind", async () => {
		const w = await wholeWorld(rowsOf("bdf"));
		const screen = await w.screen("v");
		w.runtime.set([...w.runtime.rows, row("a"), row("c"), row("e"), row("z")]);
		await delivered();
		expect(screen.list.value).toEqual({ rows: rowsOf("abcdefz"), moreAfter: false });
		await w.host.close(context);
	});

	it("sends one frame per change: a row put in, a row's own diff, a row taken out", async () => {
		const w = await wholeWorld(rowsOf("abcdef"));
		const screen = await w.screen("v");
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(call.ops);
		});
		w.runtime.set([...w.runtime.rows, row("cc")]);
		await delivered();
		w.runtime.set(w.runtime.rows.map((each) => (each.id === "b" ? { ...each, name: "bb" } : each)));
		await delivered();
		w.runtime.set(w.runtime.rows.filter((each) => each.id !== "e"));
		await delivered();
		expect(frames).toEqual([
			[["p", ["rows"], 3, 0, [row("cc")]]],
			[["a", ["rows", 1, "name"], "b"]],
			[["p", ["rows"], 5, 1, []]],
		]);
		expect(screen.list.value.rows).toEqual([
			row("a"),
			{ ...row("b"), name: "bb" },
			row("c"),
			row("cc"),
			row("d"),
			row("f"),
		]);
		await w.host.close(context);
	});

	it("attaches its source only while read: unwatched no window, read again every row", async () => {
		const w = await wholeWorld(rowsOf("abc"));
		const screen = await w.host.get(Screen, { view: "v", group: "g" }, context);
		await flushed();
		expect(w.runtime.attaches).toBe(0);
		const watch = await screen.list.watch(context);
		watch.start(async () => {});
		expect([w.runtime.attaches, idsOf(screen.list.value)]).toEqual([1, "abc"]);
		await watch.stop();
		await flushed();
		await flushed();
		expect([w.runtime.attached, w.runtime.detaches]).toEqual([[], 1]);
		w.runtime.set(rowsOf("abcd"));
		const again = await screen.list.watch(context);
		again.start(async () => {});
		expect([w.runtime.attaches, idsOf(again.value as never)]).toEqual([2, "abcd"]);
		await w.host.close(context);
	});

	it("shows every row when its object's successor reads it whole after pages: the kept end is ignored", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		await screen.more(context);
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["abcd", true]);
		await w.host.reload([w.plugins.source, wholePlugin()], context);
		await flushed();
		expect([idsOf(screen.list.value), screen.list.value.moreAfter]).toEqual(["abcdefgh", false]);
		w.runtime.set([...w.runtime.rows, row("z")]);
		await delivered();
		expect(idsOf(screen.list.value)).toBe("abcdefghz");
		await w.host.close(context);
	});

	// Round 1 (Opus S1, Astra): the whole list's object kept "no end", and a paged successor opened through it with
	// every row.
	it("keeps no end: its object's successor reading pages opens a first page", async () => {
		const w = await wholeWorld(rowsOf("abcdefgh"));
		const screen = await w.screen("v");
		expect(screen.list.value).toEqual({ rows: rowsOf("abcdefgh"), moreAfter: false });
		expect(
			(await w.host.reload([sourcePlugin(w.runtimes, w.counts), screenPlugin(2, w.counts)], context)).failed,
		).toEqual([]);
		await flushed();
		expect(screen.list.value).toEqual({ rows: rowsOf("ab"), moreAfter: true });
		await screen.more(context);
		expect(screen.list.value).toEqual({ rows: rowsOf("abcd"), moreAfter: true });
		await w.host.close(context);
	});

	it("forgets an end paged code kept before it: pages, whole, then pages again is a first page", async () => {
		const w = await world("abcdefgh", 2);
		const screen = await w.screen("v");
		await screen.more(context);
		expect(idsOf(screen.list.value)).toBe("abcd");
		await w.host.reload([w.plugins.source, wholePlugin()], context);
		await flushed();
		expect(idsOf(screen.list.value)).toBe("abcdefgh");
		await w.host.reload([w.plugins.source, screenPlugin(2, w.counts)], context);
		await flushed();
		expect(screen.list.value).toEqual({ rows: rowsOf("ab"), moreAfter: true });
		await w.host.close(context);
	});

	// Round 2 (Astra must): the end paged code kept was forgotten only once the whole list published a value; one
	// never followed left it to the next paged successor.
	it("forgets an end paged code kept from its declaration, also never followed: a paged successor opens a first page", async () => {
		const Panel = local("app.panel", {
			version: 1,
			params: {},
			members: { overview: listOf(Row), details: listOf(Row), more: method() },
		});
		const runtime = new Runtime(rowsOf("abcdefgh"));
		const source = sourcePlugin(new Map([["g", runtime]]), { sources: 0, screens: 0 });
		// The same named list, paged in the watched overview, or whole in the details nobody watches.
		const panels = (whole: boolean) => ({
			name: "@test/panel",
			facet: defineFacet((h) =>
				h.serve(Panel, (_params, self) => {
					const rows = self.get(Source, { group: "g" }).rows;
					const none = constant({ rows: [] as Row[], moreAfter: false });
					if (whole) return { overview: none, details: self.list("rows", rows).value, more: async () => null };
					const list = self.list("rows", rows, { first: 2 });
					return { overview: list.value, details: none, more: (ctx) => list.more(ctx) };
				}),
			),
		});
		const host: Host = createHost({ onError: () => {} });
		await host.load([source, panels(false)], context);
		const panel = await following(await host.get(Panel, {}, context), "overview");
		await panel.more(context);
		expect(panel.overview.value).toEqual({ rows: rowsOf("abcd"), moreAfter: true });
		expect((await host.reload([source, panels(true)], context)).failed).toEqual([]);
		await flushed();
		expect([panel.state.value.kind, panel.overview.value.rows, runtime.attached]).toEqual(["live", [], []]);
		expect((await host.reload([source, panels(false)], context)).failed).toEqual([]);
		await flushed();
		expect(panel.overview.value).toEqual({ rows: rowsOf("ab"), moreAfter: true });
		await host.close(context);
	});

	it("keeps its rows while its source failed; the next value heals it whole", async () => {
		const w = await wholeWorld(rowsOf("abcd"));
		const screen = await w.screen("v");
		const calls: string[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			calls.push(call.kind);
		});
		w.runtime.fail(new Error("index down"));
		await delivered();
		expect([calls, w.errors.map((error) => error.kind)]).toEqual([["failed"], ["follow_failed"]]);
		w.runtime.set(rowsOf("Xabcdz"));
		await delivered();
		expect(screen.list.value).toEqual({ rows: rowsOf("Xabcdz"), moreAfter: false });
		expect(calls).toEqual(["failed", "value"]);
		await w.host.close(context);
	});

	it("shows every row of its provider's successor, switching in one frame", async () => {
		const w = await wholeWorld(rowsOf("abcd"));
		const screen = await w.screen("v");
		const frames: unknown[] = [];
		(await screen.list.watch(context)).start(async (call) => {
			if (call.kind === "value") frames.push(call.ops);
		});
		const gate = Promise.withResolvers<void>();
		w.runtime.gate = gate.promise;
		await w.host.reload([sourcePlugin(w.runtimes, w.counts), wholePlugin()], context);
		await flushed();
		expect(idsOf(screen.list.value)).toBe("abcd");
		w.runtime.rows = rowsOf("Aabcdz");
		gate.resolve();
		await flushed();
		await delivered();
		expect(screen.list.value).toEqual({ rows: rowsOf("Aabcdz"), moreAfter: false });
		expect(frames).toHaveLength(1);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});
});
