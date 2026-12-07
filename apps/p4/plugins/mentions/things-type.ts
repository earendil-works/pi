// Thing kinds as mention types on the session's worker (target §6, "Thing kinds"): a kind that opted in with
// `thingMention` on the page does on the worker too, `thingMention(self, Kind, { expand? })`, which also has the holding
// hold the kind's things without a part (`holdKind`). A thing is readable while the agent holds it now: listed with a
// grant in the holding last applied, and its reference live with a tick granted (the list is as published; the
// reference says whether it loads again, failed, or lost its ticks since). Its expansion is the kind's own `expand` with
// the held thing, else the generic one: no content, its id and kind, so the model's tools of that kind can take it;
// always as the agent.

import type { Context, FacetSelf, ThingKind } from "@earendil-works/p4/v1";
import { type HeldThing, holdKind } from "@earendil-works/p4/v1/worker";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import { defineMentionType } from "./contract.ts";
import { type Availability, type Budget, type ExpandAt, mentionExpander } from "./contract.worker.ts";
import { ThingSubject } from "./thing-subject.ts";

/** A thing kind as `thingMention` takes it: the parts of `ThingKind` the session's held lists read. */
type MentionableKind = Pick<ThingKind, "kind" | "name" | "contract" | "info" | "~input" | "~views">;

/** What a kind gives its mentions on the worker: its own expansion of a held thing (none: the generic one). */
export type ThingMentionWorker<K extends MentionableKind> = {
	/**
	 * What the model reads of `held` within `budget`, as the agent: `unavailable` when the tick it reads with is not on
	 * `held.ref` now (`withTicks` at the call: no id, no content reach the model). The ids with their kind come from the
	 * plugin. `cut`: what was left out and how to get it.
	 */
	readonly expand?: (
		held: HeldThing<K>,
		budget: Budget,
		context: Context,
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
	holdKind(self, Kind);
	const held = ({ thing }: ThingSubject, at: ExpandAt): HeldThing<K> | undefined => {
		const found = at.session.things(Kind).find((each) => each.thing === thing);
		if (found === undefined || found.granted.size === 0) return undefined;
		// Every held reference has `granted` (the ticks granted now), which TypeScript can't see of a generic kind's.
		const ref = found.ref as typeof found.ref & { readonly granted: ReadonlySet<string> };
		return ref.state.value.kind === "live" && ref.granted.size > 0 ? found : undefined;
	};
	mentionExpander(self, defineMentionType(Kind.name, ThingSubject), {
		available: (subject, at) => (held(subject, at) === undefined ? UNAVAILABLE : READABLE),
		expand: async (subject, at, budget, context) => {
			const found = held(subject, at);
			if (found === undefined) return { kind: "unavailable" };
			const attributes = [
				["kind", Kind.name],
				["thing", subject.thing],
			] as const;
			if (parts.expand === undefined)
				return {
					kind: "expanded",
					attributes,
					content: [
						{
							type: "text",
							text: `A thing of kind ${Kind.name}, id ${subject.thing}: tools of its kind take the id.`,
						},
					],
				};
			const expanded = await parts.expand(found, budget, context);
			if (expanded.kind === "unavailable") return expanded;
			const { content, cut } = expanded;
			return cut === undefined
				? { kind: "expanded", attributes, content }
				: { kind: "expanded", attributes, content, cut };
		},
	});
}
