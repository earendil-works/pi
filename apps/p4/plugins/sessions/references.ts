// The sessions plugin's stored choices counted for a move's report (target §8, "Moving a workspace"; §19,
// `ThingReferences`): in the moved subtree, the live sessions' locations and models (each session's defaults and its
// conversations' own choices) and the session defaults linked there, each naming a thing that stops coming. Each is
// read the cheaper of two ways: the rows naming those things, by their indexes, kept where `under` holds them, when
// they are fewer than `under.size`; else what `under` holds, by key.

import type { Ctx, FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { type SubtreeSessions, serveThingReferences } from "@earendil-works/p4/v1/server";
import { SessionDefaultsKind } from "./contract.ts";
import { DefaultsStore } from "./defaults.ts";
import { messages } from "./messages.ts";
import { AgentStore, type ChoiceTally, choiceTally } from "./store.ts";

/** Serves the sessions plugin's `ThingReferences` on `host`. */
export function serveReferences(host: FacetHost<P4Principal>): void {
	serveThingReferences(host, {
		name: "sessions.choices",
		references: async (things, under, ctx) => {
			const [sessions, defaults] = await Promise.all([
				sessionChoices(things, under, ctx),
				defaultsChoices(things, under, ctx),
			]);
			return [
				...sessions.map(({ thing, what, count }) => ({ thing, what: WHAT[what], count })),
				...defaults.map(({ thing, count }) => ({ thing, what: messages.message("choiceDefaults"), count })),
			];
		},
	});
}

/** What each kind of a session's choice is called in the report. */
const WHAT = { location: messages.message("choiceLocation"), model: messages.message("choiceModel") };

/** How many of the live sessions' choices in `under` name each of `things`, by kind (see the file's head). */
export async function sessionChoices(
	things: readonly string[],
	under: SubtreeSessions,
	ctx: Ctx<P4Principal>,
): Promise<readonly ChoiceTally[]> {
	const store = await ctx.get(AgentStore, {});
	// A method's arguments are its own to keep (mutable): a copy of the few lost things.
	const named = [...things];
	if ((await store.choiceCount({ things: named }, ctx)) >= under.size) {
		return store.choicesOf({ sessions: [...under.ids()], things: named }, ctx);
	}
	const tally = choiceTally();
	for (const { session, thing, what } of await store.choicesNaming({ things: named }, ctx)) {
		if (under.has(session)) tally.add(what, thing);
	}
	return tally.tallies();
}

/** How many of the session defaults linked in `under` name each of `things` (see the file's head). */
export async function defaultsChoices(
	things: readonly string[],
	under: SubtreeSessions,
	ctx: Ctx<P4Principal>,
): Promise<readonly { readonly thing: string; readonly count: number }[]> {
	const store = await ctx.get(DefaultsStore, {});
	const named = [...things];
	if ((await store.namingCount({ things: named }, ctx)) >= under.size) {
		return store.namingOf({ defaults: [...under.linkedOf(SessionDefaultsKind.name)], things: named }, ctx);
	}
	const counts = new Map<string, number>();
	for (const { defaults, thing } of await store.naming({ things: named }, ctx)) {
		if (under.linked(defaults)) counts.set(thing, (counts.get(thing) ?? 0) + 1);
	}
	return [...counts].map(([thing, count]) => ({ thing, count }));
}
