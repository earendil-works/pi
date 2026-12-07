// What a plugin that stores thing ids contributes to a move's report (target §8, "Moving a workspace"; §19): its stored
// choices naming given things (a session's location naming a machine, its model naming a login, a Defaults naming
// either) counted in the live sessions of a subtree and the things linked there, one snapshot of which (`subtreeOf`)
// every contribution gets. Each reads the cheaper of two through its own indexes: its rows by the thing (kept where
// `under.workspaces` or `under.things` holds them) when those are fewer than the subtree's workspaces, else what
// `under` holds by key. The things layer only asks; the stored choices stay their plugins'.

import {
	type Ctx,
	contribute,
	type FacetHost,
	type KindName,
	type P4Principal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Caches } from "./caches.ts";
import type { ChoiceCount } from "./moves.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * The live workspaces at and below a moved one and the things linked in them: one snapshot, taken at the report's
 * turn and handed to every contribution as plain data.
 */
export type SubtreeSessions = {
	/** The workspaces (their count is what a contribution weighs its read by the thing against). */
	readonly workspaces: ReadonlySet<WorkspaceId>;
	/** The things linked in them, each once. */
	readonly things: ReadonlySet<ThingId>;
	/** The same things by kind. */
	readonly thingsOfKind: ReadonlyMap<KindName, readonly ThingId[]>;
};

/** One plugin's stored choices, counted for a move's report (see the file's head). */
export type ThingReferences = {
	readonly name: string;
	/** The counts of the stored choices naming each of `things` in the workspaces `under` holds (none: left out). */
	references(
		things: readonly ThingId[],
		under: SubtreeSessions,
		ctx: Ctx<P4Principal>,
	): Promise<readonly ChoiceCount[]>;
};

/** Every plugin's `ThingReferences`, in plugin order (`serveThingReferences`). */
export const ThingReferencesRegistry = thingsPlugin.registry<ThingReferences, readonly ThingReferences[]>(
	"thing-references",
	{ version: 1 },
);

/** Contributes `references` to every move's report from `host`'s plugin (server code). */
export function serveThingReferences(host: FacetHost<P4Principal>, references: ThingReferences): void {
	contribute(host, `${references.name}.thing-references`, (self) =>
		self.contribute(ThingReferencesRegistry, references),
	);
}

/**
 * The live workspaces at and below workspace `workspace` and the things linked in them, taken from the World's caches
 * at once (the report's turn): one snapshot for every contribution, so nothing they read changes while they read (an
 * ancestor's move meanwhile included). Empty when the workspace isn't live.
 */
export function subtreeOf(c: Pick<Caches, "workspaces" | "links">, workspace: WorkspaceId): SubtreeSessions {
	const workspaces = new Set<WorkspaceId>();
	const things = new Set<ThingId>();
	const thingsOfKind = new Map<KindName, ThingId[]>();
	const root = c.workspaces.get({ workspace });
	if (root === undefined) return { workspaces, things, thingsOfKind };
	for (const line of c.workspaces.index("under").get(root.pathText).values()) {
		workspaces.add(line.workspace);
		for (const { thing, kind } of c.links.index("here").get(line.workspace).values()) {
			if (things.has(thing)) continue;
			things.add(thing);
			const ofKind = thingsOfKind.get(kind);
			if (ofKind === undefined) thingsOfKind.set(kind, [thing]);
			else ofKind.push(thing);
		}
	}
	return { workspaces, things, thingsOfKind };
}
