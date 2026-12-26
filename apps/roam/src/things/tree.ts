// The tree as the store writes it, inside its transactions (data model F): things, workspaces and their places.
// What a write changed, the caches' feed tells the World (no write says it by hand); a write says what it removed
// (`Changes.retired`) so their `deleted` hooks run after the commit. None checks a caller: server code.

import {
	and,
	type EpochMs,
	epochNow,
	eq,
	forbidden,
	invalid,
	isChordError,
	type KindName,
	type PartyKey,
	type PluginName,
	prefix,
	query,
	replacePrefix,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	uuidv7,
	type ViewId,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import type { Asks } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import { notWorkspaceBelow } from "./checks.ts";
import type { Cleanup } from "./cleanup.ts";
import {
	asThing,
	asWorkspace,
	type Caller,
	type Item,
	itemKey,
	type KeptFrom,
	managedByKey,
	type OpensWith,
	partyKey,
	type Source,
	sessionOf,
	sourceKey,
	THINGS_PLUGIN,
} from "./contract.ts";
import { foldName } from "./fold.ts";
import { keptColumns, keptFromColumns, keptStays } from "./kept.ts";
import type { KindInfo } from "./kind.ts";
import { messages, refusalKey } from "./messages.ts";
import type { MovedUses } from "./moves.ts";
import { type InviteId, Invites } from "./people.ts";
import type { ThingRuns } from "./policy-compile.ts";
import type { Locks } from "./policy-locks.ts";
import { outsideSubtree, type RoleWrites, usableAt } from "./role-rows.ts";
import {
	type Changes,
	Elevations,
	NO_PARENT,
	NO_VIEW,
	NOT_ARCHIVED,
	opensColumnsOf,
	Places,
	pathOf,
	type Retired,
	Roles,
	SET,
	type Tables,
	Things,
	Workspaces,
} from "./tables.ts";
import { Pi, type WorkspaceKindInfo } from "./workspace.ts";

/** What the tree's writes read of the kinds: a registered kind, and a registered workspace kind's data. */
export type TreeKinds = {
	/** Kind `kind` as registered; `invalid` for one no plugin registers. */
	kind(kind: KindName): TableItem<KindInfo>;
	/** The data of workspace kind `kind` (`undefined`: no plugin registers it now). */
	workspaceKind(kind: KindName): WorkspaceKindInfo | undefined;
};

/**
 * What a thing (or a workspace) is made as, once its `making` ran: its id, kind, and where.
 */
export type Made<I extends ThingOrWorkspaceId = ThingOrWorkspaceId> = {
	/** Its new id: a thing's, or for a workspace kind's make the workspace's. */
	readonly thing: I;
	readonly kind: KindName;
	readonly name: string;
	readonly workspace: WorkspaceId;
	readonly by: Source;
	/** Its own default view, or a workspace's Opens with (an app when `opensApp`), from `making`'s answer (`""`: none). */
	readonly view: ViewId;
	/** A workspace's: whether `view` names an app (Opens with an app, holding below). */
	readonly opensApp?: boolean;
	/** A workspace's: whether things from above show at first, from `making`'s answer (its kind's when left out). */
	readonly showsThings?: boolean;
	/** A workspace's: whether it is Private from its first commit, from `making`'s answer (a session made unshared). */
	readonly private?: boolean;
	/**
	 * A thing's: whether it is a fixed thing of the workspace it is made in (target §8, "Things a workspace is made
	 * with").
	 */
	readonly fixed: boolean;
	/** A thing's: who keeps it from which config file (target §8, "Kept things"); `null`: nobody. */
	readonly kept: KeptFrom | null;
	/**
	 * A thing's: what it runs, as its make judged it (a kind whose things run something, target §4 "Device policy"),
	 * written as its fact (`SET`); `undefined`: its kind's things run nothing.
	 */
	readonly runs: ThingRuns | undefined;
	/** The plugin of its kind. */
	readonly plugin: PluginName;
};

/** A workspace's line as the tree's writes read it: its id, kind and path text (the root first, itself last). */
type WorkspaceLine = { readonly workspace: WorkspaceId; readonly kind: KindName; readonly pathText: WorkspacePath };

/** A workspace's cached line as the rules read it: its id, kind and parent. */
type CachedLine = { readonly workspace: WorkspaceId; readonly kind: KindName; readonly parent: WorkspaceId };

/** A workspace's line as a write finds it: live, missing, or cut off (a workspace above it removed). */
type LineFound =
	| { readonly kind: "live"; readonly line: CachedLine }
	| { readonly kind: "missing" }
	| { readonly kind: "cut" };

/** The line answers that carry nothing. */
const MISSING: LineFound = { kind: "missing" };
const CUT: LineFound = { kind: "cut" };

/** The root's stored name: what agents and logs read; the page names the root by its kind's title instead. */
const ROOT_NAME = "Root";

/** The tree's writes of one store object. */
export class TreeWrites {
	readonly #t: Tables;
	readonly #c: Reads;
	readonly #kinds: TreeKinds;
	readonly #roles: RoleWrites;
	readonly #cleanup: Cleanup;

	/**
	 * Writes in `t`; a write only server code or the store makes decides in its body over the store's caches `c` (it
	 * holds the store's line, so they are as of its turn); a checked write's decision is its check's (`refusals`).
	 */
	constructor(t: Tables, c: Reads, kinds: TreeKinds, roles: RoleWrites, cleanup: Cleanup) {
		this.#t = t;
		this.#c = c;
		this.#kinds = kinds;
		this.#roles = roles;
		this.#cleanup = cleanup;
	}

	/**
	 * Pi, the root workspace, unless it exists: its line (workspace kind `pi.things.pi`, named "Root": agents and logs read
	 * that name, people read "Global", names.md "The root on the page"), by the plugin. Answers Pi's id (a query in the
	 * same write would not see the new line).
	 */
	async ensurePi(tx: Tx): Promise<WorkspaceId> {
		const root = await this.root(tx);
		if (root !== undefined) return root;
		const by: Source = { kind: "plugin", plugin: THINGS_PLUGIN };
		// Pi's id is made here, once per store.
		const workspace = uuidv7() as WorkspaceId;
		const shows = { showsThings: true, private: false };
		this.#putWorkspace(tx, { workspace, kind: Pi.name, name: ROOT_NAME, by, view: NO_VIEW }, undefined, shows);
		return workspace;
	}

	/** Pi, the root workspace (none only before the store first opened). */
	async root(tx: Tx): Promise<WorkspaceId | undefined> {
		const roots = query(Workspaces).where((w) => eq(w.parent, NO_PARENT));
		return (await tx.page(this.#t.workspaces, roots, 1)).items[0]?.workspace;
	}

	/**
	 * Thing `made` living in its workspace: its row (marked when it is a fixed thing), its place, and its maker's row
	 * (`(T, maker, Admin)`, target §11).
	 */
	async make(tx: Tx, made: Made<ThingId>): Promise<null> {
		this.#putThing(tx, made);
		tx.put(this.#t.places, { workspace: made.workspace, thing: made.thing, kind: made.kind });
		return this.#roles.systemRow(tx, { kind: "maker", at: made.thing, by: made.by });
	}

	/**
	 * Workspace `made` (of workspace kind `made.kind`, data `data`) under its parent `made.workspace`, which holds
	 * workspaces (not a leaf, its kind registered): its line (its path the parent's and itself, Private when `making`
	 * said so), its maker's row (`(W, maker, Admin)`), and its own agents' row when `data.agent` (`(S, agent:S, Editor)`).
	 */
	async makeWorkspace(tx: Tx, made: Made<WorkspaceId>, data: WorkspaceKindInfo): Promise<null> {
		// Its path is its parent's and itself (the parent's decided live by the make's check).
		const above = await tx.get(this.#t.workspaces, { workspace: made.workspace });
		if (above === undefined) return null;
		const workspace = made.thing;
		this.#putWorkspace(tx, { ...made, workspace }, above, {
			showsThings: made.showsThings ?? data.showsThings ?? true,
			private: made.private ?? false,
		});
		await this.#roles.systemRow(tx, { kind: "maker", at: workspace, by: made.by });
		if (data.agent === true) await this.#roles.systemRow(tx, { kind: "own-agents", session: workspace });
		return null;
	}

	/**
	 * Cuts workspace `workspace`'s line (not Pi's; with `parent`, only while its line, live or archived, still names it)
	 * and keeps its removal due (`changes.cut`: its job starts with this commit): from this commit on its subtree gives
	 * nothing; the rest is `clear`ed in the background. Answers why not instead, staging nothing: its write's check
	 * refuses with it, after the caller's permission.
	 */
	async cut(tx: Tx, changes: Changes, workspace: WorkspaceId, parent: WorkspaceId | undefined): Promise<Error | null> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		// Read at the write's turn (the store's line held from here through its commit): a move before it is seen.
		if (parent !== undefined && line?.parent !== parent) return notWorkspaceBelow(workspace, parent);
		if (line === undefined) return null;
		if (line.parent === NO_PARENT) return invalid("args", "things: Pi is never removed");
		tx.delete(this.#t.workspaces, { workspace });
		changes.cut.push({ workspace, kind: line.kind, name: line.name });
		// An archived one leaves the archive lists at and above its parent, and the pulses reading archived lines.
		if (line.archivedAt !== NOT_ARCHIVED) {
			changes.archivedUnder.add(line.parent);
			changes.archivedRemoved.add(line.parent);
		}
		return null;
	}

	/**
	 * Where each of `things` lives, read from disk (archived rows included: the caches hold live rows only): the
	 * workspaces from Pi down to its own, for a check deciding whether a workspace holds it. A thing with no place is
	 * left out.
	 */
	async placesOf(
		tx: Tx,
		things: Iterable<ThingId>,
	): Promise<readonly { readonly thing: ThingId; readonly path: readonly WorkspaceId[] }[]> {
		const found: { thing: ThingId; path: readonly WorkspaceId[] }[] = [];
		for (const thing of things) {
			const place = await tx.get(this.#t.places, { thing });
			if (place === undefined) continue;
			const line = await tx.get(this.#t.workspaces, { workspace: place.workspace });
			if (line === undefined) continue;
			found.push({ thing, path: [...pathOf(line.pathText), place.workspace] });
		}
		return found;
	}

	/**
	 * Clears workspace `workspace` (cut, or below a cut line): its own groups, the things living there (each with its
	 * `deleted` hooks), every role row, switch and invite link at it, the rows naming a leaf's agents elsewhere, and its
	 * line; its kind's `deleted` hook runs after the commit (`kind`: its workspace kind when its line was cut, else read
	 * from its line; none when neither, a clear repeated), and the kinds are told it is gone (`changes.cleared`: their
	 * job starts with this commit), the plugins too, as a removal of `top` (`changes.workspaceChanges`; a repeated clear
	 * of a cut line, whose kind its removal keeps, tells them again). Safe to repeat. Answers whether its line was an
	 * archived one.
	 */
	async clear(
		tx: Tx,
		changes: Changes,
		{
			workspace,
			top,
			kind,
		}: { readonly workspace: WorkspaceId; readonly top: WorkspaceId; readonly kind?: KindName },
	): Promise<boolean> {
		const t = this.#t;
		// Reads first: Chord refuses a `get` on a table after a `deleteWhere` on it in the same transaction.
		const line = await tx.get(t.workspaces, { workspace });
		const ofKind = line?.kind ?? kind;
		const going: ThingId[] = [];
		for await (const { thing } of tx.rows(
			t.places,
			query(Places).where((p) => eq(p.workspace, workspace)),
		))
			going.push(thing);
		// Its own groups; the cleanup's last step counts what is written here as gone.
		await this.#cleanup.retireWorkspace(tx, changes, workspace);
		for (const thing of going) await this.removeThing(tx, changes, thing);
		tx.deleteWhere(t.roles, (r) => eq(r.at, workspace));
		tx.deleteWhere(t.elevations, (e) => eq(e.at, workspace));
		tx.deleteWhere(t.switches, (w) => eq(w.workspace, workspace));
		// Its invite links: nobody can be brought into it any more (index `by_workspace`).
		tx.deleteWhere(t.invites, (i) => eq(i.workspace, workspace));
		// A session's id is its workspace's: the agents' rows elsewhere, if it is one (who is present there changed).
		const agent = partyKey({ kind: "agent", session: sessionOf(workspace) });
		tx.deleteWhere(t.roles, (r) => eq(r.partyKey, agent));
		tx.deleteWhere(t.elevations, (e) => eq(e.partyKey, agent));
		// Everyone's marks on it (index `by_row`).
		tx.deleteWhere(t.marks, (m) => eq(m.row, workspace));
		tx.delete(t.workspaces, { workspace });
		if (ofKind !== undefined) {
			changes.retired.push({ thing: workspace, kind: ofKind });
			changes.workspaceChanges.push({ change: "removed", top, workspaces: [{ workspace, kind: ofKind }] });
		}
		changes.cleared.push(workspace);
		return line !== undefined && line.archivedAt !== NOT_ARCHIVED;
	}

	/**
	 * What moving workspace `workspace` to right below `to` changes, read at the write's turn (the transaction holds the
	 * store's line from its start through its commit, so these reads are what the commit changes): both lines on disk
	 * (an archived one is no workspace: nothing to move, refused by the check) and the uses its move puts outside their
	 * group's manager (`#outsideUses`); none to make when either is missing or archived, or it is right below `to`
	 * already.
	 */
	async moving(
		tx: Tx,
		{ workspace, to }: { readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	): Promise<Moving> {
		const t = this.#t;
		const line = await tx.get(t.workspaces, { workspace });
		const target = await tx.get(t.workspaces, { workspace: to });
		if (line === undefined || line.archivedAt !== NOT_ARCHIVED) return NO_MOVE;
		if (target === undefined || target.archivedAt !== NOT_ARCHIVED) return NO_TARGET;
		if (line.parent === to) return { kind: "there" };
		const uses = await this.#outsideUses(tx, line.pathText, target.pathText);
		// The moved line's path text below `to`: the target's, then its own id.
		return { kind: "move", from: line.pathText, into: `${target.pathText}${workspace}/` as WorkspacePath, uses };
	}

	/**
	 * Whether an archived line lies below the workspace with path text `pathText` (a move's report leaves archived
	 * sessions out of its counts and says so): the first row of index `archived_paths`'s range, in its order (one seek,
	 * no sort), read at the transaction's turn.
	 */
	async archivedBelow(tx: Tx, pathText: WorkspacePath): Promise<boolean> {
		const archived = query(Workspaces)
			.where((w) => and(eq(w.archived, true), prefix(w.pathText, pathText)))
			.orderBy((w) => w.pathText);
		return (await tx.page(this.#t.workspaces, archived, 1)).items.length > 0;
	}

	/**
	 * Moves the workspace `found` names (`moving`, decided by the write's check: `moveWorkspaceRefusal`) to right below
	 * `to` in one commit: the uses `found` names removed, its line's parent set, and the path text of its line and of
	 * every line below it, archived ones included, rewritten by one statement (the cache's `where` narrows only which
	 * keys the cache reads back, never what the statement writes). No other row stores a path. Answers the uses removed.
	 */
	moveWorkspace(
		tx: Tx,
		{ workspace, to }: { readonly workspace: WorkspaceId; readonly to: WorkspaceId },
		found: Moving,
	): MovedUses {
		if (found.kind !== "move") return NO_USES;
		const t = this.#t;
		const { uses, from, into } = found;
		for (const key of uses.roles) tx.delete(t.roles, key);
		for (const key of uses.elevations) tx.delete(t.elevations, key);
		for (const invite of uses.invites) tx.delete(t.invites, { invite });
		tx.update(t.workspaces, { workspace }, { parent: to });
		tx.updateWhere(
			t.workspaces,
			(w) => prefix(w.pathText, from),
			(w) => ({ pathText: replacePrefix(w.pathText, from, into) }),
		);
		return usesCount(uses);
	}

	/**
	 * The rows at or below the workspace with path text `from` naming a group managed by a workspace it leaves (one
	 * above it that is not `to`, whose path text is `toPath`, nor above `to`): after the move they would name the group
	 * outside its manager's subtree (things-decisions 162), so the move removes them (role rows, invites joining it),
	 * archived ones too. The leaving managers' groups by manager (cached), the rows naming each by party or group
	 * (indexes `by_party`, `by_group`), each kept if its place is at or below `from` (a workspace's line, cached or
	 * archived on disk; a thing's place): O(the rows naming those groups), never the subtree.
	 */
	async #outsideUses(tx: Tx, from: WorkspacePath, toPath: WorkspacePath): Promise<GroupUses> {
		const t = this.#t;
		const staying = new Set(pathOf(toPath));
		const leaving = pathOf(from)
			.slice(0, -1)
			.filter((at) => !staying.has(at));
		const uses: GroupUses = { roles: [], elevations: [], invites: [] };
		if (leaving.length === 0) return uses;
		const paths = new Map<WorkspaceId, WorkspacePath | undefined>();
		const inside = async (workspace: WorkspaceId) => {
			if (!paths.has(workspace)) {
				const cached = this.#c.workspaces.get({ workspace })?.pathText;
				paths.set(workspace, cached ?? (await tx.get(t.workspaces, { workspace }))?.pathText);
			}
			return paths.get(workspace)?.startsWith(from) === true;
		};
		for (const manager of leaving) {
			const key = managedByKey({ kind: "workspace", workspace: manager });
			for (const { group } of this.#c.groups.index("ofManager").get(key).values()) {
				const party = partyKey({ kind: "group", group });
				for await (const row of tx.rows(
					t.roles,
					query(Roles).where((r) => eq(r.partyKey, party)),
				)) {
					if (await inside(await this.#placeOf(tx, row.at))) uses.roles.push({ at: row.at, partyKey: party });
				}
				for await (const row of tx.rows(
					t.elevations,
					query(Elevations).where((e) => eq(e.partyKey, party)),
				)) {
					if (await inside(row.at)) uses.elevations.push({ at: row.at, partyKey: party });
				}
				for await (const row of tx.rows(
					t.invites,
					query(Invites).where((i) => eq(i.group, group)),
				)) {
					if (await inside(row.workspace)) uses.invites.push(row.invite);
				}
			}
		}
		return uses;
	}

	/** Where a role row at `at` holds: the workspace itself, or a thing's place (live or archived). */
	async #placeOf(tx: Tx, at: ThingOrWorkspaceId): Promise<WorkspaceId> {
		return (await tx.get(this.#t.places, { thing: asThing(at) }))?.workspace ?? asWorkspace(at);
	}

	/** The thing of `kind` that `by` made, if any (a plugin's one thing: index `by_maker`). */
	async one(tx: Tx, kind: KindName, by: Source): Promise<ThingId | undefined> {
		const key = sourceKey(by);
		const mine = query(Things).where((r) => and(eq(r.madeByKey, key), eq(r.kind, kind)));
		return (await tx.page(this.#t.things, mine, 1)).items[0]?.thing;
	}

	/**
	 * `make` of a kind's seeded thing, fixed in Pi (target §8: no caller removes or moves it), unless `by`
	 * made a thing of `made.kind` meanwhile: answers the thing that stands.
	 */
	async makeOne(tx: Tx, made: Made<ThingId>): Promise<ThingId> {
		const found = await this.one(tx, made.kind, made.by);
		if (found !== undefined) return found;
		// A store write: decided here, over the caches as of its turn.
		makeRefusal(this.#c, (kind) => this.#kinds.workspaceKind(kind), made, this.#kinds.kind(made.kind).value);
		await this.make(tx, { ...made, fixed: true });
		return made.thing;
	}

	/**
	 * Removes `thing`, living in `workspace`: removing is deleting (target §8, `removeThing`). A fixed thing is refused
	 * (`fixedStays`), for every caller; one not living there (`notHere`).
	 */
	async remove(
		tx: Tx,
		changes: Changes,
		{ workspace, thing }: { workspace: WorkspaceId; thing: ThingId },
	): Promise<null> {
		// Decided by its check (`removeRefusal`), after the caller's permission: nothing here tells what exists.
		if ((await tx.get(this.#t.places, { thing }))?.workspace !== workspace) return null;
		return this.removeThing(tx, changes, thing);
	}

	/**
	 * Moves `thing` from `from`, where it lives, to `workspace` in one write (target §8): its place changes, nothing else
	 * (its rows and switches stay with it; no `deleted` hook runs). Decided by its check (`moveRefusal`).
	 */
	async move(
		tx: Tx,
		{ workspace, from, thing }: { workspace: WorkspaceId; from: WorkspaceId; thing: ThingId },
	): Promise<null> {
		if ((await tx.get(this.#t.places, { thing }))?.workspace !== from) return null;
		tx.update(this.#t.places, { thing }, { workspace });
		await this.#roles.thingMoved(tx, thing, workspace);
		return null;
	}

	/**
	 * Removes `thing`: its place, the role rows on it, the switches about it wherever written, everyone's marks on it,
	 * its row; its `deleted` hooks run after the commit (`retired`: the store starts their job in it, `lifecycle.ts`). A
	 * thing is a source (a bot): what it wrote, the groups it manages and the persons it made go with it, in this commit
	 * (the cleanup); its invite links too.
	 */
	async removeThing(tx: Tx, changes: Changes, thing: ThingId): Promise<null> {
		const t = this.#t;
		const row = await tx.get(t.things, { thing });
		if (row === undefined) return null;
		const item = itemKey({ kind: "thing", thing });
		tx.delete(t.places, { thing });
		tx.deleteWhere(t.roles, (r) => eq(r.at, thing));
		tx.deleteWhere(t.invites, (i) => eq(i.target, thing));
		tx.deleteWhere(t.switches, (w) => eq(w.itemKey, item));
		tx.deleteWhere(t.marks, (m) => eq(m.row, thing));
		changes.retiring.things.add(thing);
		await this.#cleanup.deleteEverythingFrom(tx, changes, { kind: "thing", thing });
		tx.delete(t.things, { thing });
		const retired: Retired = { thing, kind: row.kind };
		changes.retired.push(retired);
		return null;
	}

	/** Renames `thing` (a fact patched by key, things-decisions 176), if it exists (its write's check decides). */
	async rename(tx: Tx, thing: ThingId, name: string): Promise<null> {
		if ((await tx.get(this.#t.things, { thing })) !== undefined) tx.update(this.#t.things, { thing }, { name });
		return null;
	}

	/** Renames workspace `workspace`'s line, if there is one (a live one: the write's check decides). */
	async renameWorkspace(tx: Tx, workspace: WorkspaceId, name: string): Promise<null> {
		if ((await tx.get(this.#t.workspaces, { workspace })) !== undefined) {
			tx.update(this.#t.workspaces, { workspace }, { name, sort: foldName(name) });
		}
		return null;
	}

	/** Sets the view `thing` opens with (`""`: its kind's first), if it exists; no access fact. */
	async setView(tx: Tx, thing: ThingId, view: ViewId): Promise<null> {
		if ((await tx.get(this.#t.things, { thing })) !== undefined) tx.update(this.#t.things, { thing }, { view });
		return null;
	}

	/** Sets what workspace `workspace` opens with (a view, an app, or `null`: none), if there is one. */
	async setOpensWith(tx: Tx, workspace: WorkspaceId, opensWith: OpensWith): Promise<null> {
		if ((await tx.get(this.#t.workspaces, { workspace })) !== undefined) {
			tx.update(this.#t.workspaces, { workspace }, opensColumnsOf(opensWith));
		}
		return null;
	}

	/** Sets or removes (`shown` left out) the switch for `item` in `workspace` (its write's check decides). */
	async setSwitch(
		tx: Tx,
		{ workspace, item, shown }: { workspace: WorkspaceId; item: Item; shown?: boolean },
	): Promise<null> {
		if (shown === undefined) tx.delete(this.#t.switches, { workspace, itemKey: itemKey(item) });
		else tx.put(this.#t.switches, { workspace, itemKey: itemKey(item), item, shown });
		return null;
	}

	/** Sets whether things from above show in `workspace` by default, if it exists (its write's check decides). */
	async setDefaults(
		tx: Tx,
		{ workspace, showsThings }: { workspace: WorkspaceId; showsThings: boolean },
	): Promise<null> {
		if ((await tx.get(this.#t.workspaces, { workspace })) !== undefined)
			tx.update(this.#t.workspaces, { workspace }, { showsThings });
		return null;
	}

	/**
	 * Makes `workspace` Private or not (target §11): rows from above stop there, but Admin's; if it exists (its write's
	 * check decides).
	 */
	async setPrivate(
		tx: Tx,
		{ workspace, private: closed }: { workspace: WorkspaceId; private: boolean },
	): Promise<null> {
		if ((await tx.get(this.#t.workspaces, { workspace })) !== undefined)
			tx.update(this.#t.workspaces, { workspace }, { private: closed });
		return null;
	}

	/** Whether `workspace` and every workspace on its path exist, as of the write's turn (the store's caches). */
	isLive(workspace: WorkspaceId): boolean {
		return lineOf(this.#c, workspace).kind === "live";
	}

	/**
	 * Whether `workspace` is one of `cut` (workspaces whose lines a removal just cut) or below one, as the store's
	 * caches have it: a keyed walk up its path, which ends at the first missing line (a cut one's, or none).
	 */
	isUnder(workspace: WorkspaceId, cut: ReadonlySet<string>): boolean {
		for (let at = workspace; at !== NO_PARENT; ) {
			const line = this.#c.workspaces.get({ workspace: at });
			if (line === undefined) return cut.has(at);
			at = line.parent;
		}
		return false;
	}

	/**
	 * Throws (`invalid`) unless `workspace` and every workspace on its path exist (`mustBeLive`, the store's caches).
	 */
	mustBeWorkspace(workspace: WorkspaceId): void {
		mustBeLive(this.#c, workspace);
	}

	/** Puts a new thing's row. */
	#putThing(
		tx: Tx,
		{
			thing,
			kind,
			name,
			by,
			view,
			fixed,
			kept,
			runs,
		}: Pick<Made<ThingId>, "thing" | "kind" | "name" | "by" | "view" | "fixed" | "kept" | "runs">,
	): void {
		const now = epochNow();
		tx.put(this.#t.things, {
			thing,
			kind,
			name,
			view,
			madeBy: by,
			madeByKey: sourceKey(by),
			madeAt: now,
			fixed,
			...keptColumns(kept),
			...(runs === undefined ? {} : { runsState: SET, runs }),
			...newFacts(now),
		});
	}

	/** Puts a new workspace's line under `parent` (`undefined`: the root), its path the parent's and itself. */
	#putWorkspace(
		tx: Tx,
		made: Pick<Made, "kind" | "name" | "by" | "view" | "opensApp"> & { workspace: WorkspaceId },
		parent: WorkspaceLine | undefined,
		shows: { readonly showsThings: boolean; readonly private: boolean },
	): void {
		const pathText = `${parent?.pathText ?? ""}${made.workspace}/` as WorkspacePath;
		const now = epochNow();
		tx.put(this.#t.workspaces, {
			workspace: made.workspace,
			kind: made.kind,
			name: made.name,
			sort: foldName(made.name),
			view: made.view,
			opensApp: made.opensApp ?? false,
			madeBy: made.by,
			madeByKey: sourceKey(made.by),
			madeAt: now,
			parent: parent?.workspace ?? NO_PARENT,
			...shows,
			pathText,
			...newFacts(now),
		});
	}
}

/** A new row's facts: touched when made, asking nothing, no summary yet. */
function newFacts(now: EpochMs) {
	return { touchedAt: now, attention: "none", summary: null, summaryVersion: 0 };
}

/**
 * Workspace `workspace`'s line in `c` if it and every workspace on its path exist (a removal cuts a subtree's top line
 * in its commit and sweeps the lines below it later, so a line alone is no live workspace): a keyed walk up.
 */
function lineOf(c: Pick<Reads, "workspaces">, workspace: WorkspaceId): LineFound {
	const line = c.workspaces.get({ workspace });
	if (line === undefined) return MISSING;
	for (let at = line.parent; at !== NO_PARENT; ) {
		const up = c.workspaces.get({ workspace: at });
		if (up === undefined) return CUT;
		at = up.parent;
	}
	return { kind: "live", line };
}

/** Whether workspace `workspace` and every workspace on its path exist in `c` (see `lineOf`). */
export function isLive(c: Pick<Reads, "workspaces">, workspace: WorkspaceId): boolean {
	return lineOf(c, workspace).kind === "live";
}

/** Throws (`invalid`) unless `workspace` and every workspace on its path exist in `c`; answers its line. */
export function mustBeLive(c: Pick<Reads, "workspaces">, workspace: WorkspaceId): CachedLine {
	const found = lineOf(c, workspace);
	switch (found.kind) {
		case "live":
			return found.line;
		case "missing":
			throw invalid("args", `things: no workspace ${workspace}`);
		case "cut":
			throw invalid("args", `things: no workspace ${workspace} (a workspace above it was removed)`);
	}
}

/**
 * Refuses a second thing of kind `info` living in `workspace` when it is an `override` kind, one per place (target §3,
 * §14 "One here"; things-decisions 75): one keyed read of its things of that kind there (index `ofKind`).
 */
function oneHere(c: Pick<Reads, "places">, workspace: WorkspaceId, info: KindInfo): void {
	if (!info.override || c.places.index("ofKind").get(workspace, info.name).size === 0) return;
	throw invalid("args", `things: one ${info.name} here already`, { message: messages.message("oneHere") });
}

/**
 * Throws why `thing` may not be made in `workspace` as kind `info` (`TreeWrites.make`'s check): see `make`; a kind whose
 * things only shape workspaces made below (`appliesOnlyBelow`) only where workspaces are held (`belowRefusal`).
 */
export function makeRefusal(
	c: Reads,
	workspaceKind: TreeKinds["workspaceKind"],
	{ workspace }: Pick<Made, "workspace">,
	info: KindInfo,
): void {
	const line = mustBeLive(c, workspace);
	belowRefusal(info, workspaceKind(line.kind), workspace);
	oneHere(c, workspace, info);
}

/**
 * Throws, for a thing of kind `info` that only shapes workspaces made below it (`appliesOnlyBelow`), unless workspace
 * `workspace` of workspace kind `holder` holds workspaces: in a leaf, or a workspace whose kind no plugin registers now
 * (`undefined`: it may have been a leaf), it would shape nothing. One refusal for a make there, a make with a new
 * workspace (the things it is made with) and a move there.
 */
export function belowRefusal(info: KindInfo, holder: WorkspaceKindInfo | undefined, workspace: WorkspaceId): void {
	if (!info.appliesOnlyBelow || holder?.leaf === false) return;
	throw invalid("args", `things: ${info.name} only shapes workspaces made below, and ${workspace} holds none`, {
		message: messages.message("appliesOnlyBelow"),
	});
}

/**
 * Throws why workspace `made` may not be made (`TreeWrites.makeWorkspace`'s check): Pi is never made (the store's first
 * start makes it); its parent is live and holds workspaces (not a leaf, its kind registered).
 */
export function makeWorkspaceRefusal(c: Reads, workspaceKind: TreeKinds["workspaceKind"], made: Made): void {
	if (made.kind === Pi.name) throw invalid("args", "things: Pi is never made");
	holdsRefusal(workspaceKind, mustBeLive(c, made.workspace));
}

/**
 * Throws why the move of `workspace`, right below `parent`, to right below `to` (`TreeWrites.moveWorkspace`), as the
 * write found it at its turn (`found`), may not run, over the caches through the commit step: `workspace` a live
 * workspace right below `parent` (never Pi), `to` live and not `workspace` nor below it, and holding workspaces
 * (`holdsRefusal`; a workspace of a kind no plugin registers now goes nowhere).
 * One right below `to` already is no refusal (nothing to do: a repeat).
 */
export function moveWorkspaceRefusal(
	c: Reads,
	workspaceKind: TreeKinds["workspaceKind"],
	{
		parent,
		workspace,
		to,
	}: { readonly parent: WorkspaceId; readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	found: Moving,
): void {
	const line = c.workspaces.get({ workspace });
	if (found.kind === "none" || line === undefined || line.parent !== parent || parent === "") {
		throw notWorkspaceBelow(workspace, parent);
	}
	mustBeLive(c, workspace);
	if (found.kind === "there") return;
	// A destination gone or archived (`noTarget`) is refused here as such.
	const target = mustBeLive(c, to);
	if (c.workspaces.get({ workspace: to })!.pathText.startsWith(line.pathText)) {
		throw invalid("args", `things: ${workspace} can't move into itself or below it`, {
			message: messages.message("moveIntoItself"),
		});
	}
	if (workspaceKind(line.kind) === undefined) {
		throw invalid("args", `things: ${line.kind} is not registered: ${workspace} can't move`, {
			message: messages.message("notMovedHere"),
		});
	}
	holdsRefusal(workspaceKind, target);
}

/** Throws unless `above` (a live line) holds workspaces (not a leaf, its kind registered): a make's and a move's rule. */
function holdsRefusal(workspaceKind: TreeKinds["workspaceKind"], above: CachedLine): void {
	const holds = workspaceKind(above.kind);
	// A leaf holds no workspaces; one whose kind no plugin registers now may be a leaf, so it holds none either.
	if (holds === undefined || holds.leaf) {
		throw invalid("args", `things: ${above.workspace} holds no workspaces`, {
			message: messages.message("leafHoldsNoWorkspaces"),
		});
	}
}

/** Throws unless `workspace` is live, over the live lines at the write's turn (an archived one is refused as none). */
export function liveRefusal(c: Reads, workspace: WorkspaceId): void {
	mustBeLive(c, workspace);
}

/**
 * Throws why `thing` may not move from `from` to `workspace` (`TreeWrites.move`'s check): not living at `from`
 * (`notHere`), a fixed thing (`fixedStays`), no live workspace, living there already, a thing that only shapes
 * workspaces made below into one that holds none (`belowRefusal`), a second `override` thing there, a row on it
 * naming a group a workspace manages that `workspace` is not at or below (it would name the group outside its
 * manager's subtree, things-decisions 162: the move is refused, never a row quietly dropped).
 */
export function moveRefusal(c: Reads, kinds: TreeKinds, { workspace, from, thing }: MoveArgs): void {
	const row = c.things.get({ thing });
	if (row === undefined || c.places.get({ thing })?.workspace !== from) throw notHere(thing, from);
	if (row.fixed) throw fixedStays(thing);
	// A kept thing stays in Pi, whoever moves it (server code too).
	const kept = keptFromColumns(row);
	if (kept !== null) throw keptStays(thing, kept);
	const line = mustBeLive(c, workspace);
	if (workspace === from) throw invalid("args", `things: ${thing} lives in ${workspace} already`);
	const info = kinds.kind(row.kind).value;
	belowRefusal(info, kinds.workspaceKind(line.kind), workspace);
	oneHere(c, workspace, info);
	for (const { party } of c.roles.index("here").get(thing).values()) {
		if (party.kind !== "group") continue;
		const group = c.groups.get({ group: party.group });
		if (group !== undefined && !usableAt(c, workspace, group.managedBy)) throw outsideSubtree(party);
	}
}

/** Throws why `thing` is no thing living in `workspace` (`notHere`): a rename's or an Opens with's from there. */
export function livesHereRefusal(c: Reads, workspace: WorkspaceId, thing: ThingId): void {
	if (c.things.get({ thing }) === undefined || c.places.get({ thing })?.workspace !== workspace)
		throw notHere(thing, workspace);
}

/** Whether `thing` lives in `workspace` (a thing there, of that place): what a removal or a move from there acts on. */
export function livesAt(c: Reads, workspace: WorkspaceId, thing: ThingId): boolean {
	return c.things.get({ thing }) !== undefined && c.places.get({ thing })?.workspace === workspace;
}

/**
 * Whether `thing` comes down to live workspace `workspace` from above (available in the workspace above, whatever its
 * switch here): what a switch there acts on.
 */
export function comesDownTo(asks: Asks, workspace: WorkspaceId, thing: ThingId): boolean {
	const found = lineOf(asks.reads, workspace);
	if (found.kind !== "live") return false;
	return found.line.parent !== NO_PARENT && asks.available(found.line.parent, thing) !== undefined;
}

/**
 * Throws why `item`'s switch may not be set to `shown` in `workspace` (`TreeWrites.setSwitch`'s check, target §8): a
 * live workspace and a thing coming down to it from above (available in the workspace above, whatever its switch here:
 * one message for a thing living here, gone, or of another place, `fromAboveOnly`). Any kind may be hidden or shown
 * (one of an `override` kind hidden hides its kind from above there: `accessHere`), but a locked kind's seeded thing
 * (`locks`, requested or in force) may not be hidden: it comes down everywhere (a hide stored before stays, ignored).
 */
export function switchRefusal(
	asks: Asks,
	{ workspace, item, shown }: { workspace: WorkspaceId; item: Item; shown?: boolean },
	locks: Locks,
): void {
	mustBeLive(asks.reads, workspace);
	if (!comesDownTo(asks, workspace, item.thing))
		throw invalid("args", `things: ${item.thing} does not come down to ${workspace} from above`, {
			message: messages.message("fromAboveOnly"),
		});
	if (shown !== false) return;
	for (const entry of [...locks.gates.values(), ...locks.locked.values()]) {
		if (entry.seed === item.thing)
			throw forbidden(`things: ${item.thing} is locked by ${entry.by}: it can't be hidden`, {
				message: messages.message("policyLocked", entry.by),
			});
	}
}

/**
 * Throws why `thing` may not be removed from `workspace` by `caller`: it doesn't live there, it is fixed there, or a
 * person or an agent asks for a kept one (only server code removes a kept thing, as `permitted` splits callers).
 */
export function removeRefusal(
	c: Reads,
	{ workspace, thing }: { workspace: WorkspaceId; thing: ThingId },
	caller: Caller | undefined,
): void {
	const row = c.things.get({ thing });
	if (row === undefined || !livesAt(c, workspace, thing)) throw notHere(thing, workspace);
	if (row.fixed) throw fixedStays(thing);
	const kept = keptFromColumns(row);
	if (kept !== null && caller !== undefined && caller.kind !== "server") throw keptStays(thing, kept);
}

/** The refusal of a removal or a move of a fixed thing (target §8, "Things a workspace is made with"). */
function fixedStays(thing: ThingId): Error {
	return invalid("args", `things: ${thing} is fixed in its workspace`, { message: messages.message("fixedStays") });
}

/** The refusal of a removal or a move of a thing that doesn't live in `workspace`. */
function notHere(thing: ThingId, workspace: WorkspaceId): Error {
	return invalid("args", `things: ${thing} does not live in ${workspace}`, { message: messages.message("notHere") });
}

/** Whether `error` is a removal's or a move's `notHere`: the thing is gone, or lives elsewhere now. */
export function isNotHere(error: unknown): boolean {
	return isChordError(error, "invalid") && refusalKey(error) === NOT_HERE;
}

/** `notHere`'s message key. */
const NOT_HERE = messages.message("notHere").key;

/** The keys of the rows a move removes: role rows and invites naming a group outside its manager's subtree. */
type GroupUses = {
	readonly roles: { readonly at: ThingOrWorkspaceId; readonly partyKey: PartyKey }[];
	/** Elevations of such a group: counted with its role rows (a use naming it at a place). */
	readonly elevations: { readonly at: WorkspaceId; readonly partyKey: PartyKey }[];
	readonly invites: InviteId[];
};

/**
 * What a move found at its turn (`TreeWrites.moving`): the path texts it rewrites (from, into) and the group uses it
 * removes; or right below its target already; or none to move (its line missing or archived); or no target (the
 * destination's line missing or archived: refused as such, not as the moved one).
 */
export type Moving =
	| { readonly kind: "move"; readonly from: WorkspacePath; readonly into: WorkspacePath; readonly uses: GroupUses }
	| { readonly kind: "there" }
	| { readonly kind: "none" }
	| { readonly kind: "noTarget" };

const NO_MOVE: Moving = { kind: "none" };

const NO_TARGET: Moving = { kind: "noTarget" };

const NO_USES: MovedUses = { roles: 0, invites: 0 };

/** The counts of the group uses `uses` names (what a move answers and its report shows). */
export function usesCount(uses: GroupUses): MovedUses {
	return { roles: uses.roles.length + uses.elevations.length, invites: uses.invites.length };
}

/** What a move asks for. */
type MoveArgs = { readonly workspace: WorkspaceId; readonly from: WorkspaceId; readonly thing: ThingId };
