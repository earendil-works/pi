// The tree as the store writes it, inside its transactions (data model F): things and their links, workspaces and their
// lines (a workspace's own row: its kind, name and maker beside its place, target §8), who is put in where, switches, a
// removal's first commit (`cut`) and a workspace's clear. What a write changed the caches' feed tells the World (no
// write says it by hand); a write says what it removed (`Changes.retired`: their `deleted` hooks run after the commit).
// A thing's link count is kept here, in the commit of every link and unlink (the store is its one writer). None checks
// a caller: server code.

import {
	and,
	type EpochMs,
	epochNow,
	eq,
	gt,
	invalid,
	type KindName,
	type PartyKey,
	type PluginName,
	prefix,
	query,
	replacePrefix,
	type SourceKey,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type ViewId,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/p4/v1";
import type { Reads } from "./caches.ts";
import { notWorkspaceBelow } from "./checks.ts";
import type { Cleanup } from "./cleanup.ts";
import {
	type Item,
	itemKey,
	managedByKey,
	type Party,
	partyKey,
	type Source,
	sessionOf,
	sourceKey,
	THINGS_PLUGIN,
	WORKSPACE_KIND,
} from "./contract.ts";
import { foldName } from "./fold.ts";
import type { KindInfo } from "./kind.ts";
import { MAKE_ANY } from "./makes.ts";
import { messages } from "./messages.ts";
import type { MovedUses } from "./moves.ts";
import { type InviteId, Invites } from "./people.ts";
import { placeParty } from "./placement.ts";
import {
	type Changes,
	Links,
	NO_PARENT,
	NO_VIEW,
	NOT_ARCHIVED,
	pathOf,
	type Retired,
	type Tables,
	Things,
	TickRows,
	WorkspaceMembers,
	Workspaces,
} from "./tables.ts";
import { makerParty, type TickWrites } from "./ticks.ts";
import { Pi, type Without, type WorkspaceKindInfo } from "./workspace.ts";

/** What the tree's writes read of the kinds: a registered kind, and a registered workspace kind's data. */
export type TreeKinds = {
	/** Kind `kind` as registered; `invalid` for one no plugin registers. */
	kind(kind: KindName): TableItem<KindInfo>;
	/** Kind `kind` as registered, or `undefined` (a checked write's body, which refuses nothing). */
	find(kind: KindName): TableItem<KindInfo> | undefined;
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
	readonly without: Without | undefined;
	/** Its own default view, from `making`'s answer (`""`: none). */
	readonly view: ViewId;
	/** A workspace's: whether things from above show at first, from `making`'s answer (its kind's when left out). */
	readonly showsThings?: boolean;
	/** A workspace's: whether people from above show at first, from `making`'s answer (its kind's when left out). */
	readonly showsPeople?: boolean;
	/**
	 * A thing's: whether it is a fixed thing of the workspace it is made in (target §8, "Things a workspace is made
	 * with").
	 */
	readonly fixed: boolean;
	/** The plugin of its kind: the source of what the make puts in. */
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

/**
 * The workspace ticks an agent maker gets (target §8): never Manage people or Manage ticks, which need an explicit
 * grant.
 */
const AGENT_MAKER_TICKS: ReadonlySet<string> = new Set(["link", "hide", "rename"]);

/** The tree's writes of one store object. */
export class TreeWrites {
	readonly #t: Tables;
	readonly #c: Reads;
	readonly #kinds: TreeKinds;
	readonly #grants: TickWrites;
	readonly #cleanup: Cleanup;

	/**
	 * Writes in `t`; a write only server code or the store makes decides in its body over the store's caches `c` (it
	 * holds the store's line, so they are as of its turn); a checked write's decision is its check's (`refusals`).
	 */
	constructor(t: Tables, c: Reads, kinds: TreeKinds, grants: TickWrites, cleanup: Cleanup) {
		this.#t = t;
		this.#c = c;
		this.#kinds = kinds;
		this.#grants = grants;
		this.#cleanup = cleanup;
	}

	/**
	 * Pi, the root workspace, unless it exists: its line (workspace kind `@earendil-works/p4-things.pi`), by the plugin.
	 */
	async ensurePi(tx: Tx): Promise<null> {
		if ((await this.root(tx)) !== undefined) return null;
		const by: Source = { kind: "plugin", plugin: THINGS_PLUGIN };
		// Pi's id is made here, once per store.
		const workspace = crypto.randomUUID() as WorkspaceId;
		const shows = { showsThings: true, showsPeople: true };
		this.#putWorkspace(tx, { workspace, kind: Pi.name, name: "Pi", by, view: NO_VIEW }, undefined, shows);
		return null;
	}

	/** Pi, the root workspace (none only before the store first opened). */
	async root(tx: Tx): Promise<WorkspaceId | undefined> {
		const roots = query(Workspaces).where((w) => eq(w.parent, NO_PARENT));
		return (await tx.page(this.#t.workspaces, roots, 1)).items[0]?.workspace;
	}

	/**
	 * Thing `made` linked in its workspace: its row (link count 1, marked when it is a fixed thing), the link with the
	 * kind's default grants but those `without` names, every tick fitting its maker (decision 90).
	 */
	async make(tx: Tx, made: Made<ThingId>): Promise<null> {
		const item = this.#kinds.kind(made.kind);
		this.#putThing(tx, made, 1);
		tx.put(this.#t.links, { workspace: made.workspace, thing: made.thing, kind: made.kind });
		this.#grants.defaults(tx, {
			workspace: made.workspace,
			thing: made.thing,
			item,
			granted: item.value.defaultTicks,
			without: made.without,
		});
		this.#grants.giveMaker(tx, { workspace: made.workspace, thing: made.thing, info: item.value, by: made.by });
		return null;
	}

	/**
	 * Workspace `made` (of workspace kind `made.kind`, data `data`) under its parent `made.workspace`, which holds
	 * workspaces (not a leaf, its kind registered) and is one `data.madeIn` names: its line (its path the parent's and
	 * itself), its maker put in with every workspace tick that fits them (an agent maker: Link, Hide, Rename only) and
	 * `@make:*`, its named agent party put in when `data.agent` (the kind's plugin its source, so no maker's cleanup
	 * takes a session's agent out of it), and the kind's default ticks written at itself (item 88) but those `without`
	 * names.
	 */
	async makeWorkspace(tx: Tx, made: Made<WorkspaceId>, data: WorkspaceKindInfo): Promise<null> {
		const item = this.#kinds.kind(WORKSPACE_KIND);
		// Its path is its parent's and itself (the parent's decided live by the make's check).
		const above = await tx.get(this.#t.workspaces, { workspace: made.workspace });
		if (above === undefined) return null;
		const workspace = made.thing;
		this.#putWorkspace(tx, { ...made, workspace }, above, {
			showsThings: made.showsThings ?? data.showsThings ?? true,
			showsPeople: made.showsPeople ?? data.showsPeople ?? true,
		});
		const maker = makerParty(made.by);
		if (maker !== undefined) {
			this.#member(tx, workspace, maker, made.by);
			const only = maker.kind === "agent" ? AGENT_MAKER_TICKS : undefined;
			this.#grants.giveMaker(tx, { workspace, thing: workspace, info: item.value, by: made.by, only });
			this.#grants.grant(tx, {
				workspace,
				thing: workspace,
				party: maker,
				source: made.by,
				tick: MAKE_ANY,
				gives: true,
				info: item.value,
			});
		}
		if (data.agent === true) {
			const plugin: Source = { kind: "plugin", plugin: made.plugin };
			// An agent workspace is a session: its id is its session's.
			this.#member(tx, workspace, { kind: "agent", session: sessionOf(workspace) }, plugin);
		}
		const granted = data.defaultTicks ?? {};
		this.#grants.defaults(tx, { workspace, thing: workspace, item, granted, without: made.without });
		return null;
	}

	/**
	 * Cuts workspace `workspace`'s line (not Pi's; with `parent`, only while its line still names it) and keeps its
	 * removal due (`changes.cut`: its job starts with this commit): from this commit on its subtree gives nothing; the
	 * rest is `clear`ed in the background.
	 */
	async cut(tx: Tx, changes: Changes, workspace: WorkspaceId, parent: WorkspaceId | undefined): Promise<null> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		// Read at the write's turn (the store's line held from here through its commit): a move before it is seen.
		if (parent !== undefined && line?.parent !== parent) throw notWorkspaceBelow(workspace, parent);
		if (line === undefined) return null;
		if (line.parent === NO_PARENT) throw invalid("args", "things: Pi is never removed");
		tx.delete(this.#t.workspaces, { workspace });
		changes.cut.push({ workspace, kind: line.kind });
		// An archived one leaves its parent's archived children.
		if (line.archivedAt !== NOT_ARCHIVED) changes.archivedUnder.add(line.parent);
		return null;
	}

	/**
	 * Clears workspace `workspace` (cut, or below a cut line): its own groups, its links (a thing linked nowhere else
	 * goes, with its `deleted` hooks; one linked elsewhere counts one link less), every grant, switch and member
	 * written there, the entries naming a leaf's agent elsewhere, and its line; its kind's `deleted` hook runs after the
	 * commit (`kind`: its workspace kind when its line was cut, else read from its line; none when neither, a clear
	 * repeated), and the kinds are told it is gone (`changes.cleared`: their job starts with this commit). Safe to
	 * repeat.
	 */
	async clear(tx: Tx, changes: Changes, workspace: WorkspaceId, kind: KindName | undefined): Promise<void> {
		const t = this.#t;
		// Reads first: Chord refuses a `get` on a table after a `deleteWhere` on it in the same transaction.
		const line = await tx.get(t.workspaces, { workspace });
		const ofKind = line?.kind ?? kind;
		const going = [];
		const staying = [];
		// The things staying only through archived links: archived with them (an archive's restore brings them back).
		const archived = new Map<ThingId, EpochMs>();
		for await (const link of tx.rows(
			t.links,
			query(Links).where((l) => eq(l.workspace, workspace)),
		)) {
			if (await this.#linkedOnlyIn(tx, workspace, link.thing)) going.push(link.thing);
			else {
				staying.push(link.thing);
				const value = await this.#archivedOnlyElsewhere(tx, workspace, link.thing);
				if (value !== undefined) archived.set(link.thing, value);
			}
		}
		for (const thing of staying) await this.#countLinks(tx, thing, -1);
		for (const [thing, value] of archived) this.#archiveThing(tx, thing, value);
		// Its own groups; the cleanup's last step counts what is written here as gone.
		await this.#cleanup.retireWorkspace(tx, changes, workspace);
		for (const thing of going) await this.removeThing(tx, changes, thing);
		tx.deleteWhere(t.links, (l) => eq(l.workspace, workspace));
		tx.deleteWhere(t.ticks, (g) => eq(g.workspace, workspace));
		tx.deleteWhere(t.switches, (w) => eq(w.workspace, workspace));
		tx.deleteWhere(t.workspaceMembers, (m) => eq(m.workspace, workspace));
		// Its invite links: nobody can be brought into it any more (index `by_workspace`).
		tx.deleteWhere(t.invites, (i) => eq(i.workspace, workspace));
		// A session's id is its workspace's: the agent party this workspace has if it is one.
		const party: Party = { kind: "agent", session: sessionOf(workspace) };
		const agent = partyKey(party);
		// Its agent put in elsewhere goes too: who is present there changed.
		tx.deleteWhere(t.workspaceMembers, (m) => eq(m.partyKey, agent));
		tx.deleteWhere(t.ticks, (g) => eq(g.partyKey, agent));
		// What other workspaces wrote about it: switches on its agent elsewhere (index `by_item`).
		tx.deleteWhere(t.switches, (w) => eq(w.itemKey, itemKey({ kind: "party", party })));
		// Everyone's marks on it (index `by_row`).
		tx.deleteWhere(t.marks, (m) => eq(m.row, workspace));
		tx.delete(t.workspaces, { workspace });
		if (ofKind !== undefined) changes.retired.push({ thing: workspace, kind: ofKind });
		changes.cleared.push(workspace);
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
		for (const key of uses.members) tx.delete(t.workspaceMembers, key);
		for (const key of uses.ticks) tx.delete(t.ticks, key);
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
	 * outside its manager's subtree (decision 162), so the move removes them (put-ins, tick rows, invites joining it),
	 * archived ones too. The leaving managers' groups by manager (cached), the rows naming each by party or group
	 * (indexes `by_party`, `by_group`), each kept if its workspace is at or below `from` (its line, cached or archived
	 * on disk): O(the rows naming those groups), never the subtree.
	 */
	async #outsideUses(tx: Tx, from: WorkspacePath, toPath: WorkspacePath): Promise<GroupUses> {
		const t = this.#t;
		const staying = new Set(pathOf(toPath));
		const leaving = pathOf(from)
			.slice(0, -1)
			.filter((at) => !staying.has(at));
		const uses: GroupUses = { members: [], ticks: [], invites: [] };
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
				const naming = query(WorkspaceMembers).where((m) => eq(m.partyKey, party));
				for await (const row of tx.rows(t.workspaceMembers, naming)) {
					if (await inside(row.workspace)) uses.members.push({ workspace: row.workspace, partyKey: party });
				}
				for await (const row of tx.rows(
					t.ticks,
					query(TickRows).where((g) => eq(g.partyKey, party)),
				)) {
					if (!(await inside(row.workspace))) continue;
					const { workspace, thing, tick, sourceKey } = row;
					uses.ticks.push({ workspace, thing, partyKey: party, tick, sourceKey });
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

	/** The thing of `kind` that `by` made, if any (a plugin's one thing: index `by_maker`). */
	async one(tx: Tx, kind: KindName, by: Source): Promise<ThingId | undefined> {
		const key = sourceKey(by);
		const mine = query(Things).where((r) => and(eq(r.madeByKey, key), eq(r.kind, kind)));
		return (await tx.page(this.#t.things, mine, 1)).items[0]?.thing;
	}

	/**
	 * `make` of a kind's one thing, fixed in Pi (target §8: no caller removes, moves or links it elsewhere), unless `by`
	 * made a thing of `made.kind` meanwhile: answers the thing that stands.
	 */
	async makeOne(tx: Tx, made: Made<ThingId>): Promise<ThingId> {
		const found = await this.one(tx, made.kind, made.by);
		if (found !== undefined) return found;
		// A store write: decided here, over the caches as of its turn.
		makeRefusal(this.#c, made, this.#kinds.kind(made.kind).value);
		await this.make(tx, { ...made, fixed: true });
		return made.thing;
	}

	/**
	 * Links `thing` into `workspace` with its kind's default ticks (once; a kind of `workspaces: "one"` once at all),
	 * but those `without` names (target §8). A workspace is placed by its parent, never linked.
	 */
	async link(
		tx: Tx,
		{ workspace, thing, without }: { workspace: WorkspaceId; thing: ThingId; without?: Without },
	): Promise<null> {
		// Decided by its check (`linkRefusal`): the thing exists and may be linked here.
		const row = await tx.get(this.#t.things, { thing });
		if (row === undefined || (await tx.get(this.#t.links, { workspace, thing })) !== undefined) return null;
		const item = this.#kinds.find(row.kind);
		if (item === undefined) return null;
		tx.put(this.#t.links, { workspace, thing, kind: row.kind });
		this.#grants.defaults(tx, { workspace, thing, item, granted: item.value.defaultTicks, without });
		await this.#countLinks(tx, thing, 1);
		return null;
	}

	/**
	 * Unlinks `thing` and what `workspace` wrote for it; with its last link the thing goes. A fixed thing is refused
	 * (`fixedStays`), for every caller. `expect` is what a person confirmed (target §8): `remove` on what is the thing's
	 * last link now is refused (`lastLink`); `delete` with another link only removes this one. Answers which happened
	 * (`removed` when nothing was linked there).
	 */
	async unlink(
		tx: Tx,
		changes: Changes,
		{ workspace, thing, expect }: { workspace: WorkspaceId; thing: ThingId; expect?: "remove" | "delete" },
	): Promise<Unlinked> {
		const link = await tx.get(this.#t.links, { workspace, thing });
		if (link === undefined) return REMOVED;
		// Its own row, read where its link is: the caches leave out a thing an archive holds, its mark with it.
		if ((await tx.get(this.#t.things, { thing }))!.fixed) throw fixedStays(thing);
		const last = await this.#linkedOnlyIn(tx, workspace, thing);
		if (last && expect === "remove") throw lastLink(thing);
		const archived = last ? undefined : await this.#archivedOnlyElsewhere(tx, workspace, thing);
		tx.deleteWhere(this.#t.ticks, (g) => and(eq(g.workspace, workspace), eq(g.thing, thing)));
		tx.delete(this.#t.links, { workspace, thing });
		if (!last) {
			await this.#countLinks(tx, thing, -1);
			// Its last live link gone, its archived ones keep it: archived with them (an archive's restore brings it
			// back).
			if (archived !== undefined) this.#archiveThing(tx, thing, archived);
			return REMOVED;
		}
		await this.removeThing(tx, changes, thing);
		return DELETED;
	}

	/**
	 * Archives `thing` with `value`, the archive holding its last links: its row and everyone's marks on it (marks
	 * follow their row out of memory, as an archive's own do: `archive.ts`).
	 */
	#archiveThing(tx: Tx, thing: ThingId, value: EpochMs): void {
		tx.update(this.#t.things, { thing }, { archivedAt: value });
		tx.updateWhere(this.#t.marks, (m) => and(eq(m.row, thing), eq(m.archivedAt, NOT_ARCHIVED)), {
			archivedAt: value,
		});
	}

	/**
	 * Moves `thing` from `from`, where it is linked, to `workspace` in one write (target §8): the link at `from` goes
	 * with its tick rows, the thing is linked here with its kind's default ticks but those `without` names, its link
	 * count stays (it never passes through zero links: no `deleted` hook runs). Refused (`invalid`, nothing written):
	 * no link at `from`, linked here already, a second nearest-stacking thing here.
	 */
	async move(
		tx: Tx,
		{
			workspace,
			from,
			thing,
			without,
		}: { workspace: WorkspaceId; from: WorkspaceId; thing: ThingId; without?: Without },
	): Promise<null> {
		// Decided by its check (`moveRefusal`): linked at `from`, not here, and may be linked here.
		const row = await tx.get(this.#t.things, { thing });
		const item = row === undefined ? undefined : this.#kinds.find(row.kind);
		if (row === undefined || item === undefined) return null;
		tx.deleteWhere(this.#t.ticks, (g) => and(eq(g.workspace, from), eq(g.thing, thing)));
		tx.delete(this.#t.links, { workspace: from, thing });
		tx.put(this.#t.links, { workspace, thing, kind: row.kind });
		this.#grants.defaults(tx, { workspace, thing, item, granted: item.value.defaultTicks, without });
		return null;
	}

	/**
	 * Removes `thing`: its links, grants and switches wherever written, its row; its `deleted` hooks run after the
	 * commit (`retired`: the store starts their job in it, `lifecycle.ts`). A thing is a source (a share, a bot): what
	 * it wrote, the groups it manages and the persons it made go with it, in this commit (the cleanup).
	 */
	async removeThing(tx: Tx, changes: Changes, thing: ThingId): Promise<null> {
		const t = this.#t;
		const row = await tx.get(t.things, { thing });
		if (row === undefined) return null;
		const item = itemKey({ kind: "thing", thing });
		tx.deleteWhere(t.links, (l) => eq(l.thing, thing));
		tx.deleteWhere(t.ticks, (g) => eq(g.thing, thing));
		tx.deleteWhere(t.switches, (w) => eq(w.itemKey, item));
		tx.deleteWhere(t.marks, (m) => eq(m.row, thing));
		changes.retiring.things.add(thing);
		await this.#cleanup.deleteEverythingFrom(tx, changes, { kind: "thing", thing });
		tx.delete(t.things, { thing });
		const retired: Retired = { thing, kind: row.kind };
		changes.retired.push(retired);
		return null;
	}

	/**
	 * Renames `thing`: a thing (a fact patched by key, decision 176), or a workspace (its line's name: the workspace is
	 * read again).
	 */
	async rename(tx: Tx, thing: ThingOrWorkspaceId, name: string): Promise<null> {
		// Read as either: an id names a thing's row or a workspace's line, never both.
		if ((await tx.get(this.#t.things, { thing: thing as ThingId })) !== undefined) {
			tx.update(this.#t.things, { thing: thing as ThingId }, { name });
			return null;
		}
		const workspace = thing as WorkspaceId;
		if ((await tx.get(this.#t.workspaces, { workspace })) === undefined) {
			throw invalid("args", `things: no thing ${thing}`);
		}
		return this.renameWorkspace(tx, workspace, name);
	}

	/**
	 * Renames workspace `workspace`'s line, if there is one: the caller's check decides (`Workspace.renameWorkspace`'s
	 * refuses an id of no live workspace right below, an archived one as one of none).
	 */
	async renameWorkspace(tx: Tx, workspace: WorkspaceId, name: string): Promise<null> {
		if ((await tx.get(this.#t.workspaces, { workspace })) !== undefined) {
			tx.update(this.#t.workspaces, { workspace }, { name, sort: foldName(name) });
		}
		return null;
	}

	/** Sets the view `thing` (a thing or a workspace) opens with (`""`: its kind's first); no access fact. */
	async setView(tx: Tx, thing: ThingOrWorkspaceId, view: ViewId): Promise<null> {
		// Read as either: an id names a thing's row or a workspace's line, never both.
		if ((await tx.get(this.#t.things, { thing: thing as ThingId })) !== undefined) {
			tx.update(this.#t.things, { thing: thing as ThingId }, { view });
			return null;
		}
		const workspace = thing as WorkspaceId;
		if ((await tx.get(this.#t.workspaces, { workspace })) === undefined) {
			throw invalid("args", `things: no thing ${thing}`);
		}
		return this.setWorkspaceView(tx, workspace, view);
	}

	/**
	 * Sets the view workspace `workspace` opens with, if there is one: the caller's check decides (`renameWorkspace`).
	 */
	async setWorkspaceView(tx: Tx, workspace: WorkspaceId, view: ViewId): Promise<null> {
		if ((await tx.get(this.#t.workspaces, { workspace })) !== undefined) {
			tx.update(this.#t.workspaces, { workspace }, { view });
		}
		return null;
	}

	/** Sets or removes (`shown` left out) the switch for `item` in `workspace`. */
	async setSwitch(
		tx: Tx,
		{ workspace, item, shown }: { workspace: WorkspaceId; item: Item; shown?: boolean },
	): Promise<null> {
		mustBeLive(this.#c, workspace);
		if (shown === undefined) tx.delete(this.#t.switches, { workspace, itemKey: itemKey(item) });
		else tx.put(this.#t.switches, { workspace, itemKey: itemKey(item), item, shown });
		return null;
	}

	/** Sets a workspace's defaults for things and people from above. */
	async setDefaults(
		tx: Tx,
		{ workspace, showsThings, showsPeople }: { workspace: WorkspaceId; showsThings?: boolean; showsPeople?: boolean },
	): Promise<null> {
		mustBeLive(this.#c, workspace);
		tx.update(
			this.#t.workspaces,
			{ workspace },
			{
				...(showsThings === undefined ? {} : { showsThings }),
				...(showsPeople === undefined ? {} : { showsPeople }),
			},
		);
		return null;
	}

	/**
	 * Puts a person, a group or a session's agent into a workspace: a group a workspace manages only at or below it
	 * (decision 162, `placeParty`).
	 */
	putParty(tx: Tx, args: { workspace: WorkspaceId; party: Party; source: Source }): null {
		putPartyRefusal(this.#c, args);
		return this.putIn(tx, args);
	}

	/** Puts `party` into `workspace` as `source`, decided by the write's check (`putPartyRefusal`). */
	putIn(tx: Tx, { workspace, party, source }: { workspace: WorkspaceId; party: Party; source: Source }): null {
		this.#member(tx, workspace, party, source);
		return null;
	}

	/** Takes `party`, put into `workspace`, out of it. */
	removeParty(tx: Tx, { workspace, party }: { workspace: WorkspaceId; party: Party }): null {
		tx.delete(this.#t.workspaceMembers, { workspace, partyKey: partyKey(party) });
		return null;
	}

	/** Whether `party` has an entry of its own in `workspace` (put in there, by any source). */
	async isPutIn(tx: Tx, workspace: WorkspaceId, party: Party): Promise<boolean> {
		return (await tx.get(this.#t.workspaceMembers, { workspace, partyKey: partyKey(party) })) !== undefined;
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

	/** Whether `thing` is linked nowhere but in `workspace` (index `by_thing`, two rows): with that link it goes. */
	async #linkedOnlyIn(tx: Tx, workspace: WorkspaceId, thing: ThingId): Promise<boolean> {
		const links = await tx.page(
			this.#t.links,
			query(Links).where((l) => eq(l.thing, thing)),
			2,
		);
		return links.items.every((other) => other.workspace === workspace);
	}

	/**
	 * The archive value of one of `thing`'s archived links when none of its links but the one in `workspace` is live
	 * (the thing then goes with its archived links, target §8); `undefined` when another live link keeps it live, or
	 * none is archived. Two reads of at most two links each (index `by_thing`).
	 */
	async #archivedOnlyElsewhere(tx: Tx, workspace: WorkspaceId, thing: ThingId): Promise<EpochMs | undefined> {
		const t = this.#t;
		const live = await tx.page(
			t.links,
			query(Links).where((l) => and(eq(l.thing, thing), eq(l.archivedAt, NOT_ARCHIVED))),
			2,
		);
		if (live.items.some((other) => other.workspace !== workspace)) return undefined;
		const archived = await tx.page(
			t.links,
			query(Links).where((l) => and(eq(l.thing, thing), gt(l.archivedAt, NOT_ARCHIVED))),
			1,
		);
		return archived.items[0]?.archivedAt;
	}

	/** Adds `delta` to `thing`'s link count (the lists read it; no answer does). */
	async #countLinks(tx: Tx, thing: ThingId, delta: 1 | -1): Promise<void> {
		const row = (await tx.get(this.#t.things, { thing }))!;
		tx.update(this.#t.things, { thing }, { linkCount: row.linkCount + delta });
	}

	/** Puts a new thing's row: link count `links`. */
	#putThing(
		tx: Tx,
		{ thing, kind, name, by, view, fixed }: Pick<Made<ThingId>, "thing" | "kind" | "name" | "by" | "view" | "fixed">,
		links: number,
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
			linkCount: links,
			fixed,
			...newFacts(now),
		});
	}

	/** Puts a new workspace's line under `parent` (`undefined`: the root), its path the parent's and itself. */
	#putWorkspace(
		tx: Tx,
		made: Pick<Made, "kind" | "name" | "by" | "view"> & { workspace: WorkspaceId },
		parent: WorkspaceLine | undefined,
		shows: { readonly showsThings: boolean; readonly showsPeople: boolean },
	): void {
		// The path text is made here: the parent's, then this workspace's id and a `/`.
		const pathText = `${parent?.pathText ?? ""}${made.workspace}/` as WorkspacePath;
		const now = epochNow();
		tx.put(this.#t.workspaces, {
			workspace: made.workspace,
			kind: made.kind,
			name: made.name,
			sort: foldName(made.name),
			view: made.view,
			madeBy: made.by,
			madeByKey: sourceKey(made.by),
			madeAt: now,
			parent: parent?.workspace ?? NO_PARENT,
			...shows,
			pathText,
			...newFacts(now),
		});
	}

	/** Puts `party` into `workspace` (`source` did it). */
	#member(tx: Tx, workspace: WorkspaceId, party: Party, source: Source): void {
		tx.put(this.#t.workspaceMembers, {
			workspace,
			partyKey: partyKey(party),
			party,
			source,
			sourceKey: sourceKey(source),
		});
	}
}

/** What an unlink did (target §8): removed one link, or deleted the thing (or the workspace) with its last. */
export type Unlinked = { readonly kind: "removed" | "deleted" };

/** An unlink that removed one link. */
const REMOVED: Unlinked = { kind: "removed" };

/** An unlink that deleted the thing with its last link, or removed a workspace right below. */
export const DELETED: Unlinked = { kind: "deleted" };

/** The refusal of a Remove a person confirmed on what has become the thing's last link (target §8, `last_link`). */
export function lastLink(thing: ThingId) {
	return invalid("args", `things: last_link: ${thing} has no other link now`, {
		message: messages.message("lastLink"),
	});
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
 * Refuses a second thing of nearest-stacking kind `info` linked in `workspace` (target §14, "One here"; decision 75):
 * one keyed read of its links of that kind (index `ofKind`).
 */
function oneHere(c: Pick<Reads, "links">, workspace: WorkspaceId, info: KindInfo): void {
	if (info.stacking !== "nearest" || c.links.index("ofKind").get(workspace, info.name).size === 0) return;
	throw invalid("args", `things: one ${info.name} here already`, { message: messages.message("oneHere") });
}

/** Throws why `thing` may not be made in `workspace` as kind `info` (`TreeWrites.make`'s check): see `make`. */
export function makeRefusal(c: Reads, { workspace }: Pick<Made, "workspace">, info: KindInfo): void {
	mustBeLive(c, workspace);
	oneHere(c, workspace, info);
}

/**
 * Throws why workspace `made` of workspace kind data `data` may not be made (`TreeWrites.makeWorkspace`'s check): Pi
 * is never made (the store's first start makes it); its parent is live, holds workspaces (not a leaf, its kind
 * registered), and is one `data.madeIn` names.
 */
export function makeWorkspaceRefusal(
	c: Reads,
	workspaceKind: TreeKinds["workspaceKind"],
	made: Made,
	data: WorkspaceKindInfo,
): void {
	if (made.kind === Pi.name) throw invalid("args", "things: Pi is never made");
	placeRefusal(workspaceKind, mustBeLive(c, made.workspace), made.kind, data, "notMadeHere");
}

/**
 * Throws why the move of `workspace`, right below `parent`, to right below `to` (`TreeWrites.moveWorkspace`), as the
 * write found it at its turn (`found`), may not run, over the caches through the commit step: `workspace` a live
 * workspace right below `parent` (never Pi), `to` live and not `workspace` nor below it, and a place its workspace kind
 * may be in (`placeRefusal`: holds workspaces, one its `madeIn` names; a kind no plugin registers now goes nowhere).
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
	const data = workspaceKind(line.kind);
	if (data === undefined) {
		throw invalid("args", `things: ${line.kind} is not registered: ${workspace} can't move`, {
			message: messages.message("notMovedHere"),
		});
	}
	placeRefusal(workspaceKind, target, line.kind, data, "notMovedHere");
}

/**
 * Throws unless `above` (a live line) holds workspaces (not a leaf, its kind registered) and is one `data.madeIn` names
 * for workspace kind `kind`: a make's and a move's place rule, refused with `wrongPlace` for `madeIn`.
 */
function placeRefusal(
	workspaceKind: TreeKinds["workspaceKind"],
	above: CachedLine,
	kind: KindName,
	data: WorkspaceKindInfo,
	wrongPlace: "notMadeHere" | "notMovedHere",
): void {
	const holds = workspaceKind(above.kind);
	// A leaf holds no workspaces; one whose kind no plugin registers now may be a leaf, so it holds none either.
	if (holds === undefined || holds.leaf) {
		throw invalid("args", `things: ${above.workspace} holds no workspaces`, {
			message: messages.message("leafHoldsNoWorkspaces"),
		});
	}
	// `madeIn` names the parent's workspace kind (registered: checked above), else any that holds workspaces.
	if (data.madeIn !== undefined && !data.madeIn.includes(above.kind)) {
		throw invalid("args", `things: ${kind} does not go in ${above.kind}`, { message: messages.message(wrongPlace) });
	}
}

/**
 * Throws unless `workspace` is a live workspace right below `parent`, over the live lines at the write's turn (a
 * workspace's rename and Opens with): an archived one is refused as for none.
 */
export function liveBelowRefusal(c: Reads, parent: WorkspaceId, workspace: WorkspaceId): void {
	if (c.workspaces.get({ workspace })?.parent !== parent) throw notWorkspaceBelow(workspace, parent);
}

/**
 * Throws why `thing` may not be linked in `workspace` (`TreeWrites.link`'s check): no such thing, no live workspace, a
 * fixed thing (linked in its workspace only: `fixedHereOnly`), a one-workspace kind linked elsewhere, a second
 * nearest-stacking thing here; linked here already is no refusal.
 */
export function linkRefusal(c: Reads, kinds: TreeKinds, { workspace, thing }: LinkArgs): void {
	const row = c.things.get({ thing });
	if (row === undefined) throw invalid("args", `things: no thing ${thing}`);
	mustBeLive(c, workspace);
	if (c.links.get({ workspace, thing }) !== undefined) return;
	// Being fixed is the thing's own, whether its kind is served now or not.
	if (row.fixed) {
		throw invalid("args", `things: ${thing} is fixed in its workspace`, {
			message: messages.message("fixedHereOnly"),
		});
	}
	const item = kinds.kind(row.kind);
	if (item.value.workspaces === "one" && row.linkCount > 0) {
		throw invalid("args", `things: a ${row.kind} is linked in one workspace only`);
	}
	oneHere(c, workspace, item.value);
}

/**
 * Throws why `thing` may not move from `from` to `workspace` (`TreeWrites.move`'s check): not linked at `from`, a fixed
 * thing (`fixedStays`), no live workspace, linked there already, a second nearest-stacking thing there.
 */
export function moveRefusal(c: Reads, kinds: TreeKinds, { workspace, from, thing }: MoveArgs): void {
	const row = c.things.get({ thing });
	if (row === undefined || c.links.get({ workspace: from, thing }) === undefined) {
		throw invalid("args", `things: ${thing} is not linked in ${from}`, {
			message: messages.message("notLinkedHere"),
		});
	}
	if (row.fixed) throw fixedStays(thing);
	mustBeLive(c, workspace);
	if (c.links.get({ workspace, thing }) !== undefined) {
		throw invalid("args", `things: ${thing} is linked in ${workspace} already`);
	}
	oneHere(c, workspace, kinds.kind(row.kind).value);
}

/**
 * Throws why `party` may not be put into `workspace` (`TreeWrites.putIn`'s check): everyone here and the agents are no
 * one to put in; the workspace is live; a group a workspace manages only at or below it (decision 162, `placeParty`).
 */
export function putPartyRefusal(
	c: Reads,
	{ workspace, party }: { readonly workspace: WorkspaceId; readonly party: Party },
) {
	if (party.kind === "everyone" || party.kind === "agents") {
		throw invalid("args", `things: ${party.kind} is no party one puts in`);
	}
	mustBeLive(c, workspace);
	placeParty(c, workspace, party);
}

/** The refusal of an unlink or a move of a fixed thing (target §8, "Things a workspace is made with"). */
function fixedStays(thing: ThingId): Error {
	return invalid("args", `things: ${thing} is fixed in its workspace`, { message: messages.message("fixedStays") });
}

/** The keys of the rows a move removes: put-ins, tick rows and invites naming a group outside its manager's subtree. */
type GroupUses = {
	readonly members: { readonly workspace: WorkspaceId; readonly partyKey: PartyKey }[];
	readonly ticks: {
		readonly workspace: WorkspaceId;
		readonly thing: ThingOrWorkspaceId;
		readonly partyKey: PartyKey;
		readonly tick: string;
		readonly sourceKey: SourceKey;
	}[];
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

const NO_USES: MovedUses = { members: 0, ticks: 0, invites: 0 };

/** The counts of the group uses `uses` names (what a move answers and its report shows). */
export function usesCount(uses: GroupUses): MovedUses {
	return { members: uses.members.length, ticks: uses.ticks.length, invites: uses.invites.length };
}

/** What a link asks for. */
type LinkArgs = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** What a move asks for. */
type MoveArgs = { readonly workspace: WorkspaceId; readonly from: WorkspaceId; readonly thing: ThingId };
