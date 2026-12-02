// What a plugin that stores thing ids contributes to a move's report (target §8, "Moving a workspace"; §19): its stored
// choices naming given things (a session's location naming a machine, its model naming a login, a Defaults naming
// either) counted in the live sessions of a subtree. Each contribution reads the cheaper of two through its own
// indexes: its rows by the thing (filtered by `under.has`) when those are fewer than `under.size`, else each of
// `under.ids()` by its key. The things layer only asks; the stored choices stay their plugins'.

import { type Ctx, contribute, defineRegistry, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import type { Caches } from "./caches.ts";
import type { ChoiceCount } from "./moves.ts";

/** The live workspaces at and below a moved one, as the World has them when the report reads them. */
export type SubtreeSessions = {
	/** How many: what a contribution weighs its read by the thing against. */
	readonly size: number;
	/** Whether `workspace` is one of them (its cached line's path, by key). */
	has(workspace: string): boolean;
	/** Their ids. */
	ids(): Iterable<string>;
};

/** One plugin's stored choices, counted for a move's report (see the file's head). */
export type ThingReferences = {
	readonly name: string;
	/** The counts of the stored choices naming each of `things` in the workspaces `under` holds (none: left out). */
	references(
		things: readonly string[],
		under: SubtreeSessions,
		ctx: Ctx<P4Principal>,
	): Promise<readonly ChoiceCount[]>;
};

/** Every plugin's `ThingReferences`, in plugin order (`serveThingReferences`). */
export const ThingReferencesRegistry = defineRegistry<ThingReferences, readonly ThingReferences[]>(
	"things.thing-references",
	{ version: 1 },
);

/** Contributes `references` to every move's report from `host`'s plugin (server code). */
export function serveThingReferences(host: FacetHost<P4Principal>, references: ThingReferences): void {
	contribute(host, `${references.name}.thing-references`, (self) =>
		self.contribute(ThingReferencesRegistry, references),
	);
}

/** The live workspaces at and below the one with path text `pathText`, over the World's line cache `c`. */
export function subtreeOf(c: Pick<Caches, "workspaces">, pathText: string): SubtreeSessions {
	const below = c.workspaces.index("under").get(pathText);
	return {
		size: below.size,
		has: (workspace) => c.workspaces.get({ workspace })?.pathText.startsWith(pathText) === true,
		ids: function* () {
			for (const line of below.values()) yield line.workspace;
		},
	};
}
