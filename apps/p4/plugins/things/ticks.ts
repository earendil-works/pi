// Tick rows (item 112) as the store writes them, inside its transactions: one source's rows replaced all or none
// (`setTicks`), one cell set whatever its sources (`setTick`), a new link's default ticks and its maker's rows. Every
// row is written at the kind's current contract version; before a source's rows of one party on one thing change, its
// older rows there are written back at the current version, read through Chord's `tickMapping` as the index reads them
// (decision 172), so an edit names the ticks as they read now. A row at a version the history lacks stays as it is (it
// fails closed where it is read, decision 177). None checks a caller: server code.

import {
	and,
	eq,
	invalid,
	query,
	type TableItem,
	type TableOf,
	type Tx,
	tickMapping,
	ticksOf,
} from "@earendil-works/p4/v1";
import type { Touched } from "./access.ts";
import type { TickInput } from "./contract.server.ts";
import { type Party, partyKey, type Source, sourceKey, WORKSPACE_KIND } from "./contract.ts";
import type { FamilyMembersTable } from "./family.ts";
import { covers, type DefaultTicks, type KindInfo, type Makers, type TickFor, tickFor } from "./kind.ts";
import { isMakeTick, type MakeTick, makeTickTarget } from "./makes.ts";
import { messages } from "./messages.ts";
import { audienceOf } from "./rules.ts";
import { type Links, type Things, TickRows } from "./tables.ts";
import type { Without } from "./workspace.ts";

/** The tables grants are written in, and the kinds as the write sees them. */
export type TickTables = {
	readonly ticks: TableOf<typeof TickRows>;
	readonly links: TableOf<typeof Links>;
	readonly things: TableOf<typeof Things>;
};

/** A party that makes things (decision 90): a person, or one session's agent; none for a thing, a provider, a plugin. */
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
	readonly #kind: (kind: string) => TableItem<KindInfo>;
	readonly #members: () => FamilyMembersTable;

	/**
	 * Writes in `t`; `kind` answers a registered kind (`invalid` for one no plugin registers), `members` the installed
	 * family members now (a Make tick naming one).
	 */
	constructor(t: TickTables, kind: (kind: string) => TableItem<KindInfo>, members: () => FamilyMembersTable) {
		this.#t = t;
		this.#kind = kind;
		this.#members = members;
	}

	/**
	 * Writes `source`'s rows `grants`, each at its kind's current version; one without `gives` is removed, whatever its
	 * tick. A written row's tick is one its kind has (on a workspace's own thing: a stored workspace tick, or a Make tick
	 * naming a registered kind or installed family member, `makes.ts`); a giving one only where the thing is linked (or at
	 * a workspace itself, item 88), given only to whom it is for (a Make tick's: whom its makers admit).
	 */
	async setTicks(tx: Tx, touched: Touched, source: Source, grants: readonly TickInput[]): Promise<null> {
		const upgraded = new Set<string>();
		for (const { workspace, thing, party, tick, gives } of grants) {
			const own = thing === workspace;
			const link = own ? undefined : await tx.get(this.#t.links, { workspace, thing });
			if (gives === true && link === undefined && !own) {
				throw invalid("args", `things: ${thing} is not linked in ${workspace}: ticks are given where it is`, {
					message: messages.message("belowLink"),
				});
			}
			const kind = link?.of ?? (await tx.get(this.#t.things, { thing }))?.kind;
			if (kind === undefined) throw invalid("args", `things: no thing ${thing}`);
			const info = this.#kind(kind).value;
			const forWhom =
				isMakeTick(tick) && own && kind === WORKSPACE_KIND ? this.#makeTickFor(tick) : tickFor(info, tick);
			if (gives !== undefined && forWhom === undefined) throw invalid("args", `things: ${kind} has no tick ${tick}`);
			if (gives === true && !covers(forWhom!, audienceOf(party.kind))) {
				throw invalid("args", `things: ${tick} of ${kind} cannot be given to ${partyKey(party)}`, {
					message: messages.message("tickNotFor", tick, partyKey(party)),
				});
			}
			const key = { workspace, thing, partyKey: partyKey(party), tick, sourceKey: sourceKey(source) };
			// The source's older rows of the party there, written back at the current version first, so the edit names
			// the ticks as they read now; once per thing and party in one write (a Map key, built once).
			const at = `${workspace}\n${thing}\n${key.partyKey}`;
			if (!upgraded.has(at)) {
				upgraded.add(at);
				await this.#upgrade(tx, key, info);
			}
			if (gives === undefined) tx.delete(this.#t.ticks, key);
			else this.grant(tx, { workspace, thing, party, source, tick, gives, version: info.contract.version });
			touched.workspaces.add(workspace);
		}
		return null;
	}

	/**
	 * Whom Make tick `tick` can be given (decision 114): `@make:*` all; a kind's or family member's whom their `makers`
	 * admit (`anyone`: all, `people`: people; the stricter of the two for a member); `undefined` for a kind only its
	 * plugin makes, or a family member not installed now. A kind no plugin registers is refused (`invalid`, the lookup).
	 */
	#makeTickFor(tick: MakeTick): TickFor | undefined {
		const target = makeTickTarget(tick);
		if (target.kind === "any") return "all";
		const kind = audienceOfMakers(this.#kind(target.name).value.makers);
		if (target.familyMember === undefined) return kind;
		// A family's members are declared with its helpers: their data has `makers`.
		const entry = this.#members().get(target.name)?.get(target.familyMember);
		const data = entry?.value.data as { readonly makers: Makers } | undefined;
		const member = data === undefined ? undefined : audienceOfMakers(data.makers);
		if (kind === undefined || member === undefined) return undefined;
		return kind === "all" ? member : "people";
	}

	/**
	 * One cell (item 112): every row of `party`'s `tick` on `thing` written in `workspace`, whatever its source, goes
	 * (each source's older rows of the party written back at the current version first: a row under an older name of
	 * the tick is the same cell); then `source`'s one row, if `gives` says one (checked as `setTicks` checks it).
	 */
	async setTick(
		tx: Tx,
		touched: Touched,
		args: { workspace: string; thing: string; party: Party; tick: string; gives?: boolean; source: Source },
	): Promise<null> {
		const { workspace, thing, party, tick, gives, source } = args;
		const key = partyKey(party);
		const kind =
			thing === workspace
				? (await tx.get(this.#t.things, { thing }))?.kind
				: ((await tx.get(this.#t.links, { workspace, thing }))?.of ??
					(await tx.get(this.#t.things, { thing }))?.kind);
		if (kind === undefined) throw invalid("args", `things: no thing ${thing}`);
		const info = this.#kind(kind).value;
		const theirs = query(TickRows).where((g) =>
			and(eq(g.workspace, workspace), eq(g.thing, thing), eq(g.partyKey, key)),
		);
		const sources = new Set<string>();
		for await (const row of tx.rows(this.#t.ticks, theirs)) {
			if (row.version !== info.contract.version) sources.add(row.sourceKey);
		}
		for (const sourceKey of sources) await this.#upgrade(tx, { workspace, thing, partyKey: key, sourceKey }, info);
		tx.deleteWhere(this.#t.ticks, (g) =>
			and(eq(g.workspace, workspace), eq(g.thing, thing), eq(g.partyKey, key), eq(g.tick, tick)),
		);
		touched.workspaces.add(workspace);
		if (gives === undefined) return null;
		return this.setTicks(tx, touched, source, [{ workspace, thing, party, tick, gives }]);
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
			workspace: string;
			thing: string;
			item: TableItem<KindInfo>;
			granted: DefaultTicks;
			without: Without | undefined;
		},
	): void {
		const source: Source = { kind: "plugin", plugin: item.plugin };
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
					version: item.value.contract.version,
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
			workspace: string;
			thing: string;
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
				version: info.contract.version,
			});
		}
	}

	/** Puts one tick row. */
	grant(
		tx: Tx,
		row: {
			workspace: string;
			thing: string;
			party: Party;
			source: Source;
			tick: string;
			gives: boolean;
			version: number;
		},
	): void {
		tx.put(this.#t.ticks, { ...row, partyKey: partyKey(row.party), sourceKey: sourceKey(row.source) });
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
		key: { workspace: string; thing: string; partyKey: string; sourceKey: string },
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
