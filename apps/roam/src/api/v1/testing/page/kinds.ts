// The kinds a page stand-in's server names in `ThingKindsView` (`pageStandIns`' `kinds` and `workspaceKinds`): each
// viewed as the server's things layer registers and views it (`thingServer`'s registration, `kindView`;
// `workspaceKindView`), so a page reads what the server would send: a kind's ticks, make rule, override and roles, a
// workspace kind's leaf, agents and make rule; Pi always among the workspace kinds, as every server registers it.
// Served at its current version only, as a kind's stand-in serves its contract (`standIn`), and with no interface's
// owner installed: a kind lists as implementing its interface, and `interfaces` names none.

import type { AnyKind, KindName, WorkspaceKind } from "@earendil-works/pi-roam/v1";
import type { RegisteredKind } from "../../../../things/contract.server.ts";
import type { OwnerHistories } from "../../../../things/interface.ts";
import { servedOf } from "../../../../things/interface-accepts.ts";
import { kindFactsOf } from "../../../../things/kind-facts.ts";
import { type KindView, kindView, type WorkspaceKindView, workspaceKindView } from "../../../../things/kinds-view.ts";
import { Pi } from "../../../../things/workspace.ts";

/** No interface's owner installed (`kindView`'s `owners`). */
const NO_OWNERS: OwnerHistories = new Map();

/** The names of the workspace kinds holding workspaces among Pi and `workspaceKinds` (`RolePlaces`' `containers`). */
export function containerKinds(workspaceKinds: readonly WorkspaceKind[]): ReadonlySet<KindName> {
	return new Set(
		[Pi, ...workspaceKinds].filter((Kind) => !workspaceKindView(Kind.info).leaf).map((Kind) => Kind.name),
	);
}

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
				const registered: RegisteredKind = {
					...Kind.info,
					served: servedOf([Kind.info.versions.at(-1)!]),
					policy: kindFactsOf(Kind.info, undefined),
				};
				return [Kind.name, kindView(registered, NO_OWNERS)];
			}),
		),
		// Pi, the things layer's own root, registered by every server (`server.ts`), then the test's.
		workspaceKinds: Object.fromEntries(
			[Pi, ...workspaceKinds].map((Kind) => [Kind.name, workspaceKindView(Kind.info)]),
		),
		interfaces: {},
	};
}
