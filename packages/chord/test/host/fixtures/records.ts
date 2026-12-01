// A world for lists over an ordered source of the owner's values (ERNDL-1381): records kept in place in the order of
// their projections (a record's name, and the viewer's mark as `hidden`), told as ascending splices; a host serving a
// projected source over them (group "records") beside a plain source of the same rows (group "plain", mirroring them),
// and screens listing either.

import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import {
	createHost,
	defineFacet,
	type HostError,
	type OrderedValueAttach,
	type OrderedValueObserver,
	type OrderedValueOp,
} from "../../../src/host/index.ts";
import { following, metered } from "../../support.ts";
import { type Row, Rows, Runtime, Screen, Source } from "./ordered.ts";

/** A record of the owner's: what its array holds (its row's `hidden` is the viewer's mark, not the record's). */
export type Item = { readonly id: string; readonly name: string };

/**
 * The owner's values kept in place, in the order of their projections: records, their marks, and the observers it
 * tells each splice of its array (in the batch running, or outside one: `outside`).
 */
export class Records {
	/** Its array: spliced in place, never replaced. */
	readonly values: Item[] = [];
	readonly marks = new Map<string, boolean>();
	readonly #observers = new Set<OrderedValueObserver<Item>>();
	/** Every row `project` made, by the id of its record (weakly: a projection nobody holds goes). */
	readonly made: { readonly id: string; readonly row: WeakRef<Row> }[] = [];
	/** Whether `made` records the projections. */
	recording = false;
	/** Whether a move is told out first, then in (not ascending for a record moving up: the whole-array path). */
	outFirst = false;
	/** The records whose projection throws (an owner's bug a test makes). */
	readonly refused = new Set<string>();

	/** How often Chord called `project` (a call that threw included). */
	calls = 0;

	/** What Chord calls: the member's row of `item` (refused for `refused`, kept weakly in `made` while recording). */
	readonly project = (item: Item): Row => {
		this.calls++;
		if (this.refused.has(item.id)) throw new Error(`no row for ${item.id}`);
		const row = this.#row(item);
		if (this.recording) this.made.push({ id: item.id, row: new WeakRef(row) });
		return row;
	};

	readonly attach: OrderedValueAttach<Item> = async (observer) => {
		this.#observers.add(observer);
		return { value: this.values, detach: () => this.#observers.delete(observer) };
	};

	/** The rows its values project to, in order: what a plain source of the same member holds. */
	rows(): Row[] {
		return this.values.map((item) => this.#row(item));
	}

	/** Puts `item` (in place of its id's record, at its place now): one call of its splices. */
	put(item: Item): void {
		this.#move(item.id, item);
	}

	/** Takes out the record of `id`. */
	drop(id: string): void {
		this.#move(id, undefined);
	}

	/** Marks `id` hidden or not: its projection changes, so its record is taken out and put back at its place now. */
	mark(id: string, hidden: boolean): void {
		const item = this.values.find((each) => each.id === id);
		this.marks.set(id, hidden);
		if (item !== undefined) this.#move(id, item);
	}

	/**
	 * The record of `id` becomes `item` (`undefined`: none), at its place now, told as ascending splices: a record moving
	 * up is put in first, then taken out behind.
	 */
	#move(id: string, item: Item | undefined): void {
		const from = this.values.findIndex((each) => each.id === id);
		if (from !== -1) this.values.splice(from, 1);
		const ops: OrderedValueOp<Item>[] = [];
		if (item === undefined) {
			if (from !== -1) ops.push(["p", [], from, 1, []]);
		} else {
			const row = this.#row(item);
			let to = 0;
			while (to < this.values.length && Rows.compare(this.#row(this.values[to]!), row) < 0) to++;
			this.values.splice(to, 0, item);
			if (from === -1) ops.push(["p", [], to, 0, [item]]);
			else if (to <= from && !this.outFirst) ops.push(["p", [], to, 0, [item]], ["p", [], from + 1, 1, []]);
			// Out, then in (`outFirst`): for a record moving up no ascending splices, its windows read the array whole.
			else if (to <= from) ops.push(["p", [], from, 1, []], ["p", [], to, 0, [item]]);
			else ops.push(["p", [], from, 1, []], ["p", [], to, 0, [item]]);
		}
		this.#tell(ops);
	}

	/** The member's row of `item`: its name, and its mark as `hidden` (the owner's own sorting reads it too). */
	#row(item: Item): Row {
		return { id: item.id, name: item.name, hidden: this.marks.get(item.id) === true };
	}

	/** A failure call: the source fails (its runtime's). */
	fail(error: unknown): void {
		for (const observer of [...this.#observers]) observer.advance({ kind: "failed", error }, context);
	}

	#tell(ops: OrderedValueOp<Item>[]): void {
		if (ops.length === 0) return;
		for (const observer of [...this.#observers]) {
			observer.advance({ kind: "value", value: this.values, ops, retired: false }, context);
		}
	}
}

/** The plugins: group "records" over `records` (projected), group "plain" over `plain` (its rows as they are). */
export function projectedPlugins(records: Records, plain: Runtime, first: number) {
	const source = () => ({
		name: "@test/source",
		facet: defineFacet((h) =>
			h.serve(Source, ({ group }, self) => ({
				rows:
					group === "records"
						? self.ordered(records.attach, { project: records.project })
						: self.ordered<Row>(plain.attach),
				touch: async () => null,
			})),
		),
	});
	const screens = () => ({
		name: "@test/screen",
		facet: defineFacet((h) =>
			h.serve(Screen, ({ group }, self) => {
				const list = self.list("rows", self.get(Source, { group }).rows, { first });
				return { list: list.value, more: (ctx) => list.more(ctx) };
			}),
		),
	});
	return { source, screens };
}

/** A host of both sources and their screens (pages of `first`), the owner's records and the plain runtime mirroring them. */
export async function projectedWorld(first: number) {
	const records = new Records();
	const plain = new Runtime();
	const { source, screens } = projectedPlugins(records, plain, first);
	const errors: HostError[] = [];
	const meter = await metered();
	const host = createHost({ telemetry: meter.telemetry, onError: (error) => errors.push(error) });
	await host.load([source(), screens()], context);
	/** A screen of each group, followed. */
	const pair = async (view: string) => {
		const of = async (group: string) => following(await host.get(Screen, { view, group }, context), "list");
		return { records: await of("records"), plain: await of("plain") };
	};
	/** The plain runtime takes the records' rows (`sortedSplices` of the rows before): the same member, plainly. */
	const mirror = (): void => {
		plain.set(records.rows());
	};
	const projected = () => meter.counts()["chord.ordered.projected"] ?? 0;
	return {
		host,
		errors,
		records,
		plain,
		pair,
		mirror,
		projected,
		restartSource: () => host.reload([source(), screens()], context),
		restartScreens: (fresh = screens()) => host.reload([source(), fresh], context),
	};
}

/** The values of a pair of screens: each list's rows and whether more follow. */
export function pairValues(pair: Awaited<ReturnType<Awaited<ReturnType<typeof projectedWorld>>["pair"]>>) {
	return { records: pair.records.list.value, plain: pair.plain.list.value };
}

/** A seeded generator of numbers in [0, 1) (mulberry32). */
export function generator(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
