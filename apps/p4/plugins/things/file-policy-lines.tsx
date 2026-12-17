// What the config files fix on a seeded kind's thing, on its Settings face and in its row's sheet (target §4 "Device
// policy: a seeded kind's values and locks", §18): the 🔒 line on a locked kind's seed ("Set in pi.json", by the lock's
// layer), the hint of the unlocked values a file sets ("Default from pi.json: user, project"), and the seeds a lock
// keeps from being hidden (no Hide here on them, nor while what the files fix is loading).

import { FilePolicy, type ManagedRow, type ThingId } from "@earendil-works/p4/v1";
import { LockIcon, RowNote, useFilePolicy, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { page } from "./page-messages.ts";

/** The seeded things a lock binds (requested or in force), or `"loading"` until known. Neither offers Hide. */
export type LockedSeeds = ReadonlySet<ThingId> | "loading";

/** The locks for a place's rows and their sheets, held together. */
export function useLockedSeeds(): LockedSeeds {
	const hold = useHeld(FilePolicy, {}, KINDS);
	const kinds = hold.kind === "ready" ? hold.held.data.kinds : undefined;
	return useMemo(
		() =>
			kinds === undefined ? "loading" : new Set(kinds.flatMap(({ seed, lock }) => (lock === null ? [] : [seed]))),
		[kinds],
	);
}

/** What the hook reads of `FilePolicy`. */
const KINDS = ["kinds"] as const;

/**
 * The lines on `row` when it is its kind's seed: the lock's (in force; a gated one is the row's blocked line), then
 * one per layer of the unlocked values a file sets; nothing for another thing, or while loading.
 */
export function FilePolicyLines({ row }: { readonly row: ManagedRow }) {
	const { t } = useMessages(page);
	const policy = useFilePolicy(row.kind);
	if (policy === "loading" || policy === null || policy.seed !== row.thing) return null;
	const layers = [...new Set(policy.defaults.map(({ by }) => by))];
	return (
		<>
			{policy.lock?.state === "inForce" && row.blocked === null ? (
				<RowNote data={{ "data-things-policy-line": policy.lock.by }} Icon={LockIcon}>
					{t("lockedBy", policy.lock.by)}
				</RowNote>
			) : null}
			{layers.map((by) => (
				<RowNote data={{ "data-things-policy-defaults": by }} key={by}>
					{t(
						"defaultsFrom",
						by,
						policy.defaults
							.filter((one) => one.by === by)
							.map(({ field }) => field)
							.join(", "),
					)}
				</RowNote>
			))}
		</>
	);
}
