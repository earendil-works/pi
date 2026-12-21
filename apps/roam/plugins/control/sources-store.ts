// The control plugin's store of plugin sources' update checks (`pi.control.sources-store`, in the server store so a
// backup carries it): each source's last check with what it judged (its running artifact, request and record revision:
// a result for anything else is stale), and the checks' schedule (the last run, and the app's switch "Check
// automatically", a preference kept across starts).

import {
	Artifact,
	arr,
	bool,
	type ColumnsOf,
	EpochMs,
	type FacetHost,
	int,
	json,
	method,
	NO_TIME,
	obj,
	type PiRoamPrincipal,
	PluginSourceKey,
	query,
	type RowOf,
	type Static,
	str,
	UpdateCheck,
} from "@earendil-works/pi-roam/v1";
import { controlPlugin } from "./plugin.ts";

/** Each source's last update check, with the artifact, request and record revision it judged. */
const SourceUpdates = controlPlugin.table("source-updates", {
	version: 1,
	columns: {
		source: PluginSourceKey,
		against: json(Artifact, { version: 1 }),
		request: str(),
		revision: int(),
		checkedAt: EpochMs,
		result: json(UpdateCheck, { version: 1 }),
	},
	key: ["source"],
});

/** One source's last update check as stored (see `SourceUpdates`). */
export type SourceUpdate = RowOf<ColumnsOf<typeof SourceUpdates>>;

/** One source's last update check as the store's methods carry it. */
export const SourceUpdateRow = obj({
	source: PluginSourceKey,
	against: Artifact,
	request: str(),
	revision: int(),
	checkedAt: EpochMs,
	result: UpdateCheck,
});

/** One source's last update check (see `SourceUpdateRow`). */
export type SourceUpdateRow = Static<typeof SourceUpdateRow>;

/** The update checks' schedule: when they last ran, and whether they run on their own. */
const UpdateSchedule = controlPlugin.document("update-schedule", {
	version: 1,
	schema: obj({ lastRunAt: EpochMs, automatic: bool() }),
	initial: () => ({ lastRunAt: NO_TIME, automatic: true }),
	persist: true,
	// One small value that rarely changes: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** The plugin sources' update checks the control plugin keeps; each write one transaction. */
export const SourcesStore = controlPlugin.local("sources-store", {
	version: 1,
	params: {},
	members: {
		/** The checks' schedule. */
		schedule: obj({ lastRunAt: EpochMs, automatic: bool() }),
		/** Every source's last check (one row per source: the owner's sources, read whole). */
		updates: method(obj({}), arr(SourceUpdateRow)),
		/** Keeps a run's results, each replacing its source's. */
		checked: method(obj({ results: arr(SourceUpdateRow) })),
		/** Forgets the results of sources no longer listed. */
		forget: method(obj({ sources: arr(PluginSourceKey) })),
		/** Records that a run ran at `at`. */
		ran: method(obj({ at: EpochMs })),
		/** Turns the checks' own runs on or off. */
		setAutomatic: method(obj({ on: bool() })),
	},
});

/** Serves `SourcesStore` on `host`. */
export function serveSourcesStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SourcesStore, (_params, self) => {
		const rows = self.table(SourceUpdates);
		const schedule = self.document(UpdateSchedule);
		return {
			schedule: self.derive([schedule], ([value]) => value),
			updates: async (_args, ctx) => {
				const found: SourceUpdateRow[] = [];
				for await (const row of rows.rows(query(SourceUpdates), ctx)) found.push(stored(row));
				return found;
			},
			checked: ({ results }, ctx) =>
				self.tx(async (tx) => {
					for (const result of results) tx.put(rows, result);
					return null;
				}, ctx),
			forget: ({ sources }, ctx) =>
				self.tx(async (tx) => {
					for (const source of sources) tx.delete(rows, { source });
					return null;
				}, ctx),
			ran: async ({ at }, ctx) => {
				await schedule.change((draft) => {
					draft.lastRunAt = at;
				}, ctx);
				return null;
			},
			setAutomatic: async ({ on }, ctx) => {
				await schedule.change((draft) => {
					draft.automatic = on;
				}, ctx);
				return null;
			},
		};
	});
}

/** A stored row as the methods carry it: its `json` cells are the schemas' values (Chord checked them at the read). */
function stored(row: SourceUpdate): SourceUpdateRow {
	return { ...row, against: row.against as Artifact, result: row.result as UpdateCheck };
}
