// Invite links (target §10; decisions 46, 110; ERNDL-1272 part 2): whoever holds Manage people in a workspace makes
// one (`Workspace.invite`), as a member (its redeemer put in by name) or a guest (into the workspace's own Guests group,
// an outside group the workspace manages: never Everyone here). A link is valid for a given time (7 days by default),
// used up by its first use unless it is for several, and may make its redeemer join a group too. It is
// `<invite>.<secret>`, the secret kept only as its hash. Making and redeeming both check, in the write's operation,
// that the inviter holds Manage people in the invite's workspace (at redemption: still), passes the group's manager
// check, and that a group a workspace manages is used only at or below it. What an invite puts in and the memberships
// it writes are its maker's acts: by hand (`manual`) for a person or an agent, so no cleanup of them takes the people
// they brought in back; an automated source's own, so its cleanup does. A one-use link redeemed by a new person is
// marked with that person until the sign-in plugin spent it, so a failed sign-in spends nothing.

import {
	and,
	type Context,
	eq,
	invalid,
	lte,
	query,
	type RowOf,
	type TableDefinition,
	type Tx,
} from "@earendil-works/p4/v1";
import { hashToken, matchesHash, newToken } from "@earendil-works/p4/v1/server";
import type { Asks } from "./access.ts";
import { callerOf, THINGS } from "./callers.ts";
import type { Caller, Source } from "./contract.ts";
import { managedByKey, sourceKey } from "./contract.ts";
import { messages } from "./messages.ts";
import { Groups, Invites, type PeopleTables, type PeopleWrites } from "./people.ts";
import { type PlacementTables, placeParty } from "./placement.ts";
import type { Changes } from "./tables.ts";
import type { TreeWrites } from "./tree.ts";

/** How long a link is valid unless it says: 7 days (R39). */
const DEFAULT_EXPIRES = 7 * 24 * 60 * 60_000;

/** How many expired links one sweep takes, at each new link: bounded, so making a link never runs long. */
const SWEEP = 100;

/** What making a link takes. */
export type InviteArgs = {
	readonly workspace: string;
	readonly name: string;
	readonly role: "member" | "guest";
	readonly uses?: "one" | "several";
	readonly expires?: number;
	readonly group?: string;
	/** Who makes it: a person or an agent (as history; their Manage people is checked again at redemption), or a source. */
	readonly by: Source;
};

/**
 * What a redemption did: refused (unknown, expired, its secret wrong, its workspace gone, its maker's rights lost);
 * a person signed in already put in (`joined`); a new person made and put in, or the one a one-use link made before
 * whose sign-in was not issued yet (`made`).
 */
export type Redeemed =
	| { readonly kind: "refused" }
	| { readonly kind: "joined"; readonly workspace: string }
	| { readonly kind: "made"; readonly person: string; readonly name: string; readonly workspace: string };

const REFUSED: Redeemed = { kind: "refused" };

/** The tables invites are written in. */
export type InviteTables = PeopleTables & PlacementTables;

/** The invite writes of one store object; none checks a caller (the checks are `makeCheck` and `redeemCheck`). */
export class InviteWrites {
	readonly #t: InviteTables;
	readonly #tree: TreeWrites;
	readonly #people: PeopleWrites;

	constructor(t: InviteTables, tree: TreeWrites, people: PeopleWrites) {
		this.#t = t;
		this.#tree = tree;
		this.#people = people;
	}

	/**
	 * Writes a new link (the workspace live; a group that exists, usable there); answers `<invite>.<secret>`. Up to
	 * `SWEEP` expired links are swept first.
	 */
	async create(tx: Tx, args: InviteArgs): Promise<string> {
		const { workspace, group } = args;
		await this.#tree.mustBeWorkspace(tx, workspace);
		if (group !== undefined) {
			if ((await tx.get(this.#t.groups, { group })) === undefined)
				throw invalid("args", `things: no group ${group}`);
			await placeParty(tx, this.#t, workspace, { kind: "group", group });
		}
		const now = Date.now();
		await this.#sweep(tx, now);
		const invite = crypto.randomUUID();
		const secret = newToken();
		tx.put(this.#t.invites, {
			invite,
			hash: hashToken(secret),
			workspace,
			role: args.role,
			name: args.name,
			expires: now + (args.expires ?? DEFAULT_EXPIRES),
			several: args.uses === "several",
			group: group ?? "",
			by: args.by,
			byKey: sourceKey(args.by),
			redeemedBy: "",
		});
		return `${invite}.${secret}`;
	}

	/**
	 * Redeems `link` for `person` (signed in) or, without, for a new person named as the link says: puts them in as
	 * the link says (an entry of theirs there kept as it is), into the Guests group for a guest (made and put in at its
	 * first guest), into the link's group too. A one-use link goes when a signed-in person redeems it; redeemed by a new
	 * person it is marked with them (`spend` removes it once their sign-in is issued), and a link so marked answers that
	 * person again without redeeming. Refused, writing nothing, for a link unknown, with a wrong secret, expired (it
	 * goes), into a workspace gone (it goes), or for a signed-in person who doesn't exist.
	 */
	async redeem(tx: Tx, touched: Changes, link: string, person: string | undefined): Promise<Redeemed> {
		const row = await this.#valid(tx, link);
		if (row === undefined) return REFUSED;
		const { workspace } = row;
		if (row.expires <= Date.now() || !(await this.#tree.isLive(tx, workspace))) {
			tx.delete(this.#t.invites, { invite: row.invite });
			return REFUSED;
		}
		if (row.redeemedBy !== "") {
			return person === undefined ? { kind: "made", person: row.redeemedBy, name: row.name, workspace } : REFUSED;
		}
		if (person !== undefined && (await tx.get(this.#t.persons, { person })) === undefined) return REFUSED;
		const who = person ?? (await this.#people.createPerson(tx, { name: row.name, madeBy: row.by }));
		await this.#bringIn(tx, touched, row, who);
		if (!row.several) {
			if (person === undefined) tx.put(this.#t.invites, { ...row, redeemedBy: who });
			else tx.delete(this.#t.invites, { invite: row.invite });
		}
		return person === undefined
			? { kind: "made", person: who, name: row.name, workspace }
			: { kind: "joined", workspace };
	}

	/** Spends `link`, a one-use link redeemed by new person `person`, once their sign-in is issued. */
	async spend(tx: Tx, link: string, person: string): Promise<null> {
		const row = await this.#valid(tx, link);
		if (row !== undefined && !row.several && row.redeemedBy === person)
			tx.delete(this.#t.invites, { invite: row.invite });
		return null;
	}

	/** The row of `link` when its secret matches; `undefined` for a text that is no link, or a wrong secret. */
	async #valid(tx: Tx, link: string) {
		const invite = inviteOf(link);
		if (invite === undefined) return undefined;
		const row = await tx.get(this.#t.invites, { invite });
		return row !== undefined && matchesHash(link.slice(invite.length + 1), row.hash) ? row : undefined;
	}

	/**
	 * Puts `person` where `row` says, as its maker's act (`actsAs`): a member by name unless put in already; a guest
	 * into the workspace's Guests group; into the link's group too, where it still exists and is usable there.
	 */
	async #bringIn(tx: Tx, touched: Changes, row: InviteRow, person: string): Promise<void> {
		const { workspace } = row;
		const source = actsAs(row.by);
		const party = { kind: "person", person } as const;
		if (row.role === "member") {
			if (!(await this.#tree.isPutIn(tx, workspace, party))) {
				await this.#tree.putParty(tx, touched, { workspace, party, source });
			}
		} else this.#join(tx, touched, await this.#guestsOf(tx, touched, workspace), person, source);
		if (row.group !== "" && (await tx.get(this.#t.groups, { group: row.group })) !== undefined) {
			await placeParty(tx, this.#t, workspace, { kind: "group", group: row.group });
			this.#join(tx, touched, row.group, person, source);
		}
	}

	/** `person` into `group` as `source` (both exist: the person may be made in this write, which reads can't see). */
	#join(tx: Tx, touched: Changes, group: string, person: string, source: Source): void {
		tx.put(this.#t.groupMembers, { group, person, source, sourceKey: sourceKey(source) });
		touched.persons.add(person);
	}

	/**
	 * The workspace's own Guests group (an outside group it manages; index `by_manager`, few rows), made and put in
	 * there at its first guest (by the things plugin itself).
	 */
	async #guestsOf(tx: Tx, touched: Changes, workspace: string): Promise<string> {
		const key = managedByKey({ kind: "workspace", workspace });
		const found = await tx.page(
			this.#t.groups,
			query(Groups).where((g) => and(eq(g.managedByKey, key), eq(g.outside, true))),
			1,
		);
		const existing = found.items[0]?.group;
		if (existing !== undefined) return existing;
		const group = await this.#people.makeGroup(tx, {
			name: "Guests",
			managedBy: { kind: "workspace", workspace },
			outside: true,
		});
		await this.#tree.putParty(tx, touched, { workspace, party: { kind: "group", group }, source: THINGS });
		return group;
	}

	/** Deletes up to `SWEEP` links expired by `now`, the oldest first (index `by_expiry`). */
	async #sweep(tx: Tx, now: number): Promise<void> {
		const expired = query(Invites)
			.where((r) => lte(r.expires, now))
			.orderBy((r) => r.expires, "asc");
		for (const { invite } of (await tx.page(this.#t.invites, expired, SWEEP)).items) {
			tx.delete(this.#t.invites, { invite });
		}
	}
}

/** A stored invite link. */
type InviteRow = typeof Invites extends TableDefinition<infer C> ? RowOf<C> : never;

/**
 * Whose act a link's put-ins and memberships are: a person's or an agent's are by hand (`manual`: no cleanup of them
 * takes back the people they brought in); an automated source's (a share, a plugin) are its own, taken back with it.
 */
function actsAs(by: Source): Source {
	return by.kind === "person" || by.kind === "agent" ? MANUAL : by;
}

const MANUAL: Source = { kind: "manual" };

/**
 * Making a link's check, asked in the write's operation: `caller` passes the manager check of the link's group (the
 * method itself is given by Manage people). Refused with `groupNotManaged`.
 */
export function makeCheck(group: string | undefined, caller: Caller, context: Context) {
	return {
		allowed: async (asks: Asks) => group === undefined || (await asks.mayChange(group, caller, context)),
		refused: (): never => {
			throw invalid("args", `things: the caller may not add people to ${group}`, {
				message: messages.message("groupNotManaged"),
			});
		},
	};
}

/**
 * Redeeming's check, asked in the write's operation: the link's maker (a person or an agent; server code always may)
 * still holds Manage people in its workspace and passes its group's manager check. A link that is unknown or whose
 * secret is wrong passes here: the write refuses it. Refused: nothing written.
 */
export function redeemCheck(t: Pick<PeopleTables, "invites">, link: string, context: Context) {
	return {
		allowed: async (asks: Asks) => {
			const invite = inviteOf(link);
			const row = invite === undefined ? undefined : await t.invites.get({ invite }, context);
			if (row === undefined) return true;
			const maker = callerOf(row.by);
			if (maker.kind === "server") return true;
			const there = await asks.answer(row.workspace, row.workspace, maker, context);
			if (there?.ticks.includes("managePeople") !== true) return false;
			return row.group === "" || (await asks.mayChange(row.group, maker, context));
		},
		refused: (): Redeemed => REFUSED,
	};
}

/** The invite id of `link` (`<invite>.<secret>`); `undefined` for a text that is no link. */
function inviteOf(link: string): string | undefined {
	const dot = link.indexOf(".");
	return dot <= 0 ? undefined : link.slice(0, dot);
}
