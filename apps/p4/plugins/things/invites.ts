// Invite links (target §10; decisions 46, 110): whoever holds Manage people in a workspace makes one
// (`Workspace.invite`), as a member (its redeemer put in by name) or a guest (into the workspace's own Guests group, an
// outside group the workspace manages: never Everyone here), with an optional note of the inviter's ("for Leo"). A
// newcomer names themself: a redemption without a name only asks for one (checked, nothing written), the note offered
// as the name. A link is valid for a given time (7 days by default), used up by its first use unless it is for several,
// and may make its redeemer join a group too. It is `<invite>.<secret>`, the secret kept only as its hash. Making and
// redeeming both check, at the write's turn, that the inviter holds Manage people in the invite's workspace (at
// redemption: still), passes the group's manager check, and that a group a workspace manages is used only at or below
// it. A redemption writes nothing unless it can do all the link says: a guest link while the Guests group is taken out
// of its workspace, or a link whose group is gone, is refused; making a guest link meanwhile is refused too
// (`guestsOut`), and `putGuestsBack` puts the group in again. A refused redemption names its reason (`RefusalReason`)
// to whoever holds the link's secret. What an invite puts in and the memberships it writes are its maker's acts
// (`actsAs`): by hand for a person or an agent, so no cleanup of them takes back the people they brought in; an
// automated source's own, so its cleanup does. A one-use link redeemed by a new person is marked with them until the
// sign-in plugin spends it, so a failed sign-in spends nothing, and only the completion that spends it keeps its
// sign-in.

import {
	type EpochMs,
	epochNow,
	type GroupId,
	invalid,
	lte,
	type PersonId,
	query,
	type RowOf,
	type TableDefinition,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { hashToken, matchesHash, newToken } from "@earendil-works/p4/v1/server";
import type { Reads } from "./caches.ts";
import { actsAs, callerOf, THINGS } from "./callers.ts";
import type { Checked, CheckIn, Permission } from "./checks.ts";
import type { Redeemed, RefusalReason, Spent } from "./contract.server.ts";
import type { Caller, Source } from "./contract.ts";
import { managedByKey, NO_GROUP, NO_PERSON, partyKey, sourceKey } from "./contract.ts";
import { messages } from "./messages.ts";
import { type InviteId, Invites, type PeopleTables, type PeopleWrites } from "./people.ts";
import { outsideSubtree, placementOfGroup } from "./placement.ts";
import { pathOf } from "./tables.ts";
import { mustBeLive, type TreeWrites } from "./tree.ts";

/** How long a link is valid unless it says: 7 days (R39). */
const DEFAULT_EXPIRES = 7 * 24 * 60 * 60_000;

/** How many expired links one sweep takes, at each new link: bounded, so making a link never runs long. */
const SWEEP = 100;

/** What making a link takes. */
export type InviteArgs = {
	readonly workspace: WorkspaceId;
	/** The inviter's note ("for Leo"), offered to the newcomer as their name. */
	readonly note?: string;
	readonly role: "member" | "guest";
	readonly uses?: "one" | "several";
	readonly expires?: number;
	readonly group?: GroupId;
	/**
	 * Who makes it: a person or an agent (as history; their Manage people is checked again at redemption), or an
	 * automated source.
	 */
	readonly by: Source;
};

/**
 * Who redeems a link: a person signed in already, a newcomer who gave their name, or a newcomer not yet asked for it.
 */
export type Redeemer =
	| { readonly kind: "signed-in"; readonly person: PersonId }
	| { readonly kind: "named"; readonly name: string }
	| { readonly kind: "unnamed" };

const UNNAMED: Redeemer = { kind: "unnamed" };

/** The redeemer `redeemInvite`'s arguments name: `person` signed in (any `name` unused), else a newcomer. */
export function redeemerOf(person: PersonId | undefined, name: string | undefined): Redeemer {
	if (person !== undefined) return { kind: "signed-in", person };
	return name === undefined ? UNNAMED : { kind: "named", name };
}

/** A refused redemption's answer, one per reason. */
const REFUSED: { readonly [R in RefusalReason]: Redeemed } = {
	invalid: { kind: "refused", reason: "invalid" },
	expired: { kind: "refused", reason: "expired" },
	gone: { kind: "refused", reason: "gone" },
	inviter: { kind: "refused", reason: "inviter" },
	guestsOut: { kind: "refused", reason: "guestsOut" },
	groupGone: { kind: "refused", reason: "groupGone" },
};
const SPENT: Spent = { kind: "spent" };
const LOST: Spent = { kind: "lost" };

/**
 * Where a redemption brings its redeemer: put in by name, or into the Guests group (`undefined`: made now); or why it
 * can't (the Guests group taken out, the link's group gone).
 */
type Destination =
	| { readonly kind: "member" }
	| { readonly kind: "guest"; readonly guests: GroupId | undefined }
	| { readonly kind: "refused"; readonly reason: "guestsOut" | "groupGone" };

const MEMBER: Destination = { kind: "member" };
const NEW_GUESTS: Destination = { kind: "guest", guests: undefined };
const GUESTS_OUT: Destination = { kind: "refused", reason: "guestsOut" };
const GROUP_GONE: Destination = { kind: "refused", reason: "groupGone" };

/** The tables invites are written in. */
export type InviteTables = PeopleTables;

/**
 * The invite writes of one store object; none checks a caller (the checks are `makeCheck` with `inviteRefusal`, and
 * redemption's `redeemable`).
 */
export class InviteWrites {
	readonly #t: InviteTables;
	readonly #c: Reads;
	readonly #tree: TreeWrites;
	readonly #people: PeopleWrites;

	/** Writes in `t`, reading the store's caches `c` as of the write's turn for what it stages. */
	constructor(t: InviteTables, c: Reads, tree: TreeWrites, people: PeopleWrites) {
		this.#t = t;
		this.#c = c;
		this.#tree = tree;
		this.#people = people;
	}

	/**
	 * Writes a new link, decided by its write's check (`inviteRefusal`); answers `<invite>.<secret>`. Up to `SWEEP`
	 * expired links are swept first.
	 */
	async create(tx: Tx, args: InviteArgs): Promise<string> {
		const { workspace, group } = args;
		const now = epochNow();
		await this.#sweep(tx, now);
		// An invite's id is made here.
		const invite = crypto.randomUUID() as InviteId;
		const secret = newToken();
		tx.put(this.#t.invites, {
			invite,
			hash: hashToken(secret),
			workspace,
			role: args.role,
			note: args.note ?? "",
			// Its expiry: now and the link's lifetime, a time again.
			expiresAt: (now + (args.expires ?? DEFAULT_EXPIRES)) as EpochMs,
			several: args.uses === "several",
			group: group ?? NO_GROUP,
			by: args.by,
			byKey: sourceKey(args.by),
			redeemedBy: NO_PERSON,
		});
		return `${invite}.${secret}`;
	}

	/**
	 * Redeems `link` for `who`: a person signed in, or a new person made with the name they gave. Puts them in as the
	 * link says (an entry of theirs there kept as it is), into the Guests group for a guest (made and put in at its
	 * first guest), into the link's group too. A newcomer who gave no name is asked for one (`asks`, with the
	 * inviter's note): the link checked as for a redemption, nothing written. A one-use link goes when a signed-in
	 * person redeems it; redeemed by a new person it is marked with them (`spend` removes it once their sign-in is
	 * issued), and a link so marked answers that person again to a newcomer without redeeming, whatever name comes.
	 * Refused, writing nothing, for a link unknown or with a wrong secret (`invalid`: no row to redeem, as a spent link
	 * leaves none), an expired one (`expired`: it stays until the sweep, so it keeps saying so). One into a workspace
	 * gone is only cleared (`gone`: it goes; a cleanup no check holds back). Every other refusal is its check's, at the
	 * write's turn (`redeemable`): the link's maker no longer holding Manage people there or its group's manager check
	 * (`inviter`), a signed-in person who doesn't exist (`invalid`), a link expired by then, a guest link while the
	 * Guests group is taken out of the workspace (`guestsOut`: its manager took every guest out, and putting it back
	 * would bring them all back), a link whose group is gone (`groupGone`). The body stages the redemption; a refused
	 * check takes all of it back (`refusedRedemption` answers its reason).
	 */
	async redeem(tx: Tx, link: string, who: Redeemer, check: CheckIn): Promise<Redeemed> {
		// The row read at the write's turn (the body holds the store's line).
		const row = await this.#valid(tx, link);
		if (row === undefined) return REFUSED.invalid;
		if (!this.#tree.isLive(row.workspace)) {
			tx.delete(this.#t.invites, { invite: row.invite });
			return REFUSED.gone;
		}
		if (row.expiresAt <= epochNow()) return REFUSED.expired;
		// The workspace's ids from Pi down (its line's `pathText`: `<id>/` each), where the page opens it.
		const path = pathOf(this.#c.workspaces.get({ workspace: row.workspace })!.pathText);
		// Marked with its new person until spent: that person again, while its maker may still bring people in.
		if (row.redeemedBy !== "") {
			check({ permission: makerMay(row) });
			const marked = this.#c.persons.get({ person: row.redeemedBy });
			if (who.kind === "signed-in" || marked === undefined) return REFUSED.invalid;
			return made(row, marked.person, marked.name, path);
		}
		check(redeemable(row, who.kind === "signed-in" ? who.person : undefined));
		if (who.kind === "unnamed") return { kind: "asks", note: row.note };
		const person =
			who.kind === "signed-in"
				? who.person
				: await this.#people.createPerson(tx, { name: who.name, madeBy: row.by });
		// What it brings them into, as of this turn; without any, the check refuses everything staged here.
		const into = destinationOf(this.#c, row);
		if (into.kind !== "refused") await this.#bringIn(tx, row, into, person);
		if (!row.several) {
			if (who.kind === "named") tx.put(this.#t.invites, { ...row, redeemedBy: person });
			else tx.delete(this.#t.invites, { invite: row.invite });
		}
		return who.kind === "named"
			? made(row, person, who.name, path)
			: { kind: "joined", workspace: row.workspace, path };
	}

	/**
	 * Spends `link`, a one-use link marked with new person `person`, once their sign-in is issued: `spent` for the one
	 * completion that removes it, `lost` for any other (another completion spent it first, or it is gone): its sign-in
	 * must not stand.
	 */
	async spend(tx: Tx, link: string, person: PersonId): Promise<Spent> {
		const row = await this.#valid(tx, link);
		if (row === undefined || row.redeemedBy !== person) return LOST;
		tx.delete(this.#t.invites, { invite: row.invite });
		return SPENT;
	}

	/** The row of `link` when its secret matches; `undefined` for a text that is no link, or a wrong secret. */
	async #valid(tx: Tx, link: string) {
		const invite = inviteOf(link);
		if (invite === undefined) return undefined;
		const row = await tx.get(this.#t.invites, { invite });
		return row !== undefined && matchesHash(link.slice(invite.length + 1), row.hash) ? row : undefined;
	}

	/**
	 * Puts `workspace`'s own Guests group back in, as `source` (`Workspace.putGuestsBack`: the dialog's answer to a
	 * guest link refused `guestsOut`): nothing while it is in, or before its first guest made it.
	 */
	putGuestsBack(tx: Tx, workspace: WorkspaceId, source: Source): null {
		this.#tree.mustBeWorkspace(workspace);
		const guests = guestsGroupOf(this.#c, workspace);
		if (guests === undefined) return null;
		const party = { kind: "group", group: guests } as const;
		// Out, as `guestsOf` reads it (the caches as of this write's turn): put back.
		if (this.#c.members.get({ workspace, partyKey: partyKey(party) }) === undefined)
			this.#tree.putIn(tx, { workspace, party, source });
		return null;
	}

	/** Puts `person` where `into` says, as `row`'s maker's act (`actsAs`); into the link's group too. */
	async #bringIn(
		tx: Tx,
		row: InviteRow,
		into: Exclude<Destination, { readonly kind: "refused" }>,
		person: PersonId,
	): Promise<void> {
		const { workspace } = row;
		const source = actsAs(row.by);
		switch (into.kind) {
			case "member": {
				const party = { kind: "person", person } as const;
				if (!(await this.#tree.isPutIn(tx, workspace, party))) this.#tree.putIn(tx, { workspace, party, source });
				break;
			}
			case "guest":
				this.#join(tx, into.guests ?? (await this.#makeGuests(tx, workspace)), person, source);
				break;
		}
		if (row.group !== "") this.#join(tx, row.group, person, source);
	}

	/** `person` into `group` as `source` (both exist: the person may be made in this write, which reads can't see). */
	#join(tx: Tx, group: GroupId, person: PersonId, source: Source): void {
		tx.put(this.#t.groupMembers, { group, person, source, sourceKey: sourceKey(source) });
	}

	/** Makes the workspace's Guests group and puts it in there, at its first guest (by the things plugin itself). */
	async #makeGuests(tx: Tx, workspace: WorkspaceId): Promise<GroupId> {
		const group = await this.#people.makeGroup(tx, {
			name: "Guests",
			managedBy: { kind: "workspace", workspace },
			outside: true,
		});
		this.#tree.putIn(tx, { workspace, party: { kind: "group", group }, source: THINGS });
		return group;
	}

	/** Deletes up to `SWEEP` links expired by `now`, the oldest first (index `by_expiry`). */
	async #sweep(tx: Tx, now: EpochMs): Promise<void> {
		const expired = query(Invites)
			.where((r) => lte(r.expiresAt, now))
			.orderBy((r) => r.expiresAt, "asc");
		for (const { invite } of (await tx.page(this.#t.invites, expired, SWEEP)).items) {
			tx.delete(this.#t.invites, { invite });
		}
	}
}

/**
 * A newcomer's redemption of `row` as `person` named `name`, into the workspace at `path` (a first one, or again while
 * a one-use link waits).
 */
function made(row: InviteRow, person: PersonId, name: string, path: WorkspaceId[]): Redeemed {
	return { kind: "made", person, name, workspace: row.workspace, path, several: row.several };
}

/** A stored invite link. */
type InviteRow = typeof Invites extends TableDefinition<infer C> ? RowOf<C> : never;

/**
 * Making a link's check, at the write's turn: `caller` passes the manager check of the link's group (the method itself
 * is given by Manage people). Refused with `groupNotManaged`.
 */
export function makeCheck(group: GroupId | undefined, caller: Caller): Permission {
	return {
		allowed: (asks) => group === undefined || asks.mayChange(group, caller),
		refusal: () =>
			invalid("args", `things: the caller may not add people to ${group}`, {
				message: messages.message("groupNotManaged"),
			}),
	};
}

/**
 * Making a link's structure, at the write's turn after `makeCheck`: the workspace live; a guest link only while the
 * workspace's Guests group is put in there, or before its first guest makes it (else `guestsOut`: the link couldn't
 * work); a group that exists, usable there (a workspace-managed group only at or below its manager).
 */
export function inviteRefusal(
	c: Reads,
	{ workspace, role, group }: Pick<InviteArgs, "workspace" | "role" | "group">,
): void {
	mustBeLive(c, workspace);
	if (role === "guest" && guestsOf(c, workspace).kind === "refused") {
		throw invalid("args", `things: ${workspace}'s Guests group is taken out: a guest link couldn't work`, {
			message: messages.message("guestsOut"),
		});
	}
	if (group === undefined) return;
	const row = c.groups.get({ group });
	if (row === undefined) throw invalid("args", `things: no group ${group}`);
	if (placementOfGroup(c, workspace, row).kind === "outside")
		throw outsideSubtree({ kind: "group", group }, workspace);
}

/** A redemption its check refused, with its reason: the write answers it (`refusedRedemption`). */
class RedemptionRefused extends Error {
	readonly reason: RefusalReason;

	constructor(reason: RefusalReason, message: string) {
		super(message);
		this.reason = reason;
	}
}

/** The refusal of a redemption its check refused, by its reason; any other failure as it is. */
export function refusedRedemption(error: unknown): Redeemed {
	if (error instanceof RedemptionRefused) return REFUSED[error.reason];
	throw error;
}

/**
 * Redemption's permission, over the link's row `row` (read in the write, at its turn): its maker (a person or an agent;
 * server code always may) still holds Manage people in its workspace and passes its group's manager check.
 */
function makerMay(row: InviteRow): Permission {
	return {
		allowed: (asks) => {
			const maker = callerOf(row.by);
			if (maker.kind === "server") return true;
			const there = asks.answer(row.workspace, row.workspace, maker);
			if (there?.ticks.includes("managePeople") !== true) return false;
			return row.group === "" || asks.mayChange(row.group, maker);
		},
		refusal: () => new RedemptionRefused("inviter", "things: the link's maker may no longer bring people in"),
	};
}

/**
 * A fresh redemption's check of `row` for `person` (signed in, else a new one), at the write's turn: `makerMay`, then
 * the link not expired by now, a signed-in person who exists, and what it brings the redeemer into there
 * (`destinationOf`). Refused: nothing written.
 */
function redeemable(row: InviteRow, person: PersonId | undefined): Checked {
	return {
		permission: makerMay(row),
		structure: (asks) => {
			if (row.expiresAt <= epochNow()) throw new RedemptionRefused("expired", "things: the link expired");
			if (person !== undefined && asks.reads.persons.get({ person }) === undefined)
				throw new RedemptionRefused("invalid", `things: no person ${person}`);
			const into = destinationOf(asks.reads, row);
			if (into.kind === "refused")
				throw new RedemptionRefused(into.reason, "things: the link can't do what it says");
		},
	};
}

/**
 * Where `row` brings its redeemer, if it can do all it says: a member's workspace; a guest's Guests group
 * (`guestsOf`); refused (`groupGone`) when the link's group is gone (it went with its manager) or not usable there (a
 * workspace-managed group outside its subtree, as checked when the link was made: it holds also once workspaces can
 * move). Keyed reads of `c`.
 */
function destinationOf(c: Reads, row: InviteRow): Destination {
	if (row.group !== "") {
		const group = c.groups.get({ group: row.group });
		if (group === undefined || placementOfGroup(c, row.workspace, group).kind === "outside") return GROUP_GONE;
	}
	return row.role === "member" ? MEMBER : guestsOf(c, row.workspace);
}

/**
 * Where a guest of `workspace` goes: its Guests group put in there; none yet (made at the first guest); refused
 * (`guestsOut`) while it exists but is taken out. Keyed reads of `c`.
 */
function guestsOf(c: Reads, workspace: WorkspaceId): Destination {
	const guests = guestsGroupOf(c, workspace);
	if (guests === undefined) return NEW_GUESTS;
	const party = partyKey({ kind: "group", group: guests });
	return c.members.get({ workspace, partyKey: party }) !== undefined ? { kind: "guest", guests } : GUESTS_OUT;
}

/** `workspace`'s own Guests group (an outside group it manages; index `outsideOf`), if it has one. */
function guestsGroupOf(c: Reads, workspace: WorkspaceId): GroupId | undefined {
	const key = managedByKey({ kind: "workspace", workspace });
	const [guests] = c.groups.index("outsideOf").get(key, true).values();
	return guests?.group;
}

/** The invite id of `link` (`<invite>.<secret>`); `undefined` for a text that is no link. */
function inviteOf(link: string): InviteId | undefined {
	const dot = link.indexOf(".");
	// The id `create` wrote before the `.`.
	return dot <= 0 ? undefined : (link.slice(0, dot) as InviteId);
}
