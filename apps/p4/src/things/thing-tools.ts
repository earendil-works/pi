// An acting kind's tools (target §6): `thingTools(self, Kind, declaration)` gives the agent tools on a kind's things,
// `workspaceTools(self, Kind, declaration)` on a workspace kind's workspaces; neither holds anything. Both go into one
// registry, `pi.things.kind-tools`, keyed by the kind's name (a thing kind's and a workspace kind's never collide): every
// call of a facet's setup goes into the facet's one contribution (the collector, target §19), the first in plugin order
// wins a kind and a second is reported. The harness installs each kind's tools under its agent form
// (`pi__notes__notes__add`), behind code mode, with the declaration's hooks, for as long as the session's objects are
// live, whether or not a thing of the kind is in the session: the tools open what they act on for one call.

import type { FacetSelf, KindName, TableItem } from "@earendil-works/p4/v1";
import type { Extension } from "@earendil-works/p4/v1/worker";
import { collect } from "./collect.ts";
import type { CodeModeTool, SessionObjects } from "./contract.worker.ts";
import type { AnyKind } from "./kind.ts";
import { thingsPlugin } from "./plugin.ts";
import type { WorkspaceKind } from "./workspace.ts";

/** A tool on a kind: behind code mode; its `name` is its verb (kebab case), installed under the kind's agent form. */
export type KindTool = CodeModeTool;

/** What a kind or workspace kind gives the agent to act on it. */
export type KindToolsDeclaration = {
	/** The namespace's one line: a sentence that stands alone ("Notebooks: lists of notes everyone here sees."). */
	readonly description: string;
	/** What `describeNamespace` answers beside its tools (rules a script must know); none: nothing. */
	readonly instructions?: string;
	/** The tools, built once per session's objects (again when the objects or the declaration change). */
	readonly tools: (objects: SessionObjects) => readonly KindTool[];
	/** Durable hooks guarding them (a gate on `agentTool(Kind.name, "add")`): installed for as long as the tools are. */
	readonly hooks?: Extension["hooks"];
};

/** A kind's or workspace kind's declaration as the registry holds it. */
export type KindToolsEntry = { readonly kind: KindName } & KindToolsDeclaration;

/** Every kind's and workspace kind's tools on this worker, by kind name. */
export const KindTools = thingsPlugin.registry<
	readonly KindToolsEntry[],
	ReadonlyMap<string, TableItem<KindToolsEntry>>
>("kind-tools", { version: 1 });

/** Gives the agent tools on `Kind`'s things (`KindTools`, keyed by the kind's name). */
export function thingTools(self: FacetSelf, Kind: AnyKind, declaration: KindToolsDeclaration): void {
	collect(self, KindTools, [{ kind: Kind.name, ...declaration }]);
}

/** Gives the agent tools on `Kind`'s workspaces (`KindTools`, keyed by the workspace kind's name). */
export function workspaceTools(self: FacetSelf, Kind: WorkspaceKind, declaration: KindToolsDeclaration): void {
	collect(self, KindTools, [{ kind: Kind.name, ...declaration }]);
}
