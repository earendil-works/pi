// What the agents' `open` tool (`open-tool.ts`) leaves for the page (ERNDL-1314; target §6, §18): its installed name
// and its call's `details`, which the card and the asker's auto-open (`openForAsker`) read. Browser-safe.

import {
	agentTool,
	type JsonObject,
	type JsonValue,
	type PersonId,
	type ThingId,
	Workspace,
} from "@earendil-works/p4/v1";
import type { ArrivedCall, SessionSide } from "@earendil-works/p4/v1/web/transcript";

/** The `open` tool's installed name (`pi__things__workspace__open`), the name its calls carry. */
export const OPEN_TOOL = agentTool(Workspace.name, "open");

/**
 * An `open` call's details: the thing, and the person it was shown to with the name their message carried. Written by
 * the worker before its result, so a live slot has them. Where the thing lives is the reader's to find (the card
 * locates it from the session they read it in): where the agents found it may be a place the reader can't open.
 */
export type OpenDetails = {
	readonly thing: ThingId;
	readonly to: { readonly person: PersonId; readonly name: string };
};

/**
 * Opens the thing a call showed in the session area around the transcript of the person it was shown to, without
 * taking the focus (`ToolCard.arrived`): the thing and the person from its details, else (a call that ended with its
 * script, its details never seen) from its argument and its turn's author. Anyone else's opens nothing.
 */
export function openForAsker(
	call: ArrivedCall,
	{ reader, side }: { readonly reader: PersonId | undefined; readonly side: SessionSide | undefined },
): void {
	const details = detailsOf(call.details);
	const asker = details?.to.person ?? (call.turn?.kind === "person" ? call.turn.person : undefined);
	const thing = details?.thing ?? thingArgument(call.args);
	if (side === undefined || thing === undefined || asker === undefined || reader !== asker) return;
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
