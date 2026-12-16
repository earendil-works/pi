// A shared text's owner as a page stand-in's test plays it (`/v1/testing/page`'s `standIn`): the owner's rules run in
// the test (`text-log.ts`: joins and batches), its log a stand-in value, its cursors the held object's own events. A
// kind's stand-in spreads `members(self)` into its object; the test reads `state`, the `batches` the page sent, and
// commits another client's typing with `type`. For the editor's and the documents view's stand-in tests.

import type { EventSource, Self } from "@earendil-works/p4/v1";
import { standInValue } from "@earendil-works/p4/v1/testing/page";
import {
	applyBatch,
	joined,
	type LogState,
	snapshotOf,
	type TextLog,
	type TextOpened,
	type TextRow,
	take,
} from "../src/things/text-log.ts";
import { stateOf } from "../src/things/text-mutations.ts";
import type { TextCursor, TextEditArgs, TextEdited } from "../src/things/thing-text.ts";

/** A shared text's owner played by a test (see the file's head). */
export class TextOwnerStandIn {
	state: LogState;
	readonly #rows: TextRow[] = [];
	readonly log = standInValue<TextLog>({ lineage: "l1", first: 0, rows: [] });
	/** The cursors' source of the object last held, once held. */
	cursors: EventSource<TextCursor> | undefined;
	/** The batches the page sent, as it sent them. */
	readonly batches: TextEditArgs[] = [];

	/** An owner whose text is `text`. */
	constructor(text: string) {
		this.state = { lineage: "l1", counter: 0, clients: 0, text: stateOf(text, "0.0"), members: new Map() };
	}

	/** The text members of a held object, named for a text `text` (`textOpen`, `textEdit`, …), on `self`. */
	members(self: Self) {
		this.cursors = self.events<TextCursor>();
		return {
			text: () => this.log.watch(self),
			textCursors: () => this.cursors!,
			textOpen: async (): Promise<TextOpened> => {
				const join = joined(this.state, "person:page");
				this.#commit(join.state, join.row);
				return { snapshot: snapshotOf(this.state), client: join.client, taken: 0 };
			},
			textEdit: async (batch: TextEditArgs): Promise<TextEdited> => {
				this.batches.push(batch);
				const applied = applyBatch(this.state, batch.client, batch.seq, batch.mutations);
				take(applied.state, batch.client, batch.seq, applied.state.counter);
				this.#commit(applied.state, applied.row);
				return { kind: "applied", counter: this.state.counter };
			},
			textSelect: async () => null,
		};
	}

	/** Another client types `insert` at the end of the text: committed and published as the owner would. */
	type(insert: string): void {
		const join = joined(this.state, "person:other");
		this.#commit(join.state, join.row);
		const length = this.state.text.text.length;
		const after = length === 0 ? null : this.state.text.ids.at(length - 1);
		const typed = applyBatch(this.state, join.client, 1, [
			[2, after?.bunchId ?? null, after?.counter ?? 0, `${join.client.toString(36)}.0`, 0, insert],
		]);
		this.#commit(typed.state, typed.row);
	}

	#commit(state: LogState, row: TextRow | undefined): void {
		this.state = state;
		if (row === undefined) return;
		this.#rows.push(row);
		this.log.set({ lineage: "l1", first: 0, rows: [...this.#rows] });
	}
}
