// One computed list's source in the World (target §14): the rows of a list for one caller in one workspace, computed
// whole when the World asks again (`list-rows.ts`), kept in the list's order, and told to its observer as the splices
// that turn the rows before into the rows now (Chord's `sortedSplices`: a row equal to its row before keeps its object
// and sends nothing). It is a plain ordered source (`self.ordered(attach)`): immutable arrays, each told in the batch
// running (inside the commit's `world.apply`), so its windows' frames are the commit's.

import {
	type Context,
	type FollowObserver,
	type OrderedMember,
	reportError,
	type Schema,
	type Static,
	sortedSplices,
} from "@earendil-works/p4/v1";
import type { Asker } from "./callers.ts";

/** What a computed list's source is: where and for whom, its order, and how its rows are computed now. */
export type RowsSpec<S extends Schema> = {
	readonly workspace: string;
	readonly asker: Asker;
	readonly order: OrderedMember<S>;
	readonly compute: () => Static<S>[];
};

/** One attached computed list (see the file's head). */
export class RowsSource<S extends Schema = Schema> {
	readonly spec: RowsSpec<S>;
	readonly #observer: FollowObserver<unknown>;
	/** The rows told last, in order. */
	rows: readonly Static<S>[];

	constructor(spec: RowsSpec<S>, observer: FollowObserver<unknown>) {
		this.spec = spec;
		this.#observer = observer;
		this.rows = sorted(spec.compute(), spec.order);
	}

	/** Computes the rows again and tells the splices from the rows before, when anything changed. */
	ask(context: Context): void {
		const after = sorted(this.spec.compute(), this.spec.order);
		const ops = sortedSplices(this.rows, after, this.spec.order);
		if (ops.length === 0) return;
		this.rows = after;
		try {
			this.#observer.advance({ kind: "value", value: after, ops, retired: false }, context);
		} catch (error) {
			reportError("things: a list's source failed", error, context);
		}
	}

	/** Ends it (the World closed): its lists fail with their last rows, and attach to the next World. */
	end(error: unknown): void {
		this.#observer.end({ kind: "failed", error });
	}
}

/** `rows` sorted in `order` (the array is the caller's, sorted in place). */
function sorted<S extends Schema>(rows: Static<S>[], order: OrderedMember<S>): Static<S>[] {
	return rows.sort((a, b) => order.compare(a, b));
}
