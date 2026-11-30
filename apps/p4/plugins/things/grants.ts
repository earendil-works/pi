// Grant rows (item 112) as the store writes them, inside its transactions: one source's rows replaced all or none
// (`setGrants`), one cell set whatever its sources (`setTick`), a new link's default grants and its maker's rows. Every
// row is written at the kind's current contract version; before a source's rows of one party on one thing change, its
// older rows there are written back at the current version, read through Chord's `tickMapping` as the index reads them
// (decision 172), so an edit names the ticks as they read now. A row at a version the history lacks stays as it is (it
// fails closed where it is read, D237). None checks a caller: server code.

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
import type { GrantInput } from "./contract.server.ts";
import { type Party, partyKey, type Source, sourceKey } from "./contract.ts";
import { covers, type DefaultGrants, type KindInfo, type TickFor } from "./kind.ts";
import { messages } from "./messages.ts";
import { audienceOf } from "./rules.ts";
import { Grants, type Links, type Things } from "./tables.ts";
import type { Without } from "./workspace.ts";

/** The tables grants are written in, and the kinds as the write sees them. */
export type GrantTables = {
	readonly grants: TableOf<typeof Grants>;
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
export class GrantWrites {
	readonly #t: GrantTables;
	readonly #kind: (kind: string) => TableItem<KindInfo>;

	/** Writes in `t`; `kind` answers a registered kind (`invalid` for one no plugin registers). */
	constructor(t: GrantTables, kind: (kind: string) => TableItem<KindInfo>) {
		this.#t = t;
		this.#kind = kind;
	}

	/**
	 * Writes `source`'s rows `grants`, each at its kind's current version; one without `gives` is removed, whatever its
	 * tick. A written row's tick is one its kind has (on a workspace's own thing: a workspace tick); a giving one only
	 * where the thing is linked (R15, or at a workspace itself, item 88), given only to whom it is for (R2).
	 */
	async setGrants(tx: Tx, touched: Touched, source: Source, grants: readonly GrantInput[]): Promise<null> {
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
			const forWhom = tickFor(info, tick);
			if (gives !== undefined && forWhom === undefined) throw invalid("args", `things: ${kind} has no tick ${tick}`);
			if (gives === true && !covers(forWhom!, audienceOf(party.kind))) {
				throw invalid("args", `things: ${tick} of ${kind} cannot be given to ${partyKey(party)}`, {
					message: messages.message("tickNotFor", tick, partyKey(party)),
				});
			}
			const key = { workspace, thing, partyKey: partyKey(party), tick, sourceKey: sourceKey(source) };
			// The source's older rows of the party there, written back at the current version first, so the edit names the
			// ticks as they read now; once per thing and party in one write (a Map key, built once).
			const at = `${workspace}\n${thing}\n${key.partyKey}`;
			if (!upgraded.has(at)) {
				upgraded.add(at);
				await this.#upgrade(tx, key, info);
			}
			if (gives === undefined) tx.delete(this.#t.grants, key);
			else this.grant(tx, { workspace, thing, party, source, tick, gives, version: info.contract.version });
			touched.workspaces.add(workspace);
		}
		return null;
	}

	/**
	 * One cell (item 112): every row of `party`'s `tick` on `thing` written in `workspace`, whatever its source, goes
	 * (each source's older rows of the party written back at the current version first: a row under an older name of
	 * the tick is the same cell); then `source`'s one row, if `gives` says one (checked as `setGrants` checks it).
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
		const theirs = query(Grants).where((g) =>
			and(eq(g.workspace, workspace), eq(g.thing, thing), eq(g.partyKey, key)),
		);
		const sources = new Set<string>();
		for await (const row of tx.rows(this.#t.grants, theirs)) {
			if (row.version !== info.contract.version) sources.add(row.sourceKey);
		}
		for (const sourceKey of sources) await this.#upgrade(tx, { workspace, thing, partyKey: key, sourceKey }, info);
		tx.deleteWhere(this.#t.grants, (g) =>
			and(eq(g.workspace, workspace), eq(g.thing, thing), eq(g.partyKey, key), eq(g.tick, tick)),
		);
		touched.workspaces.add(workspace);
		if (gives === undefined) return null;
		return this.setGrants(tx, touched, source, [{ workspace, thing, party, tick, gives }]);
	}

	/**
	 * A new link's default grants `granted` (source: the kind's plugin, item 93): each party's ticks but those `without`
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
			granted: DefaultGrants;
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
				if (left?.includes(tick) === true) continue;
				const forWhom = tickFor(item.value, tick);
				if (forWhom === undefined || !covers(forWhom, audienceOf(party.kind))) {
					throw invalid("args", `things: ${item.value.name}'s default ${tick} cannot be given to ${party.kind}`);
				}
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
			if (!covers(info.for[name] ?? "all", audience) || (only !== undefined && !only.has(name))) continue;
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

	/** Puts one grant row. */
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
		tx.put(this.#t.grants, { ...row, partyKey: partyKey(row.party), sourceKey: sourceKey(row.source) });
	}

	/**
	 * Writes back the rows of `key`'s source for its party on its thing in its workspace that are at an older version
	 * than `info`'s, through `tickMapping`: a renamed tick under its new name, a split one as each target, a removed one
	 * gone. Where a given and a withheld output meet at one tick it stays withheld, as the index reads them (a row's key
	 * has no `gives`, so one stands). A row at a version the history lacks, or naming a tick its version never had,
	 * stays as it is (read as such: failing closed, or ignored).
	 * An output meeting a row of its tick at the current version is not put unless it withholds what that row gives.
	 */
	async #upgrade(
		tx: Tx,
		key: { workspace: string; thing: string; partyKey: string; sourceKey: string },
		info: KindInfo,
	): Promise<void> {
		const { workspace, thing, partyKey: party, sourceKey: source } = key;
		const mine = query(Grants).where((g) =>
			and(eq(g.workspace, workspace), eq(g.thing, thing), eq(g.partyKey, party), eq(g.sourceKey, source)),
		);
		const rows = [];
		for await (const row of tx.rows(this.#t.grants, mine)) rows.push(row);
		const version = info.contract.version;
		const current = new Map(rows.filter((row) => row.version === version).map((row) => [row.tick, row]));
		const outputs = new Map<string, (typeof rows)[number]>();
		for (const row of rows) {
			if (row.version === version) continue;
			const now = tickMapping(info.contract, row.version)?.get(row.tick);
			// A version the history lacks, or a name its version never had: kept as it is (read as such, D237, 82, 91).
			if (now === undefined) continue;
			tx.delete(this.#t.grants, { workspace, thing, partyKey: party, tick: row.tick, sourceKey: source });
			for (const tick of now) {
				const before = outputs.get(tick);
				if (before === undefined || (before.gives && !row.gives)) outputs.set(tick, { ...row, tick, version });
			}
		}
		for (const [tick, row] of outputs) {
			const there = current.get(tick);
			if (there !== undefined && (row.gives || !there.gives)) continue;
			tx.put(this.#t.grants, row);
		}
	}
}

/** Whom `tick` of a kind is for (`undefined`: the kind's current version has no such tick). */
function tickFor(info: KindInfo, tick: string): TickFor | undefined {
	return ticksOf(info.contract).some(({ name }) => name === tick) ? (info.for[tick] ?? "all") : undefined;
}
