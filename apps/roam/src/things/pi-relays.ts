// The relays Pis are reached through (`PiRelays`): each relay plugin's `PiRelay`, asked in plugin order.

import {
	type Context,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	type TableItem,
} from "@earendil-works/pi-roam/v1";
import { BASE_PREFIX, OLD_BASE_PREFIX } from "../app.ts";
import { type PiLookUp, type PiRelay, PiRelays } from "./contract.server.ts";

/** Serves `PiRelays` on `host`: every relay kept, composed into one (`relaysOf`). */
export function servePiRelays(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PiRelays, { compose: relaysOf });
}

/** What no relay claims: an id none knows, or a route that is no page's. */
const NOT_CLAIMED: PiLookUp = { kind: "notClaimed" };

/**
 * The relays of `table` as one, as Chord's `authenticate` asks its authenticators: `lookUp` answers the first relay's
 * answer in the table's (plugin) order, `notClaimed` when none answers. A relay that throws (also before it makes its
 * promise) is reported, naming its plugin, and the next one asked; once `context` is aborted no further relay starts
 * (the caller is gone: `notClaimed`, unreported). A route that is no page's is `notClaimed` before any relay is asked,
 * so none checks a sign-in or asks for a listing for it.
 */
function relaysOf(table: readonly TableItem<PiRelay>[]): {
	lookUp(pi: string, route: string, context: Context): Promise<PiLookUp>;
} {
	const relays = table.map(({ plugin, value }) => ({ plugin, relay: value }));
	return {
		lookUp: async (pi, route, context) => {
			if (!pageRoute(route)) return NOT_CLAIMED;
			for (const { plugin, relay } of relays) {
				if (context.abortSignal?.aborted) return NOT_CLAIMED;
				try {
					const answer = await relay.lookUp(pi, context);
					if (answer !== undefined) return answer;
				} catch (error) {
					if (!context.abortSignal?.aborted) reportError(`things: the Pi relay of ${plugin}`, error, context);
				}
			}
			return NOT_CLAIMED;
		},
	};
}

/**
 * The first segments of the base's routes: its prefix's and its old prefix's (`_pi-roam`, `_p4`; `/_p4/sign-in/` is
 * still served, `OLD_BASE_PREFIX`).
 */
const BASE_SEGMENTS: ReadonlySet<string> = new Set([BASE_PREFIX.slice(1, -1), OLD_BASE_PREFIX.slice(1, -1)]);

/**
 * Whether `route` (path, query, fragment) is a page's. Chord's router decodes each segment of the path before it routes
 * (`/%5Fpi-roam/` reaches the invite route), so the route's path segments are read decoded: none may fail to decode
 * (the router refuses it), each must load (`loads`), and the first may not be one of the base's (its sign-in, invite
 * and sign-out routes: a link there opens no page). The query and fragment are no segments: anything goes there.
 */
function pageRoute(route: string): boolean {
	const [beforeQuery = ""] = route.split(/[?#]/, 1);
	let segments: string[];
	try {
		segments = beforeQuery.slice(1).split("/").map(decodeURIComponent);
	} catch {
		return false;
	}
	return !BASE_SEGMENTS.has(segments[0] ?? "") && segments.every(loads);
}

/**
 * Whether a decoded path segment is one a page loads at: no dot segment (`.`, `..`, encoded too: `%2e%2E`; a browser
 * resolves it: `/w/../_pi-roam/` is `/_pi-roam/`), and none decoding to one with `/`, `\` or NUL (`%2F`, `%5C`, `%00`),
 * which Chord's router refuses (`safe` in its `router.ts`).
 */
function loads(segment: string): boolean {
	return segment !== "." && segment !== ".." && !/[/\\\0]/.test(segment);
}
