// The owners' progress through the tracks (`OnboardingStore`): one row per person and track in the table `progress`,
// and when each person's onboarding began (`started`, one row per person), read per person through named queries,
// written one transaction each. Server code of this plugin only: it checks no caller (`Onboarding` admits owners and
// names the person).

import {
	and,
	bool,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	method,
	nullable,
	obj,
	opt,
	type P4Principal,
	PersonId,
	queries,
	query,
	str,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { TrackProgress } from "./contract.ts";
import { onboardingPlugin } from "./plugin.ts";
import { FIRST_STEP, type TourStep, Track } from "./steps.ts";

/**
 * A person's progress in one track: the track's session (none: not made yet), the step reached, whether its end was.
 * Keyed by person and track, so a person's rows are one range of the key. Version 1: its steps those of the tour then.
 */
export const ProgressV1 = onboardingPlugin.table("progress", {
	version: 1,
	columns: {
		person: PersonId,
		track: str<Track>(),
		workspace: opt(WorkspaceId),
		step: str<TourStep>(),
		finished: bool(),
	},
	key: ["person", "track"],
});

/** The steps the tour dropped, each with the one that took its place. */
const MOVED: Readonly<Record<string, TourStep>> = {
	share: "make",
	project: "anywhere",
	instructions: "anywhere",
	plugins: "anywhere",
};

/**
 * Version 2: a row at a step the tour dropped moves to the one that took its place. A craft track row (the track is
 * gone) stays: a migration rewrites no key, and the query leaves it out.
 */
const Progress = evolveTable(ProgressV1, (t) => t.rows((row) => ({ step: MOVED[row.step] ?? row.step })));

/**
 * When a person's onboarding began: the first time their `Onboarding` was held (Show me around's chip or tile, or the
 * tour), written once. Show me around is offered for `SHOW_AROUND_FOR` from then (`show-around-window.ts`). A person
 * whose progress predates this table starts when it is first held after the upgrade.
 */
const Started = onboardingPlugin.table("started", {
	version: 1,
	columns: { person: PersonId, at: EpochMs },
	key: ["person"],
});

/** A person and a track: one row's key. */
const Key = obj({ person: PersonId, track: Track });

/** The store's members (see the file's head). */
export const OnboardingStore = onboardingPlugin.local("store", {
	// 2: `started` and `start`.
	version: 2,
	params: {},
	members: {
		/** A person's rows, by track. */
		progress: queries(TrackProgress, { ofPerson: obj({ person: PersonId }) }),
		/** When a person's onboarding began (no row: not yet). */
		started: queries(obj({ at: EpochMs }), { ofPerson: obj({ person: PersonId }) }),
		/** Stores `at` as when the person's onboarding began, unless it began already. */
		start: method(obj({ person: PersonId, at: EpochMs })),
		/** The track's session as stored (`null`: none). */
		workspaceOf: method(Key, nullable(WorkspaceId)),
		/** Stores `workspace` as the track's session (the row made at the first step where there was none). */
		opened: method(obj({ person: PersonId, track: Track, workspace: WorkspaceId })),
		/** Stores `step` as the step reached. */
		reach: method(obj({ person: PersonId, track: Track, step: str<TourStep>() })),
		/** Stores that the track's end was reached. */
		finish: method(Key),
	},
});

/** Serves `OnboardingStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(OnboardingStore, (_params, self) => {
		const rows = self.table(Progress);
		const started = self.table(Started);
		return {
			started: self.queries(
				started,
				{ reads: ["at"], map: ({ at }) => ({ at }) },
				{ ofPerson: ({ person }: { person: PersonId }) => query(Started).where((row) => eq(row.person, person)) },
			),
			start: ({ person, at }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(started, { person })) === undefined) tx.put(started, { person, at });
					return null;
				}, ctx),
			progress: self.queries(
				rows,
				{
					reads: ["track", "workspace", "step", "finished"],
					map: ({ track, workspace, step, finished }) => ({ track, workspace: workspace ?? null, step, finished }),
				},
				{
					// A person's rows, in the key's order. A craft track row (the track is gone, see `Progress`) is left out.
					ofPerson: ({ person }: { person: PersonId }) =>
						query(Progress).where((row) => and(eq(row.person, person), eq(row.track, "coding"))),
				},
			),
			workspaceOf: ({ person, track }, ctx) =>
				self.tx(async (tx) => (await tx.get(rows, { person, track }))?.workspace ?? null, ctx),
			opened: ({ person, track, workspace }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { person, track });
					if (row === undefined) tx.put(rows, { person, track, workspace, step: FIRST_STEP, finished: false });
					else tx.update(rows, { person, track }, { workspace });
					return null;
				}, ctx),
			reach: ({ person, track, step }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { person, track });
					if (row === undefined) tx.put(rows, { person, track, step, finished: false });
					else tx.update(rows, { person, track }, { step });
					return null;
				}, ctx),
			finish: ({ person, track }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { person, track });
					if (row === undefined) tx.put(rows, { person, track, step: FIRST_STEP, finished: true });
					else tx.update(rows, { person, track }, { finished: true });
					return null;
				}, ctx),
		};
	});
}
