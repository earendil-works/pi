// The kinds a page stand-in's server names in `ThingKindsView` (`pageStandIns`' `kinds` and `workspaceKinds`): each
// viewed as the server's things layer registers and views it (`thingServer`'s registration, `kindView`;
// `workspaceKindView`), so a page reads what the server would send: a kind's ticks, make rule, override and roles, a
// workspace kind's leaf, agents and make rule. Served at its current version only, as a kind's stand-in serves its
// contract (`standIn`), and with no interface's owner installed: a kind lists as implementing its interface, and
// `interfaces` names none.

import type { AnyKind, KindName, WorkspaceKind } from "@earendil-works/p4/v1";
import type { RegisteredKind } from "../../../../things/contract.server.ts";
import { servedOf } from "../../../../things/interface-accepts.ts";
import { type KindView, kindView, type WorkspaceKindView, workspaceKindView } from "../../../../things/kinds-view.ts";

/** No interface's owner installed (`kindView`'s `owners`). */
const NO_OWNERS = new Map();

/** What `ThingKindsView` answers for `kinds` and `workspaceKinds` (see the file's head). */
export function kindsViewOf(
	kinds: readonly AnyKind[],
	workspaceKinds: readonly WorkspaceKind[],
): {
	readonly kinds: Record<KindName, KindView>;
	readonly workspaceKinds: Record<KindName, WorkspaceKindView>;
	readonly interfaces: Record<KindName, never>;
} {
	return {
		kinds: Object.fromEntries(
			kinds.map((Kind) => {
				// `thingServer`'s registration, its current version the one bound.
				const registered: RegisteredKind = { ...Kind.info, served: servedOf([Kind.info.versions.at(-1)!]) };
				return [Kind.name, kindView(registered, NO_OWNERS)];
			}),
		),
		workspaceKinds: Object.fromEntries(workspaceKinds.map((Kind) => [Kind.name, workspaceKindView(Kind.info)])),
		interfaces: {},
	};
}
