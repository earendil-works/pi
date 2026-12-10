// Thing kinds as mention types on the session's worker (target §6, "Thing kinds"): a kind that opted in with
// `thingMention` on the page does on the worker too, `thingMention(self, Kind, { expand? })`. Nothing is held for it:
// as a kind's tool does, the check and the expansion open the mentioned thing for their call (`getThing`, as the
// session's agents: through the session, else at its place), so a mention reads exactly what a tool could. A thing is
// readable while it opens with a tick granted; refused (gone, of another kind, no role where it is) it is unavailable.
// Its expansion is the kind's own `expand` with the reference opened for the call, else the generic one: no content,
// its id and kind only (whether any tool takes it is the agents' own lookup: no namespace is looked up per mention).
// The kind is written in agent form (`pi__notes__notes`), as every listing the agents read names it.

import {
	agentKind,
	type Ctx,
	type FacetSelf,
	type IdOf,
	isChordError,
	type P4Principal,
	type Reference,
	type ThingKind,
} from "@earendil-works/p4/v1";
import { getThing } from "@earendil-works/p4/v1/worker/harness";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import { defineMentionType } from "./contract.ts";
import { type Availability, type Budget, mentionExpander } from "./contract.worker.ts";
import { ThingSubject } from "./thing-subject.ts";

/** A thing kind as `thingMention` takes it: the parts of `ThingKind` `getThing` reads. */
type MentionableKind = Pick<ThingKind, "kind" | "name" | "contract" | "info" | "~input" | "~views">;

/** What a kind gives its mentions on the worker: its own expansion of a thing (none: the generic one). */
export type ThingMentionWorker<K extends MentionableKind> = {
	/**
	 * What the model reads of the thing `ref` names (opened for this call as the agents, in `ctx`) within `budget`:
	 * `unavailable` when the tick it reads with is not on `ref` (`withTicks`: no id, no content reach the model). The ids
	 * with their kind come from the plugin. `cut`: what was left out and how to get it.
	 */
	readonly expand?: (
		ref: Reference<K["contract"]>,
		budget: Budget,
		ctx: Ctx<P4Principal>,
	) => Promise<
		| {
				readonly kind: "expanded";
				readonly content: readonly (TextContent | ImageContent)[];
				readonly cut?: string;
		  }
		| { readonly kind: "unavailable" }
	>;
};

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/** Makes things of `Kind` mentionable on the worker, expanded by `parts.expand` or generically. */
export function thingMention<K extends MentionableKind>(
	self: FacetSelf,
	Kind: K,
	parts: ThingMentionWorker<K> = {},
): void {
	/** The thing `subject` names, opened for the call in `ctx` with a tick granted; `undefined` when it isn't. */
	const opened = async ({ thing }: ThingSubject, ctx: Ctx<P4Principal>) => {
		try {
			// A mention's thing is of its type's kind, or refused as one: `getThing` checks it.
			const ref = await getThing(Kind, thing as IdOf<K>, ctx);
			// Every reference has `granted`, which TypeScript can't see of a generic kind's contract's reference.
			return (ref as { readonly granted: ReadonlySet<string> }).granted.size > 0 ? ref : undefined;
		} catch (error) {
			// Unreachable as the agents (`getThing`'s one refusal, whatever the cause): no id, no content.
			if (isChordError(error, "forbidden")) return undefined;
			throw error;
		}
	};
	mentionExpander(self, defineMentionType(Kind.name, ThingSubject), {
		available: async (subject, _at, ctx) => ((await opened(subject, ctx)) === undefined ? UNAVAILABLE : READABLE),
		expand: async (subject, _at, budget, ctx) => {
			const ref = await opened(subject, ctx);
			if (ref === undefined) return { kind: "unavailable" };
			const attributes = [
				["kind", agentKind(Kind.name)],
				["thing", subject.thing],
			] as const;
			if (parts.expand === undefined)
				return {
					kind: "expanded",
					attributes,
					content: [
						{
							type: "text",
							text: `A thing of kind ${agentKind(Kind.name)}, id ${subject.thing}.`,
						},
					],
				};
			const expanded = await parts.expand(ref, budget, ctx);
			if (expanded.kind === "unavailable") return expanded;
			const { content, cut } = expanded;
			return cut === undefined
				? { kind: "expanded", attributes, content }
				: { kind: "expanded", attributes, content, cut };
		},
	});
}
