// Invite links (target §10): made from Share (Admin) to a workspace or one thing there, redeemed by newcomers.
// A link is `<invite>.<secret>`, checked by the secret's hash; the secret is kept too, so the link's Share holders can
// copy it again (`link`, read by key, never cached). Making and redeeming both check, at the write's
// turn, that the inviter (still) holds Share there (Admin on the thing for a link to one) and passes the group's
// manager check, and that a group a workspace manages is used only at or below it. A redemption writes all the link
// says or nothing (a link whose group is gone is refused), and a refused one names its reason to whoever holds the
// link's secret. Its role row has the link as source (what `revoke` takes back); a higher row the redeemer has there is
// kept. Memberships it writes are its maker's acts (`actsAs`).
//
// A one-use link redeemed by a new person is marked with them until the sign-in plugin spends it, so a failed sign-in
// spends nothing, and only the completion that spends it keeps its sign-in.

import {
	and,
	type EpochMs,
	epochNow,
	epochPlus,
	eq,
	type GroupId,
	invalid,
	lte,
	type PersonId,
	query,
	type RowOf,
	type TableDefinition,
	type ThingId,
	type Tx,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { hashToken, matchesHash, newToken } from "@earendil-works/pi-roam/v1/server";
import type { Asks } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import { callerOf } from "./callers.ts";
import { allOf, type Checked, type CheckIn, type Permission, shareCheck } from "./checks.ts";
import type { Redeemed, RefusalReason, Spent } from "./contract.server.ts";
import type { Caller, Source } from "./contract.ts";
import { NO_GROUP, NO_PERSON, partyKey, sourceKey } from "./contract.ts";
import type { InviteUses } from "./lists.ts";
import { messages } from "./messages.ts";
import { type InviteId, Invites, NO_TARGET, type PeopleTables, type PeopleWrites } from "./people.ts";
import { outsideSubtree, type RoleWrites, usableAt } from "./role-rows.ts";
import { higherRole, type Rung } from "./rungs.ts";
import { type Changes, pathOf, Roles, type Tables } from "./tables.ts";
import { mustBeLive, type TreeWrites } from "./tree.ts";

/** How long a link is valid unless it says: 7 days. */
const DEFAULT_EXPIRES = 7 * 24 * 60 * 60_000;

/** How many expired links one sweep takes, at each new link: bounded, so making a link never runs long. */
const SWEEP = 100;

/** What making a link takes. */
export type InviteArgs = {
	readonly workspace: WorkspaceId;
	/** One thing there (left out: the workspace itself). */
	readonly target?: ThingId;
	readonly role: Rung;
	/** How often it may be used (1 when left out). */
	readonly uses?: InviteUses;
	readonly expires?: number;
	/** The inviter's note ("for Leo"), the link's name; a one-use link offers it to the newcomer as their name. */
	readonly note?: string;
	readonly group?: GroupId;
	/** Who makes it: a person or an agent (their Share is checked again at redemption), or an automated source. */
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
	groupGone: { kind: "refused", reason: "groupGone" },
};
const SPENT: Spent = { kind: "spent" };
const LOST: Spent = { kind: "lost" };

/** The tables invites are written in. */
export type InviteTables = PeopleTables & Pick<Tables, "roles">;

/**
 * The invite writes of one store object; none checks a caller (the checks are `makeCheck` with `inviteRefusal`, and
 * redemption's `redeemable`).
 */
export class InviteWrites {
	readonly #t: InviteTables;
	readonly #c: Reads;
	readonly #tree: TreeWrites;
	readonly #people: PeopleWrites;
	readonly #roles: RoleWrites;

	/** Writes in `t`, reading the store's caches `c` as of the write's turn for what it stages. */
	constructor(t: InviteTables, c: Reads, tree: TreeWrites, people: PeopleWrites, roles: RoleWrites) {
		this.#t = t;
		this.#c = c;
		this.#tree = tree;
		this.#people = people;
		this.#roles = roles;
	}

	/**
	 * Writes a new link, decided by its write's check (`inviteRefusal`); answers `<invite>.<secret>` and its id. Up to
	 * `SWEEP` expired links are swept first.
	 */
	async create(tx: Tx, args: InviteArgs): Promise<{ link: string; invite: InviteId }> {
		const { workspace, group } = args;
		const now = epochNow();
		await this.#sweep(tx, now);
		// An invite's id is made here.
		const invite = uuidv7() as InviteId;
		const secret = newToken();
		tx.put(this.#t.invites, {
			invite,
			hash: hashToken(secret),
			secret,
			workspace,
			target: args.target ?? NO_TARGET,
			role: args.role,
			note: args.note ?? "",
			expiresAt: epochPlus(now, args.expires ?? DEFAULT_EXPIRES),
			uses: args.uses ?? 1,
			used: 0,
			group: group ?? NO_GROUP,
			by: args.by,
			byKey: sourceKey(args.by),
			redeemedBy: NO_PERSON,
		});
		return { link: `${invite}.${secret}`, invite };
	}

	/**
	 * Ends link `invite`, made at `workspace` (`invalid` for one made elsewhere, or none), at once: a newcomer it marked
	 * mid-sign-in is refused at their spend; with `removePeople`, the role rows it wrote and the group memberships it
	 * added go too (index `by_source_party`, in its order), and the persons the link made of whom nothing else is left
	 * go with them, their sign-ins ended (the link retired for the write's cleanup, `Cleanup.settle`: an automated
	 * source's rule). A person who came through it but existed before keeps their account.
	 */
	async revoke(
		tx: Tx,
		changes: Changes,
		{ workspace, invite, removePeople }: { workspace: WorkspaceId; invite: string; removePeople: boolean },
	): Promise<null> {
		const row = await tx.get(this.#t.invites, { invite: invite as InviteId });
		// Refused by its check (`revokeRefusal`), after the caller's Share there.
		if (row === undefined || row.workspace !== workspace) return null;
		tx.delete(this.#t.invites, { invite: row.invite });
		if (!removePeople) return null;
		const key = sourceKey({ kind: "invite", invite: row.invite });
		// Index `by_source_party` in its order: each page of the link's rows a seek, no sort.
		const written = query(Roles)
			.where((r) => eq(r.sourceKey, key))
			.orderBy((r) => r.partyKey, "asc");
		for await (const { at, partyKey: party } of tx.rows(this.#t.roles, written))
			tx.delete(this.#t.roles, { at, partyKey: party });
		tx.deleteWhere(this.#t.groupMembers, (m) => eq(m.sourceKey, key));
		changes.retiring.sources.add(key);
		return null;
	}

	/**
	 * Redeems `link` for `who`: a person signed in, or a new person made with the name they gave. Gives them the link's
	 * role at its target (a higher row of theirs there kept), and joins them to the link's group. A newcomer who gave no
	 * name is asked for one (`asks`, with the inviter's note for a one-use link: a link many use names none of them):
	 * the link checked as for a redemption, nothing written.
	 * A one-use link is used up when a signed-in person redeems it; redeemed by a new person it is marked with them
	 * (`spend` unmarks it once their sign-in is issued), and a link so marked answers that person again to a newcomer
	 * without redeeming, whatever name comes. A link used up is kept, so a revoke still takes back what it gave.
	 *
	 * Refused, writing nothing: `invalid` for a link unknown, with a wrong secret, or used up; `expired` (it stays, so it
	 * keeps saying so; the sweep drops one nobody used); `gone` into a workspace gone (the link is only
	 * cleared: a cleanup no check holds back). Every other refusal is its check's, at the write's turn (`redeemable`):
	 * `inviter` for a maker no longer holding Share there or failing its group's manager check, `invalid` for a
	 * signed-in person who doesn't exist, a link expired by then, `groupGone` for a link whose group is gone. A refused
	 * check takes back all the body staged (`refusedRedemption` answers its reason).
	 */
	async redeem(tx: Tx, link: string, who: Redeemer, check: CheckIn): Promise<Redeemed> {
		// The row read at the write's turn (the body holds the store's line).
		const row = await this.#valid(tx, link);
		if (row === undefined) return REFUSED.invalid;
		// Used up (kept, so a revoke still takes back what it gave): no link any more, as one never made; before
		// anything else, so a visit into a workspace gone or archived never clears it either.
		if (row.redeemedBy === "" && row.uses !== "unlimited" && row.used >= row.uses) return REFUSED.invalid;
		if (!this.#tree.isLive(row.workspace)) {
			tx.delete(this.#t.invites, { invite: row.invite });
			return REFUSED.gone;
		}
		if (row.expiresAt <= epochNow()) return REFUSED.expired;
		const opens = this.#opens(row);
		if (opens === undefined) return REFUSED.gone;
		// Marked with its new person until spent: that person again, while its maker may still bring people in.
		if (row.redeemedBy !== "") {
			check({ permission: makerMay(row), structure: targetHere(row) });
			const marked = this.#c.persons.get({ person: row.redeemedBy });
			if (who.kind === "signed-in" || marked === undefined) return REFUSED.invalid;
			return made(row, marked.person, marked.name, opens);
		}
		check(redeemable(row, who.kind === "signed-in" ? who.person : undefined));
		if (who.kind === "unnamed") return { kind: "asks", note: row.uses === 1 ? row.note : "" };
		const person =
			who.kind === "signed-in"
				? who.person
				: // Made by the link itself: a revoke taking its people out removes them when nothing else is left of them.
					await this.#people.createPerson(tx, { name: who.name, madeBy: { kind: "invite", invite: row.invite } });
		await this.#bringIn(tx, row, person);
		const used = row.used + 1;
		// Kept when used up: a revoke takes back what it gave until the link is revoked or its place removed.
		if (row.uses === 1 && who.kind === "named") tx.put(this.#t.invites, { ...row, used, redeemedBy: person });
		else tx.put(this.#t.invites, { ...row, used });
		return who.kind === "named" ? made(row, person, who.name, opens) : { kind: "joined", ...opens };
	}

	/**
	 * Where a redemption of `row` opens: its workspace, or its thing at its home (where the newcomer's row on it lets
	 * them in, wherever the link was made), with the ids from Pi down (a line's `pathText`: `<id>/` each). `undefined`
	 * for a thing not live (archived): refused as `gone`, the link kept (a restore brings it back); one no longer
	 * available at the link's workspace is refused so by the check (`targetHere`).
	 */
	#opens(row: InviteRow): Opens | undefined {
		const workspace = row.target === NO_TARGET ? row.workspace : this.#c.places.get({ thing: row.target })?.workspace;
		if (workspace === undefined) return undefined;
		return { workspace, thing: row.target, path: pathOf(this.#c.workspaces.get({ workspace })!.pathText) };
	}

	/**
	 * Spends `link`, a one-use link marked with new person `person`, once their sign-in is issued: `spent` for the one
	 * completion that unmarks it (the link kept, used up, for its revoke), `lost` for any other (another completion spent it first, or it is gone): its sign-in
	 * must not stand.
	 */
	async spend(tx: Tx, link: string, person: PersonId): Promise<Spent> {
		const row = await this.#valid(tx, link);
		if (row === undefined || row.redeemedBy !== person) return LOST;
		// Spent: kept, no longer marked, so it answers nobody again and a revoke still takes back what it gave.
		tx.put(this.#t.invites, { ...row, redeemedBy: NO_PERSON });
		return SPENT;
	}

	/**
	 * Open link `invite` made at `workspace` as its link (`<invite>.<secret>`) to copy again, with what handing it on
	 * needs (`linkCheck`: its target and group); `undefined` for one gone (revoked, swept), made elsewhere, expired, used
	 * up, or made before secrets were kept.
	 */
	async link(tx: Tx, workspace: WorkspaceId, invite: string): Promise<ShownLink | undefined> {
		const row = await tx.get(this.#t.invites, { invite: invite as InviteId });
		if (row === undefined || row.workspace !== workspace || row.secret === "") return undefined;
		if (row.expiresAt <= epochNow()) return undefined;
		// Used up: a one-use link redeemed by a newcomer too, until `spend` (it would answer that newcomer again).
		if (row.uses !== "unlimited" && row.used >= row.uses) return undefined;
		return {
			link: `${invite}.${row.secret}`,
			...(row.target === NO_TARGET ? {} : { target: row.target }),
			...(row.group === NO_GROUP ? {} : { group: row.group }),
		};
	}

	/** The row of `link` when its secret matches; `undefined` for a text that is no link, or a wrong secret. */
	async #valid(tx: Tx, link: string) {
		const invite = inviteOf(link);
		if (invite === undefined) return undefined;
		const row = await tx.get(this.#t.invites, { invite });
		return row !== undefined && matchesHash(link.slice(invite.length + 1), row.hash) ? row : undefined;
	}

	/**
	 * Gives `person` the role `row` says at its target, as written by the link and set by its maker (a higher row of
	 * theirs there kept as it is), and joins them to the link's group, the link as the membership's source (what
	 * `removePeople` takes back) set by its maker.
	 */
	async #bringIn(tx: Tx, row: InviteRow, person: PersonId): Promise<void> {
		const at = row.target === NO_TARGET ? row.workspace : row.target;
		const party = { kind: "person", person } as const;
		const held = await tx.get(this.#t.roles, { at, partyKey: partyKey(party) });
		if (held === undefined || higherRole(held.role, row.role) !== held.role) {
			const source: Source = { kind: "invite", invite: row.invite };
			await this.#roles.put(tx, { at, party, role: row.role, extras: [], source, by: row.by });
		}
		if (row.group === "") return;
		const link: Source = { kind: "invite", invite: row.invite };
		tx.put(this.#t.groupMembers, {
			group: row.group,
			person,
			source: link,
			sourceKey: sourceKey(link),
			byKey: sourceKey(row.by),
		});
	}

	/**
	 * Deletes up to `SWEEP` links expired by `now` that nobody used, the oldest first (index `by_used_expiry`): a used
	 * one is kept for its revoke, which takes back what it gave.
	 */
	async #sweep(tx: Tx, now: EpochMs): Promise<void> {
		const expired = query(Invites)
			.where((r) => and(lte(r.expiresAt, now), eq(r.used, 0)))
			.orderBy((r) => r.expiresAt, "asc");
		for (const { invite } of (await tx.page(this.#t.invites, expired, SWEEP)).items) {
			tx.delete(this.#t.invites, { invite });
		}
	}
}

/** Where a redemption opens (`InviteWrites.#opens`). */
type Opens = { readonly workspace: WorkspaceId; readonly thing: ThingId; readonly path: WorkspaceId[] };

/** A newcomer's redemption of `row` as `person` named `name` (a first one, or again while a one-use link waits). */
function made(row: InviteRow, person: PersonId, name: string, opens: Opens): Redeemed {
	return { kind: "made", person, name, ...opens, several: row.uses !== 1 };
}

/** A stored invite link. */
type InviteRow = typeof Invites extends TableDefinition<infer C> ? RowOf<C> : never;

/**
 * Making a link's check, at the write's turn: `caller` passes the manager check of the link's group (Share there is
 * `shareCheck`'s). Refused with `groupNotManaged`.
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
 * Making a link's structure, at the write's turn after its permission: the workspace live; a target thing available
 * there; a group that exists, usable there (a workspace-managed group only at or below its manager).
 */
export function inviteRefusal(
	c: Reads,
	{ workspace, target, group }: Pick<InviteArgs, "workspace" | "target" | "group">,
): void {
	mustBeLive(c, workspace);
	if (target !== undefined && c.things.get({ thing: target }) === undefined)
		throw invalid("args", `things: no thing ${target}`);
	if (group === undefined) return;
	const row = c.groups.get({ group });
	if (row === undefined) throw invalid("args", `things: no group ${group}`);
	if (!usableAt(c, workspace, row.managedBy)) throw outsideSubtree({ kind: "group", group });
}

/**
 * Throws why link `invite` may not be revoked in `workspace`: no link of that id made there; for an agent taking its
 * people, a link whose people aren't shown (`linkNotShown`: a newcomer still signing in, its thing gone).
 */
export function revokeRefusal(
	asks: Pick<Asks, "reads" | "available">,
	{ workspace, invite, removePeople }: { workspace: WorkspaceId; invite: string; removePeople: boolean },
	caller: Caller | undefined,
): void {
	const row = asks.reads.invites.get({ invite: invite as InviteId });
	if (row?.workspace !== workspace) throw invalid("args", `things: no link ${invite} here`);
	// An agent's revoke takes its people only while the link is shown, so it saw whom it removes (`InviteLink`, its
	// `invite_link`): open, or used up or expired with people it brought; not one waiting on its newcomer's sign-in,
	// nor one whose thing is no longer there. A person's revoke sheet cancels a newcomer mid-sign-in on purpose.
	if (!removePeople || caller?.kind !== "agent") return;
	if (row.redeemedBy === "" && (row.target === NO_TARGET || asks.available(workspace, row.target) !== undefined))
		return;
	throw invalid(
		"args",
		`things: link ${invite} isn't shown (a newcomer still signing in, or its thing gone): none of its people are removed`,
		{
			message: messages.message("linkNotShown"),
		},
	);
}

/** An open link shown again (`InviteWrites.link`): the link, and its target and group, which `linkCheck` checks. */
export type ShownLink = { readonly link: string; readonly target?: ThingId; readonly group?: GroupId };

/**
 * Whether `caller` may hand on `shown`: what making it asks (Share there, Admin on its thing, the group's manager
 * check), so a link is shown again only to whoever could make it now.
 */
export function linkCheck(workspace: WorkspaceId, shown: ShownLink, caller: Caller): Permission {
	return allOf(shareCheck({ workspace, thing: shown.target }, caller), makeCheck(shown.group, caller));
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
 * server code always may) still holds Share there (Admin on its thing, for a link to one available there: whether it
 * is, is the check's structure, `targetHere`) and passes its group's manager check.
 */
function makerMay(row: InviteRow): Permission {
	return {
		allowed: (asks) => {
			const maker = callerOf(row.by);
			if (maker.kind === "server") return true;
			const thing =
				row.target === NO_TARGET || asks.available(row.workspace, row.target) === undefined
					? undefined
					: row.target;
			if (!shareCheck({ workspace: row.workspace, thing }, maker).allowed(asks)) return false;
			return row.group === "" || asks.mayChange(row.group, maker);
		},
		refusal: () => new RedemptionRefused("inviter", "things: the link's maker may no longer bring people in"),
	};
}

/**
 * A fresh redemption's check of `row` for `person` (signed in, else a new one), at the write's turn: `makerMay`, then
 * the link not expired by now, a signed-in person who exists, and its group there and usable (`groupGone`). Refused:
 * nothing written.
 */
function redeemable(row: InviteRow, person: PersonId | undefined): Checked {
	return {
		permission: makerMay(row),
		structure: (asks) => {
			targetHere(row)(asks);
			if (row.expiresAt <= epochNow()) throw new RedemptionRefused("expired", "things: the link expired");
			if (person !== undefined && asks.reads.persons.get({ person }) === undefined)
				throw new RedemptionRefused("invalid", `things: no person ${person}`);
			if (row.group === "") return;
			const group = asks.reads.groups.get({ group: row.group });
			if (group === undefined || !usableAt(asks.reads, row.workspace, group.managedBy))
				throw new RedemptionRefused("groupGone", "things: the link's group is gone");
		},
	};
}

/**
 * A redemption's structure about its target: a link to a thing redeems only while that thing is available at the
 * link's workspace (moved away, archived or hidden there: `gone`, the link kept, as its links list leaves it out).
 */
function targetHere(row: InviteRow): NonNullable<Checked["structure"]> {
	return (asks) => {
		if (row.target !== NO_TARGET && asks.available(row.workspace, row.target) === undefined)
			throw new RedemptionRefused("gone", `things: ${row.target} is not available in ${row.workspace}`);
	};
}

/** The invite id of `link` (`<invite>.<secret>`); `undefined` for a text that is no link. */
function inviteOf(link: string): InviteId | undefined {
	const dot = link.indexOf(".");
	// The id `create` wrote before the `.`.
	return dot <= 0 ? undefined : (link.slice(0, dot) as InviteId);
}
