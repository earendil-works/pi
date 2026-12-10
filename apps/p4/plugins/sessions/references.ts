// The sessions plugin's stored choices counted for a move's report (target §8, "Moving a workspace"; §19,
// `ThingReferences`): in the moved subtree, the live sessions' locations and models (each session's defaults and its
// conversations' own choices) and the session defaults living there, each naming a thing that stops coming. Each is
// read the cheaper of two ways, decided by reading: the rows naming those things, in their indexes' order, while they
// are no more than the subtree's workspaces together (then kept where `under` holds them, and they are the answer); once
// more are there, what `under` holds, by key. Neither read visits more than that many index entries (and one) to decide.

import type { Ctx, FacetHost, MessageData, P4Principal, QueryPage, ThingId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ProviderId } from "@earendil-works/p4/v1/providers";
import { type SubtreeSessions, serveThingReferences } from "@earendil-works/p4/v1/server";
import { type AgentThingId, type SessionDefaultsId, SessionDefaultsKind } from "./contract.ts";
import { DefaultsStore } from "./defaults.ts";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { AgentStore } from "./store.ts";

/** How many choices of one kind (`what`: its message) name `thing`. */
type Tally = { readonly thing: ThingId; readonly what: MessageData; readonly count: number };

/** Serves the sessions plugin's `ThingReferences` on `host`. */
export function serveReferences(host: FacetHost<P4Principal>): void {
	serveThingReferences(host, {
		name: sessionsPlugin.id("choices"),
		references: async (things, under, ctx) => {
			const [sessions, defaults] = await Promise.all([
				sessionChoices(things, under, ctx),
				defaultsChoices(things, under, ctx),
			]);
			return [...sessions, ...defaults];
		},
	});
}

/** What each kind of a stored choice is called in the report. */
const LOCATION = messages.message("choiceLocation");
const MODEL = messages.message("choiceModel");
const DEFAULTS = messages.message("choiceDefaults");

/** How many of the live sessions' choices in `under` name each of `things`, by kind (see the file's head). */
export async function sessionChoices(
	things: readonly ThingId[],
	under: SubtreeSessions,
	ctx: Ctx<P4Principal>,
): Promise<readonly Tally[]> {
	if (under.workspaces.size === 0) return [];
	const store = await ctx.get(AgentStore, {});
	// A method's arguments are its own to keep (mutable): a copy of the few lost things.
	const args = { things: [...things] };
	const tally = new Counts();
	const naming = await atMost(
		[
			{ what: LOCATION, column: "machine", page: (n) => store.agentChoices.byMachine.page(args, n, ctx) },
			{ what: MODEL, column: "provider", page: (n) => store.agentChoices.byProvider.page(args, n, ctx) },
			{ what: LOCATION, column: "machine", page: (n) => store.settingChoices.byMachine.page(args, n, ctx) },
			{ what: MODEL, column: "provider", page: (n) => store.settingChoices.byProvider.page(args, n, ctx) },
		],
		under.workspaces.size,
	);
	if (naming !== undefined) {
		for (const { what, thing, row } of naming) if (under.workspaces.has(row.session)) tally.add(what, thing);
		return tally.all();
	}
	// More name them than the subtree holds: each of its sessions' choices by key instead.
	const named = new Set<ThingId>(things);
	const count = (row: Named) => {
		if (named.has(row.machine)) tally.add(LOCATION, row.machine);
		if (named.has(row.provider)) tally.add(MODEL, row.provider);
	};
	const workspaces = [...under.workspaces];
	const agentThings: AgentThingId[] = [];
	for await (const row of everyRow(workspaces.length, (n, after) =>
		store.agentChoices.ofWorkspaces.page({ workspaces }, n, ctx, after === undefined ? {} : { after }),
	)) {
		count(row);
		agentThings.push(row.agentThing);
	}
	for await (const row of everyRow(agentThings.length, (n, after) =>
		store.settingChoices.ofAgentThings.page({ agentThings }, n, ctx, after === undefined ? {} : { after }),
	)) {
		count(row);
	}
	return tally.all();
}

/** How many of the session defaults living in `under` name each of `things` (see the file's head). */
export async function defaultsChoices(
	things: readonly ThingId[],
	under: SubtreeSessions,
	ctx: Ctx<P4Principal>,
): Promise<readonly Tally[]> {
	if (under.workspaces.size === 0) return [];
	const store = await ctx.get(DefaultsStore, {});
	const args = { things: [...things] };
	const tally = new Counts();
	const naming = await atMost(
		[
			{ what: DEFAULTS, column: "machine", page: (n) => store.names.byMachine.page(args, n, ctx) },
			{ what: DEFAULTS, column: "provider", page: (n) => store.names.byProvider.page(args, n, ctx) },
		],
		under.workspaces.size,
	);
	if (naming !== undefined) {
		for (const { thing, row } of naming) if (under.things.has(row.sessionDefaults)) tally.add(DEFAULTS, thing);
		return tally.all();
	}
	// More name them than the subtree holds: the defaults living in it, by key instead.
	const named = new Set<ThingId>(things);
	// The subtree's things of the defaults kind, by kind: each is a defaults thing.
	const sessionDefaults = (under.thingsOfKind.get(SessionDefaultsKind.name) ?? []) as SessionDefaultsId[];
	for await (const row of everyRow(sessionDefaults.length, (n, after) =>
		store.names.ofSessionDefaults.page({ sessionDefaults }, n, ctx, after === undefined ? {} : { after }),
	)) {
		if (named.has(row.machine)) tally.add(DEFAULTS, row.machine);
		if (named.has(row.provider)) tally.add(DEFAULTS, row.provider);
	}
	return tally.all();
}

/** A stored choice's row as far as it names things: its machine and its provider (none: `NO_MACHINE`, `NO_PROVIDER`). */
type Named = { readonly machine: MachineId; readonly provider: ProviderId };

/** One read of rows naming things by one column: what a match counts as, the column, and its page of `n` rows. */
type NamingRead<R> = {
	readonly what: MessageData;
	readonly column: "machine" | "provider";
	page(n: number): Promise<QueryPage<R>>;
};

/**
 * The rows `reads` find, each with the thing its column names and what it counts as, while they are at most `budget`
 * together: each read is one page of the budget left and one more, so a read with more is known by its extra row and
 * nothing past it is visited; `undefined` once they are more.
 */
async function atMost<R extends Named>(
	reads: readonly NamingRead<R>[],
	budget: number,
): Promise<{ readonly what: MessageData; readonly thing: ThingId; readonly row: R }[] | undefined> {
	const found: { readonly what: MessageData; readonly thing: ThingId; readonly row: R }[] = [];
	for (const { what, column, page } of reads) {
		const left = budget - found.length;
		const { items } = await page(left + 1);
		if (items.length > left) return undefined;
		for (const row of items) found.push({ what, thing: row[column], row });
	}
	return found;
}

/**
 * Every row of a read over a list of `listed` keys, a page at a time: 100 rows, or as many as the keys when they are
 * more (as Chord's `rows()` sizes its pages: each page binds the whole list again).
 */
async function* everyRow<R>(
	listed: number,
	page: (n: number, after: string | undefined) => Promise<QueryPage<R>>,
): AsyncIterable<R> {
	const size = Math.max(PAGE, listed);
	let after: string | undefined;
	do {
		const next = await page(size, after);
		yield* next.items;
		after = next.next;
	} while (after !== undefined);
}

/** The rows a by-key read takes per page at least. */
const PAGE = 100;

/** Counts of stored choices by kind and thing. */
class Counts {
	readonly #counts = new Map<MessageData, Map<ThingId, number>>();

	add(what: MessageData, thing: ThingId): void {
		let of = this.#counts.get(what);
		if (of === undefined) {
			of = new Map();
			this.#counts.set(what, of);
		}
		of.set(thing, (of.get(thing) ?? 0) + 1);
	}

	all(): Tally[] {
		return [...this.#counts].flatMap(([what, of]) => [...of].map(([thing, count]) => ({ thing, what, count })));
	}
}
