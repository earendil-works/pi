// Lists over an ordered source of the owner's values (`self.ordered(attach, { project })`, ERNDL-1381; design §11
// "Lists over an ordered source"), the model test: the source's array holds records, kept in the order of their
// projections (a row's order fields are its record's and the viewer's marks) and spliced in place. A list over it shows
// what the same list over a plain source of the projected rows shows, through every change, `more`, kept end and
// restart; a projection changed by a mark is told as a splice of that record; a `project` that throws fails the lists
// it was making rows for, reported once per episode, until the next value; the attachment's calls are typed by the
// owner's values, any values. (The source's and the window's own rules: `ordered-source.test.ts`,
// `ordered-window.test.ts`.)

import { describe, expect, expectTypeOf, it } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { OrderedRows } from "../../src/contracts/index.ts";
import type { HostError, Self } from "../../src/host/index.ts";
import { valuesOf as callValues, changesOf, flushed, following } from "../support.ts";
import { idsOf, Screen } from "./fixtures/ordered.ts";
import { generator, pairValues, projectedWorld } from "./fixtures/records.ts";

describe("a list over the owner's records", () => {
	for (const seed of [3, 11, 29]) {
		it(`shows what the same list over the projected rows shows, through random changes, more and restarts (seed ${seed})`, async () => {
			const random = generator(seed);
			const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
			const w = await projectedWorld(3);
			const ids = [..."abcdefghijklmnop"];
			for (const id of ids.slice(0, 8)) w.records.put({ id, name: id });
			w.mirror();
			const screens = [await w.pair("one"), await w.pair("two")];
			await flushed();
			for (let at = 0; at < 120; at++) {
				const id = pick(ids);
				switch (pick(["put", "put", "drop", "mark", "mark", "more", "restart"] as const)) {
					case "put":
						w.records.put({ id, name: pick(["a", "f", "k", "p", "z"]) + id });
						break;
					case "drop":
						w.records.drop(id);
						break;
					case "mark":
						w.records.mark(id, random() < 0.5);
						break;
					case "more": {
						const screen = pick(screens);
						await screen.records.more(context);
						await screen.plain.more(context);
						break;
					}
					case "restart":
						await (random() < 0.5 ? w.restartSource() : w.restartScreens());
						break;
				}
				w.mirror();
				await flushed();
				for (const screen of screens) {
					const { records, plain } = pairValues(screen);
					expect(records, `seed ${seed}, step ${at}`).toEqual(plain);
				}
			}
			expect(w.errors).toEqual([]);
			await w.host.close(context);
		});
	}

	it("keeps every window exact when a mark changes a row's projection, told as a splice of its record", async () => {
		const w = await projectedWorld(2);
		for (const id of "abcde") w.records.put({ id, name: id });
		w.mirror();
		const [one, two] = [await w.pair("one"), await w.pair("two")];
		await two.records.more(context);
		await two.plain.more(context);
		await flushed();
		expect([idsOf(one.records.list.value), idsOf(two.records.list.value)]).toEqual(["ab", "abcd"]);
		// "a" hidden: its row sorts last now (shown rows first), behind both windows' ends.
		w.records.mark("a", true);
		w.mirror();
		await flushed();
		for (const pair of [one, two]) expect(pairValues(pair).records).toEqual(pairValues(pair).plain);
		expect([idsOf(one.records.list.value), idsOf(two.records.list.value)]).toEqual(["b", "bcd"]);
		// "d" hidden too, then "a" shown again: back in front.
		w.records.mark("d", true);
		w.records.mark("a", false);
		w.mirror();
		await flushed();
		for (const pair of [one, two]) expect(pairValues(pair).records).toEqual(pairValues(pair).plain);
		expect([idsOf(one.records.list.value), idsOf(two.records.list.value)]).toEqual(["ab", "abc"]);
		await w.host.close(context);
	});
});

describe("a project that throws", () => {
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

describe("the attachment of an ordered source over the owner's values", () => {
	it("is typed by its values, any values: their splices and their projections, no casts", () => {
		/** A value that is no JSON: a class with a method. */
		class Ticket {
			readonly id: string;
			constructor(id: string) {
				this.id = id;
			}
			label(): string {
				return this.id.toUpperCase();
			}
		}
		const declare = (self: Self, ctx: Context) =>
			self.ordered(
				async (observer) => {
					const tickets: Ticket[] = [];
					queueMicrotask(() => {
						const ticket = new Ticket("t1");
						tickets.push(ticket);
						observer.advance(
							{ kind: "value", value: tickets, ops: [["p", [], 0, 0, [ticket]]], retired: false },
							ctx,
						);
					});
					return { value: tickets, detach: () => {} };
				},
				{ project: (ticket) => ({ id: ticket.id, label: ticket.label() }) },
			);
		expectTypeOf(declare).returns.toEqualTypeOf<OrderedRows<{ id: string; label: string }>>();
		const mismatched = (self: Self) =>
			self.ordered(
				// @ts-expect-error The attachment's values are Tickets: a project of strings does not take them.
				async () => ({ value: [new Ticket("t1")], detach: () => {} }),
				{ project: (id: string) => ({ id }) },
			);
		expectTypeOf(mismatched).toBeFunction();
		const unrowed = (self: Self) =>
			self.ordered(async () => ({ value: [new Ticket("t1")], detach: () => {} }), {
				// @ts-expect-error A Ticket (a method in it) is no member row: the projection must make JSON.
				project: (ticket) => ticket,
			});
		expectTypeOf(unrowed).toBeFunction();
	});
});
