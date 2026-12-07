// Tick rows (item 112) as the store writes them, inside its transactions: one source's rows replaced all or none
// (`setTicks`), one cell's manual row set (`setTick`: every other source's rows of the cell stay, target §11), a new
// link's default ticks and its maker's rows. Each row written is checked where its party may be named (`placement.ts`:
// a workspace-managed group only in its subtree, a Guests group's rows included, no management tick given to the Agents
// row, no owner's Manage ticks withheld). Every row is written at the kind's current contract version; before a
// source's rows of one party on one thing change, its older rows there are written back at the current version, read
// through Chord's `tickMapping` as the index reads them (decision 172), so an edit names the ticks as they read now. A
// row at a version the history lacks stays as it is (it fails closed where it is read, decision 177). Whether a row may
// be written (`cellOf`) is decided over the caches: in a server write's body (`setTicks`: it holds the store's line, so
// the caches are as of its turn), and for a caller's cell in its write's step check (`Workspace.setTick`: the caller's
// Manage ticks first, then this; its body only stages). None checks a caller here.

import {
	and,
	eq,
	invalid,
	type KindName,
	type PartyKey,
	query,
	type SourceKey,
	type TableItem,
	type TableOf,
	type ThingOrWorkspaceId,
	type Tx,
	tickMapping,
	ticksOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Reads } from "./caches.ts";
import { MANUAL } from "./callers.ts";
import type { TickInput } from "./contract.server.ts";
import {
	asThing,
	type Party,
	partyKey,
	pluginOfName,
	type Source,
	sourceKey,
	type TickFor,
	WORKSPACE_KIND,
} from "./contract.ts";
import type { DefaultTicks } from "./declaration.ts";
import { covers } from "./declaration.ts";
import { type KindInfo, type Makers, tickFor } from "./kind.ts";
import { isMakeTick, type MakeTick, makeTickTarget } from "./makes.ts";
import { messages } from "./messages.ts";
import { tickRowRefusal } from "./placement.ts";
import { audienceOf } from "./rules.ts";
import { type Things, TickRows } from "./tables.ts";
import type { Without } from "./workspace.ts";

/** The tables grants are written in. */
export type TickTables = {
	readonly ticks: TableOf<typeof TickRows>;
	readonly things: TableOf<typeof Things>;
};

/** One row's cell as `cellOf` decides it: its thing's kind and that kind's data, or why it may not be written. */
export type Cell =
	| { readonly kind: "cell"; readonly thingKind: KindName; readonly info: KindInfo }
	| { readonly kind: "refused"; readonly error: Error };

/**
 * Whom a Make tick's name names, as the store resolves it now: a kind's or workspace kind's `makers`, or an interface
 * (every kind implementing it, each capped by its own).
 */
export type MakeTarget = { readonly kind: "makers"; readonly makers: Makers } | { readonly kind: "interface" };

/** A refused cell. */
function refused(error: Error): Cell {
	return { kind: "refused", error };
}

/**
 * A party that makes things (decision 90): a person, or one session's agent; none for a thing, a provider, a plugin.
 */
export function makerParty(by: Source): Party | undefined {
	switch (by.kind) {
		case "person":
			return { kind: "person", person: by.person };
		case "agent":
			return { kind: "agent", session: by.session };
		default:
			return undefined;
	}
}

/** The grant writes of one store object. */
export class TickWrites {
	readonly #t: TickTables;
	readonly #c: Reads;
	readonly #kind: (kind: KindName) => TableItem<KindInfo> | undefined;
	readonly #makeTarget: (name: KindName) => MakeTarget | undefined;

	/**
	 * Writes in `t`, deciding a server write's rows over the store's caches `c`; `kind` answers a registered kind
	 * (`undefined` for one no plugin registers), `makeTarget` whom a Make tick's name names now (`undefined`: nobody
	 * registers it).
	 */
	constructor(
		t: TickTables,
		c: Reads,
		kind: (kind: KindName) => TableItem<KindInfo> | undefined,
		makeTarget: (name: KindName) => MakeTarget | undefined,
	) {
		this.#t = t;
		this.#c = c;
		this.#kind = kind;
		this.#makeTarget = makeTarget;
	}

	/**
	 * Writes `source`'s rows `grants`, each at its kind's current version; one without `gives` is removed, whatever its
	 * tick. A written row's tick is one its kind has (on a workspace's own line: a stored workspace tick, or a Make
	 * tick naming a registered kind, workspace kind or interface, `makes.ts`); a giving one only where the thing is
	 * linked (or at a workspace itself, item 88), given only to whom it is for (a Make tick's: whom its makers admit);
	 * a written one only where its party may be named (`tickRowRefusal`). Removing a row is always allowed.
	 */
	async setTicks(tx: Tx, source: Source, grants: readonly TickInput[]): Promise<null> {
		const upgraded = new Set<string>();
		for (const input of grants) {
			const cell = this.cellOf(this.#c, input);
			if (cell.kind === "refused") throw cell.error;
			await this.#write(tx, source, input, cell, upgraded);
		}
		return null;
	}

	/**
	 * Whether row `input` may be written (see `setTicks`), over the caches `c` as of the write's turn: its cell, or the
	 * refusal (an unregistered kind's too). A step check reads it through `read`; a server write over the store's
	 * caches.
	 */
	cellOf(c: Reads, { workspace, thing, party, tick, gives }: TickInput): Cell {
		const own = thing === workspace;
		const link = own ? undefined : c.links.get({ workspace, thing: asThing(thing) });
		if (gives === true && link === undefined && !own) {
			return refused(
				invalid("args", `things: ${thing} is not linked in ${workspace}: ticks are given where it is`, {
					message: messages.message("belowLink"),
				}),
			);
		}
		// A workspace's own rows are of the `Workspace` contract (a workspace is no thing: its line, not a row).
		const kind = own
			? c.workspaces.get({ workspace }) === undefined
				? undefined
				: WORKSPACE_KIND
			: (link?.kind ?? c.things.get({ thing: asThing(thing) })?.kind);
		if (kind === undefined) return refused(invalid("args", `things: no thing ${thing}`));
		const info = this.#kind(kind)?.value;
		if (info === undefined) return refused(invalid("args", `things: no kind ${kind}`));
		const forWhom =
			isMakeTick(tick) && own && kind === WORKSPACE_KIND ? this.#makeTickFor(tick) : tickFor(info, tick);
		if (gives !== undefined && forWhom === undefined) {
			return refused(invalid("args", `things: ${kind} has no tick ${tick}`));
		}
		if (gives === true && !covers(forWhom!, audienceOf(party.kind))) {
			return refused(
				invalid("args", `things: ${tick} of ${kind} cannot be given to ${partyKey(party)}`, {
					message: messages.message("tickNotFor", tick, partyKey(party)),
				}),
			);
		}
		const placed = gives === undefined ? undefined : tickRowRefusal(c, { workspace, thing, party, tick, gives });
		if (placed !== undefined) return refused(placed);
		return { kind: "cell", thingKind: kind, info };
	}

	/** Writes row `input` of `source` in its decided `cell` (its source's older rows there upgraded first, once). */
	async #write(tx: Tx, source: Source, input: TickInput, cell: Cell & { kind: "cell" }, upgraded: Set<string>) {
		const { workspace, thing, party, tick, gives } = input;
		const key = { workspace, thing, partyKey: partyKey(party), tick, sourceKey: sourceKey(source) };
		// The source's older rows of the party there, written back at the current version first, so the edit names the
		// ticks as they read now; once per thing and party in one write (a Map key, built once).
		const at = `${workspace}\n${thing}\n${key.partyKey}`;
		if (!upgraded.has(at)) {
			upgraded.add(at);
			await this.#upgrade(tx, key, cell.info);
		}
		if (gives === undefined) tx.delete(this.#t.ticks, key);
		else this.grant(tx, { workspace, thing, party, source, tick, gives, info: cell.info });
	}

	/**
	 * Whom Make tick `tick` can be given (decision 114): `@make:*` all; a kind's or workspace kind's whom its `makers`
	 * admit (`anyone`: all, `people`: people), `undefined` for one only its plugin makes; an interface's all (each kind
	 * of it capped by its own `makers` where it is offered); `undefined` for a name nobody registers.
	 */
	#makeTickFor(tick: MakeTick): TickFor | undefined {
		const target = makeTickTarget(tick);
		if (target.kind === "any") return "all";
		const named = this.#makeTarget(target.name);
		if (named === undefined) return undefined;
		return named.kind === "interface" ? "all" : audienceOfMakers(named.makers);
	}

	/**
	 * One cell (item 112, target §11): `party`'s `tick` on `thing` written in `workspace`, its manual row (`MANUAL`: a
	 * person's or an agent's act by hand, no one's to take back) given or withheld (`gives`), or gone (`gives` left
	 * out), as `setTicks` writes a row of that source. Every other source's rows of the cell stay (the maker's, a
	 * kind's defaults: routes like any other). `cell` is what `cellOf` gave over the store's caches as of the write's
	 * turn: nothing is staged for a refused one, which the write's step check refuses (after the caller's Manage
	 * ticks).
	 */
	async setTick(tx: Tx, args: TickInput, cell: Cell): Promise<null> {
		if (cell.kind === "cell") await this.#write(tx, MANUAL, args, cell, new Set());
		return null;
	}

	/**
	 * A new link's default ticks `granted` (source: the kind's plugin, item 93): each party's ticks but those `without`
	 * names, at `workspace` (a workspace's own: at itself, item 88), each checked as a written grant is.
	 */
	defaults(
		tx: Tx,
		{
			workspace,
			thing,
			item,
			granted,
			without,
		}: {
			workspace: WorkspaceId;
			thing: ThingOrWorkspaceId;
			item: TableItem<KindInfo>;
			granted: DefaultTicks;
			without: Without | undefined;
		},
	): void {
		const source: Source = { kind: "plugin", plugin: pluginOfName(item.value.name) };
		const parties = [
			[{ kind: "everyone" }, granted.everyone, without?.everyone],
			[{ kind: "agents" }, granted.agents, without?.agents],
		] as const;
		for (const [party, ticks, left] of parties) {
			if (ticks === undefined || left === "all") continue;
			for (const tick of ticks) {
				// Each default is a tick for its party: `checkKind` refused any other at the declaration.
				if (left?.includes(tick) === true) continue;
				this.grant(tx, {
					workspace,
					thing,
					party,
					source,
					tick,
					gives: true,
					info: item.value,
				});
			}
		}
	}

	/**
	 * Its maker's rows on a new thing (decision 90): every tick of the kind for the maker's audience (`only`, when
	 * given: those of them a workspace's agent maker gets, target §8), at `workspace`, the maker its source; none for a
	 * maker that is no party (a plugin, a provider, a thing).
	 */
	giveMaker(
		tx: Tx,
		{
			workspace,
			thing,
			info,
			by,
			only,
		}: {
			workspace: WorkspaceId;
			thing: ThingOrWorkspaceId;
			info: KindInfo;
			by: Source;
			only?: ReadonlySet<string>;
		},
	): void {
		const maker = makerParty(by);
		if (maker === undefined) return;
		const audience = audienceOf(maker.kind);
		for (const { name } of ticksOf(info.contract)) {
			// Each of the contract's ticks has its `for` (`forOf`).
			if (!covers(tickFor(info, name)!, audience) || (only !== undefined && !only.has(name))) continue;
			this.grant(tx, {
				workspace,
				thing,
				party: maker,
				source: by,
				tick: name,
				gives: true,
				info,
			});
		}
	}

	/** Puts one tick row of kind `info` (its name and its contract's version on the row). */
	grant(
		tx: Tx,
		{
			info,
			...row
		}: {
			workspace: WorkspaceId;
			thing: ThingOrWorkspaceId;
			party: Party;
			source: Source;
			tick: string;
			gives: boolean;
			info: KindInfo;
		},
	): void {
		tx.put(this.#t.ticks, {
			...row,
			kind: info.name,
			version: info.contract.version,
			partyKey: partyKey(row.party),
			sourceKey: sourceKey(row.source),
		});
	}

	/**
	 * Writes back the rows of `key`'s source for its party on its thing in its workspace that are at an older version
	 * than `info`'s, through `tickMapping`: a renamed tick under its new name, a split one as each target, a removed
	 * one gone. Where a given and a withheld output meet at one tick it stays withheld, as the index reads them (a
	 * row's key has no `gives`, so one stands). A row at a version the history lacks, or naming a tick its version
	 * never had, stays as it is (read as such: failing closed, or ignored). An output meeting a row of its tick at the
	 * current version is not put unless it withholds what that row gives.
	 */
	async #upgrade(
		tx: Tx,
		key: { workspace: WorkspaceId; thing: ThingOrWorkspaceId; partyKey: PartyKey; sourceKey: SourceKey },
		info: KindInfo,
	): Promise<void> {
		const { workspace, thing, partyKey: party, sourceKey: source } = key;
		const mine = query(TickRows).where((g) =>
			and(eq(g.workspace, workspace), eq(g.thing, thing), eq(g.partyKey, party), eq(g.sourceKey, source)),
		);
		const rows = [];
		for await (const row of tx.rows(this.#t.ticks, mine)) rows.push(row);
		const version = info.contract.version;
		const current = new Map(rows.filter((row) => row.version === version).map((row) => [row.tick, row]));
		const outputs = new Map<string, (typeof rows)[number]>();
		for (const row of rows) {
			if (row.version === version) continue;
			const now = tickMapping(info.contract, row.version)?.get(row.tick);
			// A version the history lacks, or a name its version never had: kept as it is (read as such, decisions 177,
			// 82, 91).
			if (now === undefined) continue;
			tx.delete(this.#t.ticks, { workspace, thing, partyKey: party, tick: row.tick, sourceKey: source });
			for (const tick of now) {
				const before = outputs.get(tick);
				if (before === undefined || (before.gives && !row.gives)) outputs.set(tick, { ...row, tick, version });
			}
		}
		for (const [tick, row] of outputs) {
			const there = current.get(tick);
			if (there !== undefined && (row.gives || !there.gives)) continue;
			tx.put(this.#t.ticks, row);
		}
	}
}

/** Whom a Make tick of a kind or member with `makers` can be given: `anyone` all, `people` people, `plugin` nobody. */
function audienceOfMakers(makers: Makers): TickFor | undefined {
	return makers === "anyone" ? "all" : makers === "people" ? "people" : undefined;
}
