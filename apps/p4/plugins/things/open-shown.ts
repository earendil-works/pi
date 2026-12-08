// What the agents' `open` tool (`open-tool.ts`) leaves for the page (ERNDL-1314; target §6, §18): its installed name
// and its call's `details`, which the card and the asker's auto-open read. Data only; browser-safe.

import { agentTool, type PersonId, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import { Workspace } from "./workspace.ts";

/** The `open` tool's installed name (`p4__things__workspace__open`), the name its calls carry. */
export const OPEN_TOOL = agentTool(Workspace.name, "open");

/**
 * An `open` call's details: the thing, the workspace it lives in (where the agents found it), and the person it was
 * shown to with the name their message carried. Written by the worker before its result, so a live slot has them.
 */
export type OpenDetails = {
	readonly thing: ThingId;
	readonly workspace: WorkspaceId;
	readonly to: { readonly person: PersonId; readonly name: string };
};
