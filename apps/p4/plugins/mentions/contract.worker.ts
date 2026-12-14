// The mentions plugin's contract for worker facets (`@earendil-works/p4/v1/worker/mentions`, target §6, §19): how a
// mention type expands for the session's agents. A type's worker side (`mentionExpander`) answers whether the agents
// may read a subject now (`available`: no content read; the composer's marks) and what the model reads of it within a
// budget (`expand`), both run as the agents: in a call scope of the session's worker of their own (`ctx`, its
// references released when the call settles), with the session's objects (`ExpandAt.objects`), never as the person who
// sent it. `MentionExpanders` holds them by type name (the first by plugin name wins a name, a second is reported).
// `SlashRewrites` holds the one rewrite of a send whose said text starts with `/` (the prompt plugin's templates), run
// as the agents before the mentions expand. `Expansion` is the worker's local object that turns a send's said text and
// mentions into the text the harness places and the blocks it places after it, within the input's budget. Types and
// registrations only.

import {
	arr,
	type Context,
	type Ctx,
	collect,
	EpochMs,
	type FacetSelf,
	type JsonValue,
	method,
	obj,
	type P4Principal,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import {
	ConversationKey,
	ExpandedInput,
	type Location,
	type LocationInput,
	PlacedMention,
} from "@earendil-works/p4/v1/harness";
import type { ExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { SessionObjects } from "@earendil-works/p4/v1/worker/harness";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import { MENTIONS_MAX, type MentionType } from "./contract.ts";
import { mentionsPlugin } from "./plugin.ts";

export { type ThingMentionWorker, thingMention } from "./things-type.ts";

/**
 * Where a mention is expanded: the session's objects (its workspace, its agent thing), the conversation sent to,
 * where that conversation's tools run now (`tools`: its location and the environment its tools get there, a machine
 * held with Work now; `undefined` without either), for a type that reads as a tool would (a file), and the environment
 * the agents get at another location (`envAt`: a machine they hold with Work now; `undefined` elsewhere).
 */
export type ExpandAt = {
	readonly objects: SessionObjects;
	readonly conversation: ConversationKey;
	readonly tools: (context: Context) => Promise<ToolsAt | undefined>;
	readonly envAt: (location: LocationInput, context: Context) => Promise<ExecutionEnv | undefined>;
};

/** Where a conversation's tools run: its location (a machine and a folder) and their environment there. */
export type ToolsAt = { readonly location: Location; readonly env: ExecutionEnv };

/** Whether the agent may read a subject now. */
export type Availability = { readonly kind: "readable" } | { readonly kind: "unavailable" };

/** How much one mention's expansion may take: text bytes (UTF-8), text lines, images. */
export type Budget = { readonly bytes: number; readonly lines: number; readonly images: number };

/**
 * What a type's `expand` answers: the subject expanded (the ids with their kind as attributes of its `<mention>` block,
 * the content within the budget, and what was left out and how to get it, in `cut`), unavailable to the agent (with
 * why and what would make it readable, `reason`: fixed words naming nothing the agents may not know; none: the
 * plugin's own), or failed with a reason the model reads.
 */
export type Expanded =
	| {
			readonly kind: "expanded";
			/**
			 * Attribute names and values for the `<mention>` block: the ids with their kind (`thing`, `kind`, `path`),
			 * and fixed words the model needs to use them (`note`: a file read on another machine than its tools').
			 */
			readonly attributes: readonly (readonly [string, string])[];
			readonly content: readonly (TextContent | ImageContent)[];
			/** What was left out and how to get it ("312 more items; checklist__read gives them"). */
			readonly cut?: string;
	  }
	| { readonly kind: "unavailable"; readonly reason?: string }
	| { readonly kind: "failed"; readonly reason: string };

/**
 * A type's worker side, run as the session's agents: `ctx` is a call scope of the session's worker of its own for this
 * call (what it opens there, `getThing`'s references, is released when the call settles), ending with the composer's
 * ask or the send's deadline.
 */
export type MentionTypeWorker<R extends JsonValue> = {
	/** Whether the agents may read what `subject` names now: no content read (a grant, a thing opened for the call). */
	readonly available: (subject: R, at: ExpandAt, ctx: Ctx<P4Principal>) => Availability | Promise<Availability>;
	/**
	 * What the model reads of `subject`, within `budget` (checking again itself: the grant may have changed since
	 * `available`); the plugin wraps it in its `<mention>` block.
	 */
	readonly expand: (subject: R, at: ExpandAt, budget: Budget, ctx: Ctx<P4Principal>) => Promise<Expanded>;
};

/** One type's worker side, as `MentionExpanders` keeps it (its subject's type erased). */
export type MentionExpanderEntry = {
	readonly type: MentionType<JsonValue>;
	readonly worker: MentionTypeWorker<JsonValue>;
};

/** Every type's worker side, by type name (the first by plugin name wins a name; a second is reported). */
export const MentionExpanders = mentionsPlugin.registry<
	readonly MentionExpanderEntry[],
	ReadonlyMap<string, TableItem<MentionExpanderEntry>>
>("expanders", { version: 1 });

/** Gives mention type `type` its worker side on every session's worker. */
export function mentionExpander<R extends JsonValue>(
	self: FacetSelf,
	type: MentionType<R>,
	worker: MentionTypeWorker<R>,
): void {
	// The registry keeps every type erased: a subject reaches `worker` only after `type.subject` checked it.
	collect(self, MentionExpanders, [{ type, worker } as unknown as MentionExpanderEntry]);
}

/** A send's said text and its mentions at their places in it, in the text's order. */
export type Said = { readonly text: string; readonly mentions: readonly PlacedMention[] };

/**
 * The rewrite of a send whose said text starts with `/` at its first character, run as the session's agents (in a call
 * scope of the session's worker of its own, as an expansion is) before the mentions expand: the said text that takes
 * the send's place, with every mention placed in it exactly once, in the text's order; `undefined`: sent as typed.
 */
export type SlashRewrite = (said: Said, at: ExpandAt, ctx: Ctx<P4Principal>) => Promise<Said | undefined>;

/** The one rewrite of a send starting with `/` (a second contribution is reported; `null`: none). */
export const SlashRewrites = mentionsPlugin.registry<SlashRewrite, SlashRewrite | null>("slash-rewrites", {
	version: 1,
});

/**
 * The worker's expansion of a send's said `text` and its mentions, for the sessions plugin's
 * `AgentConversation.submit`: called inside the harness's `submit` (`OpenHarness.submit`'s `mentions`), once it is
 * ready, with the send's one `deadline`. A text starting with `/` is rewritten first (`SlashRewrites`). Runs each type's
 * `expand` as the agents within the input's budget until `deadline`, and answers the text with each mention's outcome
 * and its blocks, in order, at its place in that text (a mention of a type this worker doesn't have stored with no
 * subject). Refuses a subject its type's schema refuses (wire input).
 */
export const Expansion = mentionsPlugin.local("expansion", {
	version: 2,
	params: {},
	members: {
		expand: method(
			obj({
				conversation: ConversationKey,
				text: str(),
				mentions: arr(PlacedMention, { max: MENTIONS_MAX }),
				deadline: EpochMs,
			}),
			ExpandedInput,
		),
	},
});
