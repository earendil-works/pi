// A model provider's models as rows (`/v1/server/providers`): the order every kind lists its `models` in (`ModelRows`,
// an ordered member a kind declares on a local object of its own) and that member's implementation over the kind's
// models as they change (`modelRows`), each change told as the splices that make it, so an unchanged model keeps its
// row and sends nothing. A kind gives its interface's list as `self.list("models", ref.rows).value` over it: Chord
// reads an ordered member only through a reference, so the member lives on an object of the kind's plugin.

import {
	type OrderedRows,
	ordered,
	type P4Principal,
	type Self,
	sortedSplices,
	type Watchable,
} from "@earendil-works/p4/v1";
import { ModelInfo } from "./contract.ts";

/** A model provider's models by name, then id, by UTF-16 code unit (as Chord compares them): every list's order. */
export const ModelRows = ordered(ModelInfo, { key: ["model"], order: ["name", "model"] });

/**
 * A `ModelRows` member over `models` (any order; a model id once), attached only while a list reads it: the models
 * sorted, then each change of `models` told as the splices that make it (none for a value with the same rows; after a
 * failure the next value whole, also when it is the same: a failed member waits for a value).
 */
export function modelRows(self: Self<P4Principal>, models: Watchable<readonly ModelInfo[]>): OrderedRows<ModelInfo> {
	const sorted = (rows: readonly ModelInfo[]) => rows.toSorted((a, b) => ModelRows.compare(a, b));
	return self.ordered(async (observer, ctx) => {
		const watch = await models.watch(ctx);
		let shown = sorted(watch.value);
		let failed = false;
		watch.start(async (call, context) => {
			if (call.kind === "failed") {
				failed = true;
				return observer.advance(call, context);
			}
			const next = sorted(call.value);
			const ops = failed ? [["r", next] as const] : sortedSplices(shown, next, ModelRows);
			failed = false;
			shown = next;
			if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, context);
		});
		return { value: shown, detach: () => void watch.stop() };
	});
}
