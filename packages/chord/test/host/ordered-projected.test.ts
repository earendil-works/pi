// Lists over an ordered source of the owner's values (`self.ordered(attach, { project })`, ERNDL-1381; design §11
// "Lists over an ordered source"), the model test: the source's array holds records, kept in the order of their
// projections (a row's order fields are its record's and the viewer's marks) and spliced in place. A list over it shows
// what the same list over a plain source of the projected rows shows, through every change, `more`, kept end and
// restart; a projection changed by a mark is told as a splice of that record; the attachment's calls are typed by the
// owner's values, any values. (The source's, the window's and the list's own rules: `ordered-source.test.ts`,
// `ordered-window.test.ts`, `ordered-list.test.ts`.)

import { describe, expect, expectTypeOf, it } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { OrderedRows } from "../../src/contracts/index.ts";
import type { FollowAttachment, OrderedValueAttach, Self } from "../../src/host/index.ts";
import { flushed } from "../support.ts";
import { idsOf } from "./fixtures/ordered.ts";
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

describe("the attachment of an ordered source over the owner's values", () => {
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

	it("is typed by its values, any values: typed as a whole, or inline by its return type or project's parameter", () => {
		const declared: OrderedValueAttach<Ticket> = async (observer, ctx) => {
			const tickets = [new Ticket("t1")];
			observer.advance({ kind: "value", value: tickets, ops: [["p", [], 0, 0, tickets]], retired: false }, ctx);
			return { value: tickets, detach: () => {} };
		};
		const typed = (self: Self) =>
			self.ordered(declared, { project: (ticket) => ({ id: ticket.id, label: ticket.label() }) });
		const returning = (self: Self, ctx: Context) =>
			self.ordered(
				async (observer): Promise<FollowAttachment<readonly Ticket[]>> => {
					const tickets = [new Ticket("t1")];
					observer.advance({ kind: "value", value: tickets, ops: [["r", tickets]], retired: false }, ctx);
					return { value: tickets, detach: () => {} };
				},
				{ project: (ticket) => ({ id: ticket.id, label: ticket.label() }) },
			);
		const projecting = (self: Self, ctx: Context) =>
			self.ordered(
				async (observer) => {
					const tickets = [new Ticket("t1")];
					observer.advance(
						{ kind: "value", value: tickets, ops: [["p", [], 0, 0, tickets]], retired: false },
						ctx,
					);
					return { value: tickets, detach: () => {} };
				},
				{ project: (ticket: Ticket) => ({ id: ticket.id, label: ticket.label() }) },
			);
		for (const declare of [typed, returning, projecting]) {
			expectTypeOf(declare).returns.toEqualTypeOf<OrderedRows<{ id: string; label: string }>>();
		}
	});

	it("refuses calls of other values, a project of other values, and a projection that is no JSON", () => {
		const tickets = [new Ticket("t1")];
		const wrong: OrderedValueAttach<Ticket> = async (observer, ctx) => {
			// @ts-expect-error A string is no Ticket: a splice puts in the attachment's values.
			observer.advance({ kind: "value", value: tickets, ops: [["p", [], 0, 0, ["bad"]]], retired: false }, ctx);
			// @ts-expect-error The values whole are Tickets, not numbers.
			observer.advance({ kind: "value", value: [123], ops: [["r", [123]]], retired: false }, ctx);
			return { value: tickets, detach: () => {} };
		};
		const inline = (self: Self, ctx: Context) =>
			self.ordered(
				async (observer) => {
					const ops = [["p", [], 0, 0, ["bad"]]] as const;
					// @ts-expect-error A string is no Ticket, inline too (the values are `project`'s parameter's).
					observer.advance({ kind: "value", value: tickets, ops, retired: false }, ctx);
					return { value: tickets, detach: () => {} };
				},
				{ project: (ticket: Ticket) => ({ id: ticket.id }) },
			);
		const mismatched = (self: Self) =>
			self.ordered(
				// @ts-expect-error The attachment's values are Tickets: a project of strings does not take them.
				async (): Promise<FollowAttachment<readonly Ticket[]>> => ({ value: tickets, detach: () => {} }),
				{ project: (id: string) => ({ id }) },
			);
		const unrowed = (self: Self) =>
			self.ordered(wrong, {
				// @ts-expect-error A Ticket (a method in it) is no member row: the projection must make JSON.
				project: (ticket) => ticket,
			});
		for (const declare of [inline, mismatched, unrowed]) expectTypeOf(declare).toBeFunction();
	});
});
