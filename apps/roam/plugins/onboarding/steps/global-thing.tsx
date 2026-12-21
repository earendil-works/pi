// Global's own thing of a kind a first start made (`useGlobalThing`), held for the reference's compact rows: Session
// defaults, coding tools, AGENTS.md files and skills, each the one living in Global (none comes down to it); and what
// the rows show while that hold isn't ready (`NotShown`).

import { type AnyKind, idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Hold, NotAvailable, type Read, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";

/**
 * Global's own thing of `Kind`, as a hold reading `read`: the list's loading, refusal or failure while it isn't read,
 * else the thing's own hold (unavailable where Global holds none).
 */
export function useGlobalThing<K extends AnyKind, const R extends Read<K["contract"]>>(
	pi: WorkspaceId,
	Kind: K,
	read: R,
): Hold<K["contract"], R> {
	const listed = useThings(pi, { kind: Kind, from: "here" });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const hold = useThing(Kind, pi, row === undefined ? undefined : idOf(Kind, row), read);
	// One answer per change of the list (a hook's answer keeps its identity while nothing changed).
	const refused = useMemo((): Hold<K["contract"], R> | undefined => {
		switch (listed.kind) {
			case "loading":
				return LOADING;
			case "unavailable":
				return { kind: "unavailable", why: listed.why };
			case "failed":
				return { kind: "failed", error: listed.error };
			case "ready":
				return listed.rows.length === 0 ? NONE : undefined;
		}
	}, [listed]);
	return refused ?? hold;
}

const LOADING = { kind: "loading" } as const;

/** Global holds no thing of the kind. */
const NONE = { kind: "unavailable", why: undefined } as const;

/** A hold not ready: nothing while it loads, "Not available" or its failure's words. */
export function NotShown({
	hold,
}: {
	readonly hold:
		| { readonly kind: "loading" }
		| { readonly kind: "unavailable" }
		| { readonly kind: "failed"; readonly error: string };
}) {
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
}
