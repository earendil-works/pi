// A seeded kind's row of what the config files fix on it, on the page (`FilePolicy`, target §4 "Device policy: a
// seeded kind's values and locks"): its seed, its lock and its defaults from the files.

import type { KindName } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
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
