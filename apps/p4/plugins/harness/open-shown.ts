// What the agents' `open` tool leaves for the page (target §6, §18): its installed name and its call's `details`.
// Browser-safe.

import { agentTool, type JsonObject, type JsonValue, type ThingId, Workspace } from "@earendil-works/p4/v1";
import type { ArrivedCall, SessionSide } from "@earendil-works/p4/v1/web/transcript";

/** The `open` tool's installed name (`pi__things__workspace__open`), the name its calls carry. */
export const OPEN_TOOL = agentTool(Workspace.name, "open");

/**
 * An `open` call's details: the thing. Written by the worker before its result, so a live slot has it. Where the thing
 * lives is the reader's to find (the card locates it as the reader): where the agents found it may be a place the
 * reader can't open.
 */
export type OpenDetails = { readonly thing: ThingId };

/**
 * Opens the thing a call showed in the session area around every transcript that saw the call end (every page
 * showing that conversation's transcript then), without taking the focus (`ToolCard.arrived`): the thing from its details, else (a call that ended
 * with its script, its details never seen) from its argument.
 */
export function openForViewers(call: ArrivedCall, { side }: { readonly side: SessionSide | undefined }): void {
	const thing = detailsOf(call.details)?.thing ?? thingArgument(call.args);
	if (side === undefined || thing === undefined) return;
	side.open(thing, { focus: false });
}

/** The thing a call's arguments name (a model's: a trust boundary), if it is text. */
export function thingArgument(args: JsonObject): ThingId | undefined {
	const { thing } = args;
	return typeof thing === "string" && thing !== "" ? (thing as ThingId) : undefined;
}

/**
 * A call's details as `open` writes them (`OpenDetails`, `open-tool.ts`), `undefined` before they are written, for a
 * call that refused, and once its script settled (which keeps none).
 */
export function detailsOf(details: JsonValue | undefined): OpenDetails | undefined {
	// The tool's own worker writes them, always as `OpenDetails`.
	return details as OpenDetails | undefined;
}
