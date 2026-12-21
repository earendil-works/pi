// A seeded kind's row of what the config files fix on it, on the page (`FilePolicy`, target §4 "Device policy: a
// seeded kind's values and locks"): its seed, its lock and its defaults from the files.

import type { ConfigLayer, KindName, ThingId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { FilePolicy, type FilePolicyRow } from "./file-policy.ts";

/**
 * Kind `kind`'s row (`null`: the files fix nothing on it), or `"loading"` until known: never read as "no lock", so a
 * page offers no lock-dependent action while loading.
 */
export function useFilePolicy(kind: KindName): FilePolicyRow | null | "loading" {
	const hold = useHeld(FilePolicy, {}, KINDS);
	if (hold.kind !== "ready") return "loading";
	return hold.held.data.kinds.find((row) => row.kind === kind) ?? null;
}

/** What the hook reads of the remote. */
const KINDS = ["kinds"] as const;

/** The fields a lock (requested or in force) fixes on a kind's seed, and the layer that locks them. */
export type LockedFields = { readonly by: ConfigLayer; readonly fields: ReadonlySet<string> };

/**
 * The fields a lock fixes on `thing` when it is kind `kind`'s seed (`null`: none, or another thing), or `"loading"`
 * until known: a part draws each locked field's control read only, and offers no field's change while loading.
 */
export function useLockedFields(kind: KindName, thing: ThingId): LockedFields | null | "loading" {
	const row = useFilePolicy(kind);
	return useMemo(() => {
		if (row === "loading") return "loading";
		if (row === null || row.seed !== thing || row.lock === null) return null;
		return { by: row.lock.by, fields: new Set(row.lock.fields) };
	}, [row, thing]);
}
