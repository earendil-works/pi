// The hook contracts on the server: a journal's entries in memory, by its thing, one there from the start; the rows a case
// sets, by their own key; the rest constants.
// roam-test: keeps state by thing (a journal's entries; `src/api/v1/testing/kept-servers.ts`)

import {
	BACKGROUND_CONTEXT,
	constant,
	defineFacet,
	epochNow,
	type FollowObserver,
	ordered,
	type ThingId,
	ThingId as ThingIdSchema,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ADMIT, Counted, Entry, Journal, Kept, Many, MEMBERS, Moving, Numbered } from "./contract.ts";
import { hookContractsPlugin } from "./plugin.ts";

/** A journal's entries, the newest first. */
const EntryOrder = ordered(Entry, { key: ["entry"], order: ["writtenAt", "entry"], direction: "desc" });

/** A journal's entries as its list reads them. */
const Entries = hookContractsPlugin.local("entries", {
	version: 1,
	params: { thing: ThingIdSchema },
	members: { rows: EntryOrder },
});

/** One journal: its entries, who follows them, whether its next read of them fails. */
type Written = { rows: Entry[]; readonly followers: Set<FollowObserver<unknown>>; fails: boolean };

export default defineFacet((host) => {
	const journals = new Map<ThingId, Written>();
	const journalOf = (thing: ThingId): Written => {
		let journal = journals.get(thing);
		if (journal === undefined) {
			journal = { rows: [{ entry: "e1", text: "one", writtenAt: epochNow() }], followers: new Set(), fails: false };
			journals.set(thing, journal);
		}
		return journal;
	};
	host.serve(Entries, ({ thing }, self) => ({
		rows: self.ordered(async (follower: FollowObserver<unknown>) => {
			const journal = journalOf(thing);
			if (journal.fails) {
				journal.fails = false;
				throw new Error("the entries are down");
			}
			journal.followers.add(follower);
			return { value: journal.rows, detach: () => void journal.followers.delete(follower) };
		}),
	}));
	thingServer(host, Journal, {
		making: async ({ thing, input }) => {
			if (input.failsOnce === true) journalOf(thing).fails = true;
		},
		implement: ({ thing, self }) => {
			const loaded = self.list("list", self.get(Entries, { thing }).rows, { first: 50 });
			return {
				order: () => constant("newest"),
				list: () => loaded.value,
				more: (ctx) => loaded.more(ctx),
				add: async ({ text }) => {
					const journal = journalOf(thing);
					const [newest] = journal.rows;
					const row = { entry: `e${journal.rows.length + 1}`, text, writtenAt: epochNow() };
					if (newest !== undefined && row.writtenAt <= newest.writtenAt) row.writtenAt = newest.writtenAt;
					journal.rows = [row, ...journal.rows];
					for (const follower of journal.followers)
						follower.advance(
							{ kind: "value", value: journal.rows, ops: [["p", [], 0, 0, [row]]], retired: false },
							BACKGROUND_CONTEXT,
						);
					return null;
				},
			};
		},
	});
	host.serve(Many, () => Object.fromEntries(MEMBERS.map((name, at) => [name, constant(at)])), ADMIT);
	host.serve(
		Moving,
		(_params, _principal, _admitted, self) => {
			const row = self.writable({ n: 1 });
			return {
				row: self.derive([row], ([now]) => now),
				set: async (to) => {
					row.set(to);
					return null;
				},
			};
		},
		ADMIT,
	);
	host.serve(Numbered, ({ id }) => ({ info: constant({ name: id }) }), ADMIT);
	for (const Type of [Counted, Kept]) host.serve(Type, () => ({ n: constant(1) }), ADMIT);
});
