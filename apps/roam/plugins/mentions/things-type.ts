// Thing kinds as mention types on the session's worker (target §6, "Thing kinds").
// Nothing is held: as a kind's tool does, the check and the expansion open the thing for their call as the agents, so a
// mention reads exactly what a tool could. The generic expansion gives only the id and kind: no namespace is looked up
// per mention. The kind is written in agent form (`pi__markdown_documents__document`), as every listing the agents read names it. The
// kind and the id are the mention's ids, on its block also where the agents can't open the thing.

import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import {
	agentKind,
	type Ctx,
	type FacetSelf,
	type IdOf,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type ThingKind,
} from "@earendil-works/pi-roam/v1";
import { getThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ThingSubject, thingMentionType } from "./contract.ts";
import { type Availability, type Budget, type MentionAttribute, mentionExpander } from "./contract.worker.ts";

/** A thing kind as `thingMention` takes it: the parts of `ThingKind` `getThing` reads. */
type MentionableKind = Pick<ThingKind, "kind" | "name" | "contract" | "info" | "~input">;

/** What a kind gives its mentions on the worker: its own expansion of a thing (none: the generic one). */
export type ThingMentionWorker<K extends MentionableKind> = {
	/**
	 * What the model reads of the thing `ref` names (opened for this call as the agents, in `ctx`) within `budget`:
	 * `unavailable` when the tick it reads with is not on `ref` (`withTicks`: no content reaches the model).
	 * The ids with their kind come from the plugin. `cut`: what was left out and how to get it.
	 */
	readonly expand?: (
		ref: Reference<K["contract"]>,
		budget: Budget,
		ctx: Ctx<PiRoamPrincipal>,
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

/** A thing's block reads nothing past its ids. */
const NO_ATTRIBUTES: readonly MentionAttribute[] = [];

/** Makes things of `Kind` mentionable on the worker, expanded by `parts.expand` or generically. */
export function thingMention<K extends MentionableKind>(
	self: FacetSelf,
	Kind: K,
	parts: ThingMentionWorker<K> = {},
): void {
	/** The thing `subject` names, opened for the call in `ctx` with a tick granted; `undefined` when it isn't. */
	const opened = async ({ thing }: ThingSubject, ctx: Ctx<PiRoamPrincipal>) => {
		try {
			// A mention's thing is of its type's kind, or refused as one: `getThing` checks it.
			const ref = await getThing(Kind, thing as IdOf<K>, ctx);
			// Every reference has `granted`, which TypeScript can't see of a generic kind's contract's reference.
			return (ref as { readonly granted: ReadonlySet<string> }).granted.size > 0 ? ref : undefined;
		} catch (error) {
			// Unreachable as the agents (`getThing`'s one refusal, whatever the cause): no content.
			if (isChordError(error, "forbidden")) return undefined;
			throw error;
		}
	};
	mentionExpander(self, thingMentionType(Kind), {
		ids: ({ thing }) => [
			["kind", agentKind(Kind.name)],
			["thing", thing],
		],
		available: async (subject, _at, ctx) => ((await opened(subject, ctx)) === undefined ? UNAVAILABLE : READABLE),
		expand: async (subject, _at, budget, ctx) => {
			const ref = await opened(subject, ctx);
			if (ref === undefined) return { kind: "unavailable" };
			if (parts.expand === undefined)
				return {
					kind: "expanded",
					attributes: NO_ATTRIBUTES,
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
				? { kind: "expanded", attributes: NO_ATTRIBUTES, content }
				: { kind: "expanded", attributes: NO_ATTRIBUTES, content, cut };
		},
	});
}
