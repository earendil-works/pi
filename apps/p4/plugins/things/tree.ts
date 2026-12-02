// The tree as the store writes it, inside its transactions (data model F): things and their links, workspaces and their
// lines (a workspace's own row: its kind, name and maker beside its place, target §8), who is put in where, switches, a
// removal's first commit (`cut`) and a workspace's clear. Each write says what it touched (`Touched`: the workspaces
// read again whole, the things whose facts are patched by key, decision 176) and what it removed (`Changes.retired`:
// their `deleted` hooks run after the commit). A thing's link count is kept here, in the commit of every link and
// unlink (the store is its one writer). None checks a caller: server code.

import { and, eq, invalid, query, type TableItem, type Tx } from "@earendil-works/p4/v1";
import type { Touched } from "./access.ts";
import { type Cleanup, deleteTold } from "./cleanup.ts";
import {
	type Item,
	itemKey,
	type Party,
	partyKey,
	type Source,
	sourceKey,
	THINGS_PLUGIN,
	WORKSPACE_KIND,
} from "./contract.ts";
import type { KindInfo } from "./kind.ts";
import { MAKE_ANY } from "./makes.ts";
import { messages } from "./messages.ts";
import { placeParty } from "./placement.ts";
import {
	type Changes,
	Links,
	type Retired,
	Switches,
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
	kind(kind: string): TableItem<KindInfo>;
	/** The data of workspace kind `kind` (`undefined`: no plugin registers it now). */
	workspaceKind(kind: string): WorkspaceKindInfo | undefined;
};

/**
 * What a thing (or a workspace) is made as, once its `making` ran: its id, kind, and where.
 */
export type Made = {
	readonly thing: string;
	readonly kind: string;
	readonly name: string;
	readonly workspace: string;
	readonly by: Source;
	readonly without: Without | undefined;
	/** Its own default view, from `making`'s answer (`""`: none). */
	readonly view: string;
	/** A workspace's: whether things from above show at first, from `making`'s answer (its kind's when left out). */
	readonly showsThings?: boolean;
	/** The plugin of its kind: the source of what the make puts in. */
	readonly plugin: string;
};

/** A workspace's line as the tree's writes read it: its id, kind and path (the root first, itself last). */
type WorkspaceLine = { readonly workspace: string; readonly kind: string; readonly path: readonly string[] };

/** A workspace's line as a write finds it: live, missing, or cut off (a workspace above it removed). */
type LineFound =
	| { readonly kind: "live"; readonly line: WorkspaceLine }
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
	readonly #kinds: TreeKinds;
	readonly #grants: TickWrites;
	readonly #cleanup: Cleanup;

	constructor(t: Tables, kinds: TreeKinds, grants: TickWrites, cleanup: Cleanup) {
		this.#t = t;
		this.#kinds = kinds;
		this.#grants = grants;
		this.#cleanup = cleanup;
	}

	/** Pi, the root workspace, unless it exists: its line (workspace kind `things.pi`), by the plugin. */
	async ensurePi(tx: Tx): Promise<null> {
		if ((await this.root(tx)) !== undefined) return null;
		const by: Source = { kind: "plugin", plugin: THINGS_PLUGIN };
		const workspace = crypto.randomUUID();
		const shows = { showsThings: true, showsPeople: true };
		this.#putWorkspace(tx, { workspace, kind: Pi.name, name: "Pi", by, view: "" }, undefined, shows);
		return null;
	}

	/** Pi, the root workspace (none only before the store first opened). */
	async root(tx: Tx): Promise<string | undefined> {
		const roots = query(Workspaces).where((w) => eq(w.parent, ""));
		return (await tx.page(this.#t.workspaces, roots, 1)).items[0]?.workspace;
	}

	/**
	 * Thing `made` linked in its workspace: its row (link count 1), the link with the kind's default
	 * grants but those `without` names, every tick fitting its maker (decision 90).
	 */
	async make(tx: Tx, touched: Touched, made: Made): Promise<null> {
		const item = this.#kinds.kind(made.kind);
		await this.mustBeWorkspace(tx, made.workspace);
		await this.#oneHere(tx, made.workspace, item.value);
		this.#putThing(tx, made, 1);
		tx.put(this.#t.links, { workspace: made.workspace, thing: made.thing, of: made.kind });
		this.#grants.defaults(tx, {
			workspace: made.workspace,
			thing: made.thing,
			item,
			granted: item.value.defaultTicks,
			without: made.without,
		});
		this.#grants.giveMaker(tx, { workspace: made.workspace, thing: made.thing, info: item.value, by: made.by });
		touched.workspaces.add(made.workspace);
		return null;
	}

	/**
	 * Workspace `made` (of workspace kind `made.kind`, data `data`) under its parent `made.workspace`, which holds
	 * workspaces (not a leaf, its kind registered) and is one `data.madeIn` names: its line (its path the parent's and
	 * itself), its maker put in with every workspace tick that fits them (an agent maker: Link, Hide, Rename only) and
	 * `@make:*`, its named agent party put in when `data.agent` (the kind's plugin its source, so no maker's cleanup takes
	 * a session's agent out of it), and the kind's default ticks written at itself (item 88) but those `without` names.
	 */
	async makeWorkspace(tx: Tx, touched: Touched, made: Made, data: WorkspaceKindInfo): Promise<null> {
		// Pi is the root, made once by the store's first start (target §8), never under a parent.
		if (made.kind === Pi.name) throw invalid("args", "things: Pi is never made");
		const item = this.#kinds.kind(WORKSPACE_KIND);
		const above = await this.mustBeWorkspace(tx, made.workspace);
		const holds = this.#kinds.workspaceKind(above.kind);
		// A leaf holds no workspaces; one whose kind no plugin registers now may be a leaf, so it holds none either.
		if (holds === undefined || holds.leaf) {
			throw invalid("args", `things: ${made.workspace} holds no workspaces`, {
				message: messages.message("leafHoldsNoWorkspaces"),
			});
		}
		// `madeIn` names the parent's workspace kind (registered: checked above), else any that holds workspaces.
		if (data.madeIn !== undefined && !data.madeIn.includes(above.kind)) {
			throw invalid("args", `things: ${made.kind} is not made in ${above.kind}`, {
				message: messages.message("notMadeHere"),
			});
		}
		const workspace = made.thing;
		this.#putWorkspace(tx, { ...made, workspace }, above, {
			showsThings: made.showsThings ?? data.showsThings ?? true,
			showsPeople: data.showsPeople ?? true,
		});
		const maker = makerParty(made.by);
		if (maker !== undefined) {
			this.#member(tx, touched, workspace, maker, made.by);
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
			this.#member(tx, touched, workspace, { kind: "agent", session: workspace }, plugin);
		}
		const granted = data.defaultTicks ?? {};
		this.#grants.defaults(tx, { workspace, thing: workspace, item, granted, without: made.without });
		touched.workspaces.add(workspace);
		return null;
	}

	/**
	 * Cuts workspace `workspace`'s line (not Pi's) and keeps its removal due (`touched.cut`: its job starts with this
	 * commit): from this commit on its subtree gives nothing; the rest is `clear`ed in the background.
	 */
	async cut(tx: Tx, touched: Changes, workspace: string): Promise<null> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		if (line === undefined) return null;
		if (line.parent === "") throw invalid("args", "things: Pi is never removed");
		tx.delete(this.#t.workspaces, { workspace });
		touched.cut.push({ workspace, pathText: line.pathText, kind: line.kind });
		touched.workspaces.add(workspace);
		return null;
	}

	/**
	 * Clears workspace `workspace` (cut, or below a cut line): its own groups, its links (a thing linked nowhere else
	 * goes, with its `deleted` hooks; one linked elsewhere counts one link less), every grant, switch and member
	 * written there, the entries naming a leaf's agent elsewhere, and its line; its kind's `deleted` hook runs after the
	 * commit (`kind`: its workspace kind when its line was cut, else read from its line; none when neither, a clear
	 * repeated), and the kinds are told it is gone (`touched.cleared`: their job starts with this commit). Safe to repeat.
	 */
	async clear(tx: Tx, touched: Changes, workspace: string, kind: string | undefined): Promise<void> {
		const t = this.#t;
		// Reads first: Chord refuses a `get` on a table after a `deleteWhere` on it in the same transaction.
		const line = await tx.get(t.workspaces, { workspace });
		const ofKind = line?.kind ?? kind;
		const going = [];
		const staying = [];
		for await (const link of tx.rows(
			t.links,
			query(Links).where((l) => eq(l.workspace, workspace)),
		)) {
			if (await this.#linkedOnlyIn(tx, workspace, link.thing)) going.push(link.thing);
			else staying.push(link.thing);
		}
		for (const thing of staying) await this.#countLinks(tx, thing, -1);
		// Its own groups; the cleanup's last step counts what is written here as gone.
		await this.#cleanup.retireWorkspace(tx, touched, workspace);
		for (const thing of going) await this.removeThing(tx, touched, thing);
		tx.deleteWhere(t.links, (l) => eq(l.workspace, workspace));
		tx.deleteWhere(t.ticks, (g) => eq(g.workspace, workspace));
		tx.deleteWhere(t.switches, (w) => eq(w.workspace, workspace));
		tx.deleteWhere(t.workspaceMembers, (m) => eq(m.workspace, workspace));
		// Its invite links: nobody can be brought into it any more (index `by_workspace`).
		tx.deleteWhere(t.invites, (i) => eq(i.workspace, workspace));
		const agent = partyKey({ kind: "agent", session: workspace });
		// Its agent put in elsewhere goes too: who is present there changed.
		await deleteTold(
			tx,
			t.workspaceMembers,
			WorkspaceMembers,
			(m) => eq(m.partyKey, agent),
			touched.workspaces,
			"workspace",
		);
		await deleteTold(tx, t.ticks, TickRows, (g) => eq(g.partyKey, agent), touched.workspaces, "workspace");
		// What other workspaces wrote about it: switches on its agent elsewhere (index `by_item`).
		await deleteTold(tx, t.switches, Switches, (w) => eq(w.itemKey, agent), touched.workspaces, "workspace");
		tx.delete(t.workspaces, { workspace });
		if (ofKind !== undefined) touched.retired.push({ thing: workspace, kind: ofKind });
		touched.cleared.push(workspace);
		touched.workspaces.add(workspace);
	}

	/** The thing of `kind` that `by` made, if any (a plugin's one thing: index `by_maker`). */
	async one(tx: Tx, kind: string, by: Source): Promise<string | undefined> {
		const key = sourceKey(by);
		const mine = query(Things).where((r) => and(eq(r.madeByKey, key), eq(r.kind, kind)));
		return (await tx.page(this.#t.things, mine, 1)).items[0]?.thing;
	}

	/** `make`, unless `by` made a thing of `made.kind` meanwhile: answers the thing that stands. */
	async makeOne(tx: Tx, touched: Touched, made: Made): Promise<string> {
		const found = await this.one(tx, made.kind, made.by);
		if (found !== undefined) return found;
		await this.make(tx, touched, made);
		return made.thing;
	}

	/**
	 * Links `thing` into `workspace` with its kind's default ticks (once; a kind of `workspaces: "one"` once at all),
	 * but those `without` names (target §8). A workspace is placed by its parent, never linked.
	 */
	async link(
		tx: Tx,
		touched: Touched,
		{ workspace, thing, without }: { workspace: string; thing: string; without?: Without },
	): Promise<null> {
		// A workspace has no row here: it is placed by its parent, never linked.
		const row = await tx.get(this.#t.things, { thing });
		if (row === undefined) throw invalid("args", `things: no thing ${thing}`);
		const item = this.#kinds.kind(row.kind);
		await this.mustBeWorkspace(tx, workspace);
		if ((await tx.get(this.#t.links, { workspace, thing })) !== undefined) return null;
		if (item.value.workspaces === "one" && row.linkCount > 0) {
			throw invalid("args", `things: a ${row.kind} is linked in one workspace only`);
		}
		await this.#oneHere(tx, workspace, item.value);
		tx.put(this.#t.links, { workspace, thing, of: row.kind });
		this.#grants.defaults(tx, { workspace, thing, item, granted: item.value.defaultTicks, without });
		await this.#countLinks(tx, thing, 1);
		touched.workspaces.add(workspace);
		return null;
	}

	/**
	 * Unlinks `thing` and what `workspace` wrote for it; with its last link the thing goes. `expect` is what a person
	 * confirmed (target §8): `remove` on what is the thing's last link now is refused (`lastLink`); `delete` with another
	 * link only removes this one. Answers which happened (`removed` when nothing was linked there).
	 */
	async unlink(
		tx: Tx,
		touched: Changes,
		{ workspace, thing, expect }: { workspace: string; thing: string; expect?: "remove" | "delete" },
	): Promise<Unlinked> {
		const link = await tx.get(this.#t.links, { workspace, thing });
		if (link === undefined) return REMOVED;
		const last = await this.#linkedOnlyIn(tx, workspace, thing);
		if (last && expect === "remove") throw lastLink(thing);
		tx.deleteWhere(this.#t.ticks, (g) => and(eq(g.workspace, workspace), eq(g.thing, thing)));
		tx.delete(this.#t.links, { workspace, thing });
		touched.workspaces.add(workspace);
		if (!last) {
			await this.#countLinks(tx, thing, -1);
			return REMOVED;
		}
		await this.removeThing(tx, touched, thing);
		return DELETED;
	}

	/**
	 * Moves `thing` from `from`, where it is linked, to `workspace` in one write (target §8): the link at `from` goes with
	 * its tick rows, the thing is linked here with its kind's default ticks but those `without` names, its link count
	 * stays (it never passes through zero links: no `deleted` hook runs). Refused (`invalid`, nothing written): no link at
	 * `from` (a workspace among them: it is placed by its parent, never linked, so moving one is refused, decision 79),
	 * linked here already, a second nearest-stacking thing here.
	 */
	async move(
		tx: Tx,
		touched: Touched,
		{ workspace, from, thing, without }: { workspace: string; from: string; thing: string; without?: Without },
	): Promise<null> {
		const row = await tx.get(this.#t.things, { thing });
		if (row === undefined || (await tx.get(this.#t.links, { workspace: from, thing })) === undefined) {
			throw invalid("args", `things: ${thing} is not linked in ${from}`, {
				message: messages.message("notLinkedHere"),
			});
		}
		await this.mustBeWorkspace(tx, workspace);
		if ((await tx.get(this.#t.links, { workspace, thing })) !== undefined) {
			throw invalid("args", `things: ${thing} is linked in ${workspace} already`);
		}
		const item = this.#kinds.kind(row.kind);
		await this.#oneHere(tx, workspace, item.value);
		tx.deleteWhere(this.#t.ticks, (g) => and(eq(g.workspace, from), eq(g.thing, thing)));
		tx.delete(this.#t.links, { workspace: from, thing });
		tx.put(this.#t.links, { workspace, thing, of: row.kind });
		this.#grants.defaults(tx, { workspace, thing, item, granted: item.value.defaultTicks, without });
		touched.workspaces.add(from);
		touched.workspaces.add(workspace);
		return null;
	}

	/**
	 * Archives (`archived`) or restores workspace `thing`, right below `parent` (target §8): its own mark, written by
	 * `by` now; an unchanged mark writes nothing. Refused (`invalid`) unless `thing` is a workspace right below. Answers
	 * the mark after the write.
	 */
	async setArchived(
		tx: Tx,
		touched: Touched,
		{ parent, thing, archived, by }: { parent: string; thing: string; archived: boolean; by: Source },
	): Promise<{ archived: boolean }> {
		const line = await tx.get(this.#t.workspaces, { workspace: thing });
		if (line === undefined || line.parent !== parent || parent === "") {
			throw invalid("args", `things: ${thing} is not a workspace right below ${parent}`, {
				message: messages.message("notWorkspaceBelow"),
			});
		}
		if ((line.archivedBy !== null) === archived) return { archived };
		tx.update(
			this.#t.workspaces,
			{ workspace: thing },
			archived ? { archivedAt: Date.now(), archivedBy: by } : { archivedAt: 0, archivedBy: null },
		);
		touched.workspaces.add(thing);
		return { archived };
	}

	/**
	 * Removes `thing`: its links, grants and switches wherever written, its row; its `deleted` hooks run after the commit
	 * (`retired`: the store starts their job in it, `lifecycle.ts`). A thing is a source (a share, a bot): what it wrote,
	 * the groups it manages and the persons it made go with it, in this commit (the cleanup).
	 */
	async removeThing(tx: Tx, touched: Changes, thing: string): Promise<null> {
		const t = this.#t;
		const row = await tx.get(t.things, { thing });
		if (row === undefined) return null;
		const item = itemKey({ kind: "thing", thing });
		await deleteTold(tx, t.links, Links, (l) => eq(l.thing, thing), touched.workspaces, "workspace");
		await deleteTold(tx, t.ticks, TickRows, (g) => eq(g.thing, thing), touched.workspaces, "workspace");
		await deleteTold(tx, t.switches, Switches, (w) => eq(w.itemKey, item), touched.workspaces, "workspace");
		touched.retiring.things.add(thing);
		await this.#cleanup.deleteEverythingFrom(tx, touched, { kind: "thing", thing });
		tx.delete(t.things, { thing });
		const retired: Retired = { thing, kind: row.kind };
		touched.retired.push(retired);
		return null;
	}

	/**
	 * Renames `thing`: a thing (a fact patched by key, decision 176), or a workspace (its line's name: the workspace is
	 * read again).
	 */
	async rename(tx: Tx, touched: Touched, thing: string, name: string): Promise<null> {
		if ((await tx.get(this.#t.things, { thing })) !== undefined) {
			tx.update(this.#t.things, { thing }, { name });
			touched.facts.add(thing);
			return null;
		}
		if ((await tx.get(this.#t.workspaces, { workspace: thing })) === undefined) {
			throw invalid("args", `things: no thing ${thing}`);
		}
		tx.update(this.#t.workspaces, { workspace: thing }, { name });
		touched.workspaces.add(thing);
		return null;
	}

	/** Sets the view `thing` (a thing or a workspace) opens with (`""`: its kind's first); no access fact. */
	async setView(tx: Tx, thing: string, view: string): Promise<null> {
		if ((await tx.get(this.#t.things, { thing })) !== undefined) {
			tx.update(this.#t.things, { thing }, { view });
			return null;
		}
		if ((await tx.get(this.#t.workspaces, { workspace: thing })) === undefined) {
			throw invalid("args", `things: no thing ${thing}`);
		}
		tx.update(this.#t.workspaces, { workspace: thing }, { view });
		return null;
	}

	/** Sets or removes (`shown` left out) the switch for `item` in `workspace`. */
	async setSwitch(
		tx: Tx,
		touched: Touched,
		{ workspace, item, shown }: { workspace: string; item: Item; shown?: boolean },
	): Promise<null> {
		await this.mustBeWorkspace(tx, workspace);
		if (shown === undefined) tx.delete(this.#t.switches, { workspace, itemKey: itemKey(item) });
		else tx.put(this.#t.switches, { workspace, itemKey: itemKey(item), item, shown });
		touched.workspaces.add(workspace);
		return null;
	}

	/** Sets a workspace's defaults for things and people from above. */
	async setDefaults(
		tx: Tx,
		touched: Touched,
		{ workspace, showsThings, showsPeople }: { workspace: string; showsThings?: boolean; showsPeople?: boolean },
	): Promise<null> {
		await this.mustBeWorkspace(tx, workspace);
		tx.update(
			this.#t.workspaces,
			{ workspace },
			{
				...(showsThings === undefined ? {} : { showsThings }),
				...(showsPeople === undefined ? {} : { showsPeople }),
			},
		);
		touched.workspaces.add(workspace);
		return null;
	}

	/**
	 * Puts a person, a group or a session's agent into a workspace: a group a workspace manages only at or below it
	 * (decision 162, `placeParty`).
	 */
	async putParty(
		tx: Tx,
		touched: Touched,
		{ workspace, party, source }: { workspace: string; party: Party; source: Source },
	): Promise<null> {
		if (party.kind === "everyone" || party.kind === "agents") {
			throw invalid("args", `things: ${party.kind} is no party one puts in`);
		}
		await this.mustBeWorkspace(tx, workspace);
		await placeParty(tx, this.#t, workspace, party);
		this.#member(tx, touched, workspace, party, source);
		return null;
	}

	/** Takes `party`, put into `workspace`, out of it. */
	removeParty(tx: Tx, touched: Touched, { workspace, party }: { workspace: string; party: Party }): null {
		tx.delete(this.#t.workspaceMembers, { workspace, partyKey: partyKey(party) });
		touched.workspaces.add(workspace);
		return null;
	}

	/** Whether `party` has an entry of its own in `workspace` (put in there, by any source). */
	async isPutIn(tx: Tx, workspace: string, party: Party): Promise<boolean> {
		return (await tx.get(this.#t.workspaceMembers, { workspace, partyKey: partyKey(party) })) !== undefined;
	}

	/** Whether `workspace` and every workspace on its path exist (`mustBeWorkspace`'s test, answered). */
	async isLive(tx: Tx, workspace: string): Promise<boolean> {
		return (await this.#lineOf(tx, workspace)).kind === "live";
	}

	/**
	 * Workspace `workspace`'s line, as `tx` sees it; throws (`invalid`) unless it and every workspace on its path exist (a
	 * removal cuts a subtree's top line in its commit and sweeps the lines below it later, so a line alone is no live
	 * workspace).
	 */
	async mustBeWorkspace(tx: Tx, workspace: string): Promise<WorkspaceLine> {
		const found = await this.#lineOf(tx, workspace);
		switch (found.kind) {
			case "live":
				return found.line;
			case "missing":
				throw invalid("args", `things: no workspace ${workspace}`);
			case "cut":
				throw invalid("args", `things: no workspace ${workspace} (a workspace above it was removed)`);
		}
	}

	/** `workspace`'s line if it and every workspace on its path exist: one keyed read per workspace on the path. */
	async #lineOf(tx: Tx, workspace: string): Promise<LineFound> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		if (line === undefined) return MISSING;
		for (const at of line.path.slice(0, -1)) {
			if ((await tx.get(this.#t.workspaces, { workspace: at })) === undefined) return CUT;
		}
		return { kind: "live", line };
	}

	/**
	 * Refuses a second thing of nearest-stacking kind `info` linked in `workspace` (target §14, "One here"; decision 75):
	 * one keyed read of its links of that kind (index `by_kind`).
	 */
	async #oneHere(tx: Tx, workspace: string, info: KindInfo): Promise<void> {
		if (info.stacking !== "nearest") return;
		const here = query(Links).where((l) => and(eq(l.workspace, workspace), eq(l.of, info.name)));
		if ((await tx.page(this.#t.links, here, 1)).items.length === 0) return;
		throw invalid("args", `things: one ${info.name} here already`, { message: messages.message("oneHere") });
	}

	/** Whether `thing` is linked nowhere but in `workspace` (index `by_thing`, two rows): with that link it goes. */
	async #linkedOnlyIn(tx: Tx, workspace: string, thing: string): Promise<boolean> {
		const links = await tx.page(
			this.#t.links,
			query(Links).where((l) => eq(l.thing, thing)),
			2,
		);
		return links.items.every((other) => other.workspace === workspace);
	}

	/** Adds `delta` to `thing`'s link count (ERNDL-1248's lists read it; no answer does, so the index is told nothing). */
	async #countLinks(tx: Tx, thing: string, delta: 1 | -1): Promise<void> {
		const row = (await tx.get(this.#t.things, { thing }))!;
		tx.update(this.#t.things, { thing }, { linkCount: row.linkCount + delta });
	}

	/** Puts a new thing's row: link count `links`. */
	#putThing(
		tx: Tx,
		{ thing, kind, name, by, view }: Pick<Made, "thing" | "kind" | "name" | "by" | "view">,
		links: number,
	): void {
		tx.put(this.#t.things, {
			thing,
			kind,
			name,
			view,
			madeBy: by,
			madeByKey: sourceKey(by),
			madeAt: Date.now(),
			linkCount: links,
		});
	}

	/** Puts a new workspace's line under `parent` (`undefined`: the root), its path the parent's and itself. */
	#putWorkspace(
		tx: Tx,
		made: Pick<Made, "kind" | "name" | "by" | "view"> & { workspace: string },
		parent: WorkspaceLine | undefined,
		shows: { readonly showsThings: boolean; readonly showsPeople: boolean },
	): void {
		const path = [...(parent?.path ?? []), made.workspace];
		tx.put(this.#t.workspaces, {
			workspace: made.workspace,
			kind: made.kind,
			name: made.name,
			view: made.view,
			madeBy: made.by,
			madeByKey: sourceKey(made.by),
			madeAt: Date.now(),
			parent: parent?.workspace ?? "",
			...shows,
			path,
			pathText: pathTextOf(path),
			archivedAt: 0,
			archivedBy: null,
		});
	}

	/** Puts `party` into `workspace` (`source` did it). */
	#member(tx: Tx, touched: Touched, workspace: string, party: Party, source: Source): void {
		touched.workspaces.add(workspace);
		// A new line of the party's: where it may be present now (a presence view of it looks again, `access.ts`).
		touched.parties.add(partyKey(party));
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
export function lastLink(thing: string) {
	return invalid("args", `things: last_link: ${thing} has no other link now`, {
		message: messages.message("lastLink"),
	});
}

/** A path as text: each id followed by `/`, so a subtree's texts start with its root's (no id holds a `/`). */
function pathTextOf(path: readonly string[]): string {
	return path.map((id) => `${id}/`).join("");
}
