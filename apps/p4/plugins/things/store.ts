// The things store (`ThingsStore`): the only writer of the things plugin's tables (data model F: on disk only what
// people set), their named queries, every write, and the World (`world.ts`): the tables in memory (`caches.ts`) with
// the rules and views over them, which its object owns and hands admissions through `AccessHandles`. Every write is one
// transaction; one a rule allows is decided in its commit step (`tx.check`: the rules over the caches through the step,
// `access-rules.ts`), and the World follows every commit before the write answers, so a caller's next admission sees
// it. The World sees the kinds as the snapshot the store installs at each registry change; a check reads the registries
// now. Each kind's summary in use is judged synchronously (`summaries.ts`). Effects come after the commit: the
// `deleted` hooks and secret retirement for what it removed (`lifecycle.ts`), the sign-ins of the persons it removed
// (`sign-outs.ts`), a kind's one thing made again (`one.ts`). Pi and the machine owner's person are made at the first
// start. The writes themselves are the tree's (`tree.ts`), the tick rows' (`ticks.ts`), the people's (`people.ts`),
// the cleanup's (`cleanup.ts`), secret records' (`secret-records.ts`) and the make path's (`make.ts`); the tables are
// `tables.ts`'s.

import {
	and,
	type Context,
	type Ctx,
	eq,
	type FacetHost,
	type GroupId,
	inArray,
	invalid,
	type KindName,
	type ManagedByKey,
	type P4Principal,
	type PartyKey,
	type PersonId,
	prefix,
	query,
	type SourceKey,
	type StoreSelf,
	type TableItem,
	type ThingId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { checkValue, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ArchiveWrites } from "./archive.ts";
import { archivedRows } from "./archived-lists.ts";
import { openCaches } from "./caches.ts";
import { callerOfKey } from "./callers.ts";
import {
	type Checked,
	Checks,
	guarded,
	hereCheck,
	letInCheck,
	linkCheck,
	linkHereCheck,
	moveCheck,
	moveWorkspaceCheck,
	offerCheck,
	permitted,
} from "./checks.ts";
import { Cleanup } from "./cleanup.ts";
import {
	AccessHandles,
	type ArchivedOf,
	type KindHook,
	KindHooks,
	Selections,
	SignOuts,
	ThingInterfaces,
	ThingKinds,
	ThingMarks,
	ThingSecrets,
	ThingsStore,
	WorkspaceKinds,
	type WorldFacts,
} from "./contract.server.ts";
import { type Attention, asThing, asWorkspace, managedByOf, WORKSPACE_KIND } from "./contract.ts";
import { SYSTEM_CLOCK } from "./expiries.ts";
import type { OwnerHistories } from "./interface.ts";
import { InviteWrites, inviteRefusal, makeCheck, redeemerOf, refusedRedemption } from "./invites.ts";
import { incarnationOf, untilRegistrationChange } from "./jobs.ts";
import type { KindInfo } from "./kind.ts";
import { FormRecorder } from "./kind-forms.ts";
import { type DeleteOf, type RetireArgs, serveLifecycle } from "./lifecycle.ts";
import { type Kinds, kindsLookupOf } from "./lookup.ts";
import { type MakeStore, make } from "./make.ts";
import { catalogOf } from "./makes.ts";
import { modelOffered } from "./model-offered.ts";
import { moveLosses, reportedLosses } from "./move-report.ts";
import type { MoveReport } from "./moves.ts";
import { MarkWrites } from "./my-marks.ts";
import { OneSeeding } from "./one.ts";
import { type MadeAs, type MadeNow, PendingMakesRun } from "./pending-makes.ts";
import {
	addToGroupRefusal,
	GroupColumns,
	GroupMembers,
	Groups,
	openPeopleTables,
	PeopleWrites,
	PersonColumns,
	Persons,
} from "./people.ts";
import { readAll } from "./read-all.ts";
import { serveRemoval } from "./removal.ts";
import { RowFacts } from "./row-facts.ts";
import { refusedSecretWrite, SecretRecordWrites } from "./secret-records.ts";
import { serveSignOuts } from "./sign-outs.ts";
import { Summaries } from "./summaries.ts";
import type { SummaryDeclaration } from "./summary.ts";
import {
	ArchiveClock,
	type Changes,
	HomeMark,
	KindForms,
	Links,
	Marks,
	NOT_ARCHIVED,
	PendingSecrets,
	pathOf,
	type Retired,
	type Retiring,
	Secrets,
	SecretWriter,
	Switches,
	type Tables,
	ThingColumns,
	Things,
	TickRows,
	WorkspaceMembers,
	Workspaces,
} from "./tables.ts";
import { subtreeOf, ThingReferencesRegistry } from "./thing-references.ts";
import { type MakeTarget, TickWrites } from "./ticks.ts";
import {
	linkRefusal,
	liveBelowRefusal,
	moveRefusal,
	moveWorkspaceRefusal,
	putPartyRefusal,
	type TreeKinds,
	TreeWrites,
	usesCount,
} from "./tree.ts";
import { WORKSPACE_ITEM, type WorkspaceKindInfo } from "./workspace.ts";
import { World } from "./world.ts";

/** The key of the install's default app's one row (`@earendil-works/p4-things.home`). */
const HOME = "home";

/** Server code asking, as the rules name it (a report asked with no caller). */
const SERVER_CALLER = { kind: "server" } as const;

/** A move to where it is already takes nothing. */
const EMPTY_REPORT: MoveReport = {
	things: [],
	unseenThings: 0,
	parties: [],
	unseenParties: 0,
	groupUses: { members: 0, ticks: 0, invites: 0 },
	choices: [],
	archivedLeftOut: false,
};

/** Serves `ThingsStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(ThingsStore, (_params, self) => {
		const t = {
			things: self.table(Things),
			workspaces: self.table(Workspaces),
			links: self.table(Links),
			secrets: self.table(Secrets),
			pendingSecrets: self.table(PendingSecrets),
			secretWriter: self.table(SecretWriter),
			workspaceMembers: self.table(WorkspaceMembers),
			switches: self.table(Switches),
			ticks: self.table(TickRows),
			marks: self.table(Marks),
			kindForms: self.table(KindForms),
			archiveClock: self.table(ArchiveClock),
			home: self.table(HomeMark),
			...openPeopleTables(self),
		};
		const kinds = self.registry(ThingKinds);
		const hooks = self.registry(KindHooks);
		const workspaceKinds = self.registry(WorkspaceKinds);
		const interfaces = self.registry(ThingInterfaces);
		const signOutsRegistry = self.registry(SignOuts);
		// The machine's user names the owner's person at the first start.
		const runtime = self.registry(ServerRuntime);
		const q = namedQueries(self, t);
		const caches = openCaches(self, t);
		const people = new PeopleWrites(t);
		// The kinds as the World sees them: one snapshot, installed at each registry change (`kindsChanged`), so a
		// question of the World never mixes two generations of a kind.
		let installed: ReadonlyMap<KindName, TableItem<KindInfo>> | undefined;
		// The interfaces' owners installed with them: what a kind is listed as implementing follows its owner.
		let installedOwners: OwnerHistories | undefined;
		let lookup: Kinds | undefined;
		const kindTable = () => {
			installed ??= kinds.value;
			return installed;
		};
		const ownerTable = () => {
			installedOwners ??= interfaces.value;
			return installedOwners;
		};
		// An uninstalled kind's ticks as the store recorded them (`kind-forms.ts`), as adopted.
		const recordedTicks = (kind: KindName) => caches.forms.get({ kind })?.ticks;
		// The World reads a workspace's own tick rows as the `Workspace` contract's: its entry beside the kinds.
		const kindsNow = () => {
			lookup ??= kindsLookupOf(kindTable(), ownerTable())(recordedTicks);
			return lookup;
		};
		const kindItem = (kind: KindName): TableItem<KindInfo> | undefined =>
			kind === WORKSPACE_KIND ? WORKSPACE_ITEM : kindTable().get(kind);
		const kindOf = (kind: KindName): TableItem<KindInfo> => {
			const item = kindItem(kind);
			if (item === undefined) throw invalid("args", `things: no kind ${kind}`);
			return item;
		};
		const workspaceKind = (kind: KindName) => workspaceKinds.value.get(kind)?.value;
		const cleanup = new Cleanup(t);
		const secretRecords = new SecretRecordWrites(t, (thing) => pendingRun.makingThingKind(thing));
		const grants = new TickWrites(t, caches, kindItem, (name) =>
			makeTargetOf(kindTable(), workspaceKinds.value, interfaces.value, name),
		);
		const treeKinds: TreeKinds = { kind: kindOf, find: kindItem, workspaceKind };
		const tree = new TreeWrites(t, caches, treeKinds, grants, cleanup);
		// A make still to run `made` holds its subtree's archive back (set once the make jobs are declared, below).
		const archive = new ArchiveWrites(t, caches, (workspaces, things) => pendingRun.makingIn(workspaces, things));
		const invites = new InviteWrites(t, caches, tree, people);
		const marksRegistry = self.registry(ThingMarks);
		const selectionsRegistry = self.registry(Selections);
		const referencesRegistry = self.registry(ThingReferencesRegistry);
		const marks = new MarkWrites(t, caches, () => marksRegistry.value);
		// Each kind's summary in use, judged against the form recorded for the kind.
		const summaries = new Summaries(caches.forms);
		// Each kind as registered now, recorded where its row differs (one commit: the summary form followed and the
		// ticks).
		const forms = new FormRecorder(
			caches.forms,
			(kind) => summaries.followed(kind),
			(rows, ctx) =>
				self.tx(async (tx) => {
					for (const row of rows) tx.put(t.kindForms, row);
				}, ctx),
		);
		// Every registered kind's declared summary now, judged, and every registered kind recorded as it is now (the
		// views reading summaries resolve again if one in use changed). Answers the kinds whose summary in use changed.
		const notifySummaries = (ctx: Context): readonly KindName[] => {
			const declared = new Map<KindName, SummaryDeclaration>();
			for (const { value } of kinds.value.values())
				if (value.summary !== undefined) declared.set(value.name, value.summary);
			for (const { value } of workspaceKinds.value.values()) {
				if (value.summary !== undefined) declared.set(value.name, value.summary);
			}
			const changed = summaries.notify(declared, ctx);
			forms.record(kinds.value, new Set([...kinds.value.keys(), ...summaries.followedKinds()]), ctx);
			return changed;
		};
		// A kind's summary as its registry declares it now.
		const declaredKind = (name: KindName) => kinds.value.get(name)?.value ?? workspaceKinds.value.get(name)?.value;
		const facts = new RowFacts(
			t,
			caches,
			{
				levelOf: (name) =>
					kinds.value.has(name) ? "thing" : workspaceKinds.value.has(name) ? "workspace" : undefined,
				declared: (name) => declaredKind(name)?.summary,
			},
			summaries,
		);
		// A caller-checked write's check: the access rules over the caches through its step (`checks.ts`).
		const checks = new Checks(caches, {
			kinds: () => kinds.value,
			workspaceKinds: () => workspaceKinds.value,
			interfaces: () => interfaces.value,
			// A check runs in a write's commit, so once the store is live.
			context: () => live!,
		});
		// The World follows every commit that changed its caches, inside it (once `open` made it; the load is no
		// commit).
		self.subscribeCommit((commit) => world?.apply(commit));
		// Set by `open`, before the store goes live: its own members (writes, `answerOf`) run only once
		// live, so they read it set (`world!`); the handles other objects call may come before, so they ask
		// (`world?.`).
		let world: World | undefined;
		// Opened before the store goes live (its caches loaded): Pi and the owner's person exist from the first start
		// on, each made once (a start after the first writes nothing); the World works under the attempt's own context.
		// Closed with the attempt: its watchers attach to the next attempt's World.
		self.open(
			async (ctx) => {
				const catalog = () => catalogOf(kindTable(), workspaceKinds.value, ownerTable());
				world = new World(
					caches,
					{
						kinds: kindsNow,
						catalog,
						marks: () => marksRegistry.value,
						summaries,
						selections: () => selectionsRegistry.value,
						// At the store's turn: the caches and the World's memos are those of every earlier commit.
						archived: (source, started) =>
							self.tx(async (tx) => {
								started();
								return archivedRows(tx, t, world!.listReads(), source);
							}, ctx),
						clock: SYSTEM_CLOCK,
					},
					ctx,
				);
				await self.tx(async (tx) => {
					await people.ensureOwner(tx, runtime.value.machine.user);
					return tree.ensurePi(tx);
				}, ctx);
				return world;
			},
			(opened) => opened.close(),
		);
		// Only `open`, `attach` and `answer` reach admissions: writes and the World's other operations stay the
		// store's.
		self.contribute(AccessHandles, {
			get open() {
				return world?.open === true;
			},
			attach: async (workspace, caller, observer) => world?.attach(workspace, caller, observer),
			answer: async (workspace, thing, caller) => world?.answerNow(workspace, thing, caller),
			group: async (group, caller, observer) => world?.attachGroup(group, caller, observer),
			rows: async (source, observer) => world?.attachList(source, observer),
			agents: async (source, after, count) => world?.agents(source, after, count),
			value: async (source, observer) => world?.attachValue(source, observer),
			view: async (source, observer) => world?.attachView(source, observer),
			children: async (source, observer) => world?.attachChildren(source, observer),
			descendants: async (source, observer) => world?.attachDescendants(source, observer),
			onPath: async (workspace, asker, observer) => world?.attachOnPath(workspace, asker, observer),
			line: async (workspace, observer) => world?.attachLine(workspace, observer),
			// Asked only once the handle is open: the World exists then.
			pi: () => world!.pi,
			archived: async (source, observer) => world?.attachArchived(source, observer),
		});
		// The store's own context while it is live: what effects after a commit and a kind's one thing run under.
		let live: Ctx<P4Principal> | undefined;
		/**
		 * One write: its transaction under `ctx`, its check (when given) decided in its commit step, the World
		 * following the commit before the write answers; then its effects (the file's head).
		 */
		const write = async <R>(
			fn: (tx: Tx, changes: Changes) => Promise<R>,
			ctx: Context,
			checked?: Checked,
		): Promise<R> => {
			const retired: Retired[] = [];
			const signedOut: PersonId[] = [];
			const archivedUnder = new Set<WorkspaceId>();
			const cut = new Set<WorkspaceId>();
			const result = await self.tx(async (tx) => {
				if (checked !== undefined) checks.put(tx, checked);
				const retiring: Retiring = {
					sources: new Set(),
					things: new Set(),
					groups: new Set(),
					workspaces: new Set(),
				};
				const changes: Changes = {
					retired,
					signedOut,
					cut: [],
					cleared: [],
					archivedUnder,
					retiring,
				};
				const result = await fn(tx, changes);
				// The cleanup's last step, once all the write retires is known: the persons its sources made.
				await cleanup.settle(tx, changes);
				// What runs after the commit, started with it: the removed things' delete hooks, the removals of cut
				// workspaces, the tellings of cleared ones, the removed persons' sign-outs.
				for (const row of retired) lifecycle.retireIn(tx, row);
				for (const line of changes.cut) {
					removal.removeIn(tx, line);
					cut.add(line.workspace);
				}
				for (const workspace of changes.cleared) removal.goneIn(tx, workspace);
				if (signedOut.length > 0) signOuts.endIn(tx, signedOut);
				return result;
			}, ctx);
			// The archived lists the write changed, which no cache tells: asked now, after its commit.
			if (archivedUnder.size > 0) world?.archivedChanged(archivedUnder);
			// A removal's cut ends the `made` of the workspaces it took off their live path: told before it answers.
			if (cut.size > 0 && live !== undefined)
				await pendingRun.cut((workspace) => tree.isUnder(workspace, cut), live);
			// The `made` still pending for what the write removed: aborted, once for all of them.
			if (retired.length > 0 && live !== undefined) {
				// A removed thing's `made` may still run; a workspace's is ended by its cut.
				pendingRun.removed(new Set(retired.map((row) => row.thing as ThingId)), live);
			}
			return result;
		};
		// A job's finish runs on the live store (`live` set as it went live): the incarnation it chains with.
		const incarnation = () => incarnationOf(live!);
		const removal = serveRemoval(self, {
			below: async (workspace, ctx) => {
				let deepest: WorkspaceId | undefined;
				for (let at = workspace; ; ) {
					const child = (await q.workspaces.children.page({ parent: at }, 1, ctx)).items[0]?.workspace;
					if (child === undefined) return deepest;
					deepest = at = child;
				}
			},
			clear: async (workspace, kind, ctx) => {
				await write(async (tx, changes) => {
					await tree.clear(tx, changes, workspace, kind);
					return null;
				}, ctx);
			},
			hooks,
			workspaceGoneNames: () =>
				[...hooks.value].filter(([, { value }]) => value.workspaceGone !== undefined).map(([name]) => name),
			workspaceGoneOf: (kind) => hooks.value.get(kind)?.value.workspaceGone,
			incarnation,
		});
		const lifecycle = serveLifecycle(self, {
			hooks,
			deleteOf: (row) => deleteOf(hooks.value, row),
			retireThingSecrets: async (thing, ctx) => {
				const found = await q.secrets.ofThing.page({ thing }, 1, ctx);
				if (found.items.length === 0) return;
				const records = await ctx.get(ThingSecrets, {});
				await records.retire({ thing }, ctx);
			},
			incarnation,
		});
		const pendingRun = new PendingMakesRun(self, {
			// A workspace's make stands once its line is there; a thing's once its row is.
			live: (workspace) => tree.isLive(workspace),
			exists: async (tx, thing) =>
				(await tx.get(t.things, { thing: asThing(thing) })) !== undefined ||
				(await tx.get(t.workspaces, { workspace: asWorkspace(thing) })) !== undefined,
			madeNow: (make) => madeOf(kinds.value, workspaceKinds.value, hooks.value, make),
			changed: (make, ctx) => untilRegistrationChange(hooks, make.kind, ctx),
			retireIn: (tx, row) => lifecycle.retireIn(tx, row),
			// Under the store's own context: a cancelled make's request still leaves its cleanup due.
			retire: (row) => lifecycle.retire(row, live!),
			incarnation,
			// A job's finish runs on the live store (`live` set as it went live), under no context of its own.
			count: (name) => live!.telemetry.metrics?.counter(name).add(1),
		});
		const makeStore: MakeStore = {
			kinds: () => kinds.value,
			workspaceKinds: () => workspaceKinds.value,
			hooks: () => hooks.value,
			write: (fn, ctx, checked) => write(fn, ctx, checked),
			makes: async (workspace, caller) => world!.answerNow(workspace, workspace, caller)?.makes ?? [],
			offered: modelOffered(() => runtime.value.host),
			tree,
			pending: pendingRun,
		};
		const seeding = new OneSeeding({
			kinds: () => kinds.value,
			read: (fn, ctx) => self.tx(fn, ctx),
			make: makeStore,
		});
		const signOuts = serveSignOuts(self, { signOuts: signOutsRegistry, incarnation });
		self.onLive(async (ctx) => {
			live = ctx;
			world?.views.redeclaredFor(notifySummaries(ctx));
			await seeding.all(ctx);
		});
		// The kinds and the interfaces' owners now, installed as the World's snapshot; answers whether they changed
		// (the World then asked every view and resolved its views again).
		const installKinds = (): boolean => {
			const snapshot = kinds.value;
			const owners = interfaces.value;
			// The registries tell their value as the store goes live too: the snapshot in use changes nothing.
			if (snapshot === kindTable() && owners === ownerTable()) return false;
			installed = snapshot;
			installedOwners = owners;
			lookup = undefined;
			world?.kindsChanged();
			return true;
		};
		// A plugin loaded, reloaded or removed: the summaries judged, the new kinds installed (ticks read anew, every
		// view asked again, the World's views resolved again); a kind's one thing made (a delete waiting for the kind
		// wakes on the registries itself, in its job).
		self.on(kinds, async (_kinds, ctx) => {
			const summariesChanged = notifySummaries(ctx);
			if (!installKinds()) world?.views.redeclaredFor(summariesChanged);
			if (live !== undefined) await seeding.all(live);
		});
		// An interface's owner registered, gone or replaced: what each kind is listed as implementing (answers, the
		// interfaces' Make offers) follows it, installed as the kinds are.
		self.on(interfaces, () => {
			installKinds();
		});
		// A mark declared or gone: the views naming marks resolve again.
		self.on(marksRegistry, () => world?.views.redeclared());
		self.on(selectionsRegistry, () => world?.selectionsChanged());
		// A workspace kind registered or gone: its summary judged, the World's catalog follows it (and resolves its
		// views again).
		self.on(workspaceKinds, (_kinds, ctx) => {
			const summariesChanged = notifySummaries(ctx);
			world?.catalogChanged(summariesChanged);
		});
		return {
			...q,
			make: (args, ctx) => make(makeStore, { ...args, makes: "thing" }, ctx),
			makeWorkspace: (args, ctx) => make(makeStore, { ...args, makes: "workspace" }, ctx),
			link: ({ caller, ...args }, ctx) =>
				write(
					(tx) => tree.link(tx, args),
					ctx,
					guarded(
						caller,
						(c) => linkCheck(args, c),
						(asks) => linkRefusal(asks.reads, treeKinds, args),
					),
				),
			unlink: (args, ctx) => write((tx, changes) => tree.unlink(tx, changes, args), ctx),
			move: ({ caller, ...args }, ctx) =>
				write(
					(tx) => tree.move(tx, args),
					ctx,
					guarded(
						caller,
						(c) => moveCheck(args, c),
						(asks) => moveRefusal(asks.reads, treeKinds, args),
					),
				),
			setArchived: ({ caller, archived, ...args }, ctx) => {
				const permission = permitted(caller, (c) => linkHereCheck(args.parent, c));
				const check = (tx: Tx) => (checked: Checked) => checks.put(tx, checked);
				return write(
					(tx, changes) =>
						archived
							? archive.archive(tx, args, permission, check(tx), changes)
							: archive.restore(tx, args, permission, check(tx), changes),
					ctx,
				);
			},
			moveWorkspace: ({ caller, ...args }, ctx) =>
				write(async (tx) => {
					// Read at its turn, decided by its check at the commit step (Link at both ends, then the structure over
					// the caches through the step and what the reads found), as an archive is.
					const found = await tree.moving(tx, args);
					checks.put(
						tx,
						guarded(
							caller,
							(c) => moveWorkspaceCheck(args, c),
							(asks) => moveWorkspaceRefusal(asks.reads, workspaceKind, args, found),
						),
					);
					return tree.moveWorkspace(tx, args, found);
				}, ctx),
			moveReport: async ({ caller, ...args }, ctx) => {
				const read = await self.tx(async (tx) => {
					const found = await tree.moving(tx, args);
					// Decided as the move's check decides at its turn (the transaction holds the store's line): the
					// permission first, then the structure, so a report reveals nothing the move wouldn't.
					const reads = world!.listReads();
					const permission = permitted(caller, (c) => moveWorkspaceCheck(args, c));
					if (permission !== undefined && !permission.allowed(reads.rules)) throw permission.refusal();
					moveWorkspaceRefusal(caches, workspaceKind, args, found);
					if (found.kind !== "move") return undefined;
					const losses = moveLosses(reads, args);
					const asker = caller ?? SERVER_CALLER;
					const reported = reportedLosses(reads, args.parent, asker, losses, usesCount(found.uses));
					// The subtree the contributions read, taken at this turn: one snapshot, whatever moves while they read.
					const under = subtreeOf(caches, args.workspace);
					return { losses, reported, under, archived: await tree.archivedBelow(tx, found.from) };
				}, ctx);
				if (read === undefined) return EMPTY_REPORT;
				// The stored choices, from each plugin that keeps them, in the subtree taken at the report's turn. A failed
				// read fails the report: one without a plugin's choices is not the report a person confirms.
				const counts = await Promise.all(
					referencesRegistry.value.map((references) => references.references(read.losses.things, read.under, ctx)),
				);
				return { ...read.reported, choices: counts.flat(), archivedLeftOut: read.archived };
			},
			archivedOf: ({ workspaces }, ctx) => archivedOf(q, workspaces, ctx),
			hasWorkspaceOfKind: ({ kind }, ctx) => hasWorkspaceOfKind(q, kind, ctx),
			madeByPersonOrAgent: (_args, ctx) => madeByPersonOrAgent(q, ctx),
			madePending: pendingRun.madePending(self),
			rename: ({ thing, name }, ctx) => write((tx) => tree.rename(tx, thing, name), ctx),
			setView: ({ thing, view }, ctx) => write((tx) => tree.setView(tx, thing, view), ctx),
			renameWorkspace: ({ parent, workspace, name }, ctx) =>
				write((tx) => tree.renameWorkspace(tx, workspace, name), ctx, {
					structure: (asks) => liveBelowRefusal(asks.reads, parent, workspace),
				}),
			setWorkspaceView: ({ parent, workspace, view }, ctx) =>
				write((tx) => tree.setWorkspaceView(tx, workspace, view), ctx, {
					structure: (asks) => liveBelowRefusal(asks.reads, parent, workspace),
				}),
			removeWorkspace: async ({ workspace, parent }, ctx) => {
				await write((tx, changes) => tree.cut(tx, changes, workspace, parent), ctx);
				return null;
			},
			setSwitch: (args, ctx) => write((tx) => tree.setSwitch(tx, args), ctx),
			setDefaults: (args, ctx) => write((tx) => tree.setDefaults(tx, args), ctx),
			setDefaultApp: ({ app }, ctx) =>
				write(async (tx) => {
					tx.put(t.home, { mark: HOME, app });
					return null;
				}, ctx),
			offerDefaultApp: ({ app }, ctx) =>
				write(async (tx) => {
					if ((await tx.get(t.home, { mark: HOME })) === undefined) tx.put(t.home, { mark: HOME, app });
					return null;
				}, ctx),
			setTicks: ({ source, ticks: rows }, ctx) => write((tx) => grants.setTicks(tx, source, rows), ctx),
			setTick: ({ caller, ...args }, ctx) =>
				write(
					(tx) => grants.setTick(tx, args, grants.cellOf(caches, args)),
					ctx,
					// A workspace's own cell is given by Manage ticks there (the method's tick): nothing to see first.
					guarded(
						args.thing === args.workspace ? undefined : caller,
						() => hereCheck(args),
						(asks) => {
							const cell = grants.cellOf(asks.reads, args);
							if (cell.kind === "refused") throw cell.error;
						},
					),
				),
			putParty: ({ caller, ...args }, ctx) =>
				write(
					async (tx) => tree.putIn(tx, args),
					ctx,
					guarded(
						caller,
						(c) => offerCheck({ workspace: args.workspace, caller: c, party: args.party }),
						(asks) => putPartyRefusal(asks.reads, args),
					),
				),
			removeParty: (args, ctx) => write(async (tx) => tree.removeParty(tx, args), ctx),
			createPerson: (args, ctx) => write((tx) => people.createPerson(tx, args), ctx),
			renamePerson: (args, ctx) => write((tx) => people.renamePerson(tx, args), ctx),
			makeGroup: (args, ctx) => write((tx) => people.makeGroup(tx, args), ctx),
			makeWorkspaceGroup: ({ workspace, name, source }, ctx) =>
				write(async (tx) => {
					tree.mustBeWorkspace(workspace);
					const group = await people.makeGroup(tx, {
						name,
						managedBy: { kind: "workspace", workspace },
						outside: false,
					});
					tree.putParty(tx, { workspace, party: { kind: "group", group }, source });
					return group;
				}, ctx),
			addToGroup: ({ caller, ...args }, ctx) =>
				write(
					async (tx) => people.addToGroup(tx, args),
					ctx,
					guarded(
						caller,
						(c) => offerCheck({ caller: c, party: { kind: "person", person: args.person } }),
						(asks) => addToGroupRefusal(asks.reads, args),
					),
				),
			createInvite: ({ caller, ...args }, ctx) =>
				write(
					(tx) => invites.create(tx, args),
					ctx,
					guarded(
						caller,
						(c) => makeCheck(args.group, c),
						(asks) => inviteRefusal(asks.reads, args),
					),
				),
			putGuestsBack: ({ workspace, source }, ctx) =>
				write(async (tx) => invites.putGuestsBack(tx, workspace, source), ctx),
			redeemInvite: ({ link, person, name }, ctx) =>
				write(
					(tx) => invites.redeem(tx, link, redeemerOf(person, name), (checked) => checks.put(tx, checked)),
					ctx,
				).catch(refusedRedemption),
			spendInvite: ({ link, person }, ctx) => write((tx) => invites.spend(tx, link, person), ctx),
			setProviderGroups: (args, ctx) => write((tx) => people.setProviderGroups(tx, args), ctx),
			removeFromGroup: (args, ctx) => write((tx) => people.removeFromGroup(tx, args), ctx),
			removeMember: (args, ctx) => write((tx) => people.removeMember(tx, args), ctx),
			machineOwner: async (_args, ctx) => {
				const marked = (await t.owner.get({ mark: "owner" }, ctx))?.person;
				const [owner] = marked === undefined ? [] : (await q.persons.one.page({ person: marked }, 1, ctx)).items;
				if (owner === undefined) throw invalid("args", "things: the machine's owner is gone");
				return { person: owner.person, name: owner.name };
			},
			deleteEverythingFrom: ({ source }, ctx) =>
				write((tx, changes) => cleanup.deleteEverythingFrom(tx, changes, source), ctx),
			answerOf: async ({ workspace, thing, callerKey }) =>
				world!.answerNow(workspace, thing, callerOfKey(callerKey)) ?? null,
			setFacts: async (args, ctx) => {
				// A summary is written at its kind's summary in use: the one its registry declares now (none included),
				// judged first when a plugin's start publishes before the store's registry handler ran (a record it
				// starts is queued ahead of this write). A write of other facts judges nothing.
				const declared = declaredKind(args.kind)?.summary;
				if (args.summary !== undefined && declared !== summaries.of(args.kind)) {
					if (summaries.judge(args.kind, declared, live!)) world?.views.redeclaredFor([args.kind]);
					forms.record(kinds.value, [args.kind], live!);
				}
				return write((tx) => facts.set(tx, args, declared), ctx);
			},
			factsOf: async ({ rows }, ctx) => {
				const found: WorldFacts[] = [];
				for (const row of rows) {
					// The World's cached lines: live rows only, so an archived or gone one is none.
					const line =
						caches.workspaces.get({ workspace: asWorkspace(row) }) ?? caches.things.get({ thing: asThing(row) });
					if (line === undefined) continue;
					const { touchedAt, attention } = line;
					// The column holds only what `setFacts` wrote: one of `ATTENTION` (the wire checked it).
					found.push({
						row,
						touchedAt,
						attention: attention as Attention,
						summary: summaries.summaryOf(line, ctx),
					});
				}
				return found;
			},
			// Pi is made as the store opens (`ensurePi`), before it serves anything, and is never removed.
			pi: async (_args, ctx) => (await self.tx((tx) => tree.root(tx), ctx))!,
			setMark: ({ person, workspace, ...args }, ctx) => {
				// The declaration the set is staged from: its check refuses it if another is declared by its turn.
				const declared = marks.declared(args.mark);
				return write(async (tx) => marks.set(tx, { person, ...args }, declared), ctx, {
					permission: letInCheck(workspace, args.row, { kind: "person", person }),
					structure: (asks) => marks.refusal(asks.reads, { person, ...args }, declared),
				});
			},
			beginSecretWrites: ({ writer }, ctx) => self.tx((tx) => secretRecords.beginWrites(tx, writer), ctx),
			checkSecretOwner: ({ thing }, ctx) => self.tx((tx) => secretRecords.checkOwner(tx, thing), ctx),
			reserveSecret: (args, ctx) => self.tx((tx) => secretRecords.reserve(tx, args), ctx).catch(refusedSecretWrite),
			commitSecret: (args, ctx) => self.tx((tx) => secretRecords.commit(tx, args), ctx).catch(refusedSecretWrite),
			claimPendingSecret: ({ writer }, ctx) => self.tx((tx) => secretRecords.claimPending(tx, writer), ctx),
			settlePendingSecret: (args, ctx) => self.tx((tx) => secretRecords.settlePending(tx, args), ctx),
			cancelPendingSecret: (args, ctx) => self.tx((tx) => secretRecords.cancelPending(tx, args), ctx),
			secretIsBound: (args, ctx) => self.tx((tx) => secretRecords.isBound(tx, args), ctx),
			removeSecret: ({ tokenHash, thing }, ctx) => self.tx((tx) => secretRecords.remove(tx, tokenHash, thing), ctx),
		};
	});
}

/**
 * Whether each of `workspaces` is archived now (target §8): its line on disk taken by an archive (a live line's
 * ancestors are live, so none is archived from above). Two keyed reads (the lines, then the ancestors they name),
 * never the World; ids of no workspace are left out, and so are those below a removed workspace (`standing`).
 */
async function archivedOf(
	q: ReturnType<typeof namedQueries>,
	workspaces: readonly WorkspaceId[],
	ctx: Context,
): Promise<ArchivedOf[]> {
	const lines = await readAll(q.workspaces.ofIds, { workspaces: [...new Set(workspaces)] }, ctx);
	return (await standing(q, lines, ctx)).map(({ workspace, archivedAt }) => ({
		workspace,
		archived: archivedAt !== NOT_ARCHIVED,
	}));
}

/**
 * The lines of `lines` that stand: every ancestor on their paths still has its line (a removal cuts a subtree's top
 * line at once and sweeps the lines below later: a line whose ancestor is gone is no workspace any more). One keyed
 * read of the ancestors not among `lines`, none when there are none.
 */
async function standing<Line extends { readonly workspace: WorkspaceId; readonly path: readonly WorkspaceId[] }>(
	q: ReturnType<typeof namedQueries>,
	lines: readonly Line[],
	ctx: Context,
): Promise<Line[]> {
	const found = new Set(lines.map(({ workspace }) => workspace));
	const ancestors = new Set<WorkspaceId>();
	for (const { path } of lines) for (const at of path.slice(0, -1)) if (!found.has(at)) ancestors.add(at);
	if (ancestors.size > 0) {
		for (const { workspace } of await readAll(q.workspaces.ofIds, { workspaces: [...ancestors] }, ctx)) {
			found.add(workspace);
		}
	}
	return lines.filter(({ path }) => path.slice(0, -1).every((at) => found.has(at)));
}

/** How many of a kind's lines `hasWorkspaceOfKind` reads at a time. */
const KIND_PAGE = 100;

/**
 * Whether a workspace of workspace kind `kind` exists, live or archived, not removed (target §8): the kind's lines in
 * their index's order (`by_name`, led by the kind), a page at a time, each page's ancestors read by key (`standing`);
 * it stops at the first page with a line that stands. A Pi's lines of one kind under removed workspaces are few, so
 * this is one page and one read of its ancestors.
 */
async function hasWorkspaceOfKind(q: ReturnType<typeof namedQueries>, kind: KindName, ctx: Context): Promise<boolean> {
	let after: string | undefined;
	do {
		const page = await q.workspaces.ofKind.page({ kind }, KIND_PAGE, ctx, after === undefined ? {} : { after });
		if ((await standing(q, page.items, ctx)).length > 0) return true;
		after = page.next;
	} while (after !== undefined);
	return false;
}

/** The beginnings of the maker keys (`sourceKey`) of a person's and a session's agent's makes. */
const PERSON_OR_AGENT = ["person/", "agent/"] as const;

/**
 * Whether a person or a session's agent made a thing or a workspace still there (`Things.madeByPersonOrAgent`): one
 * row of each maker index per beginning of a maker key, so its cost does not grow with the Pi.
 */
async function madeByPersonOrAgent(q: ReturnType<typeof namedQueries>, ctx: Context): Promise<boolean> {
	for (const start of PERSON_OR_AGENT) {
		if ((await q.things.ofMakers.page({ start }, 1, ctx)).items.length > 0) return true;
		if ((await q.workspaces.ofMakers.page({ start }, 1, ctx)).items.length > 0) return true;
	}
	return false;
}

/**
 * Whether the `made` hook of what a pending make makes can run now (target §4, §8): `absent` while no plugin registers
 * its kind (its hooks); for a thing, `unfit` while the code registered can't read the stored input (its `input` refuses
 * it: an upgrade that changed it), so a pending make waits for code that can instead of handing it a value its types
 * don't describe. A workspace's make stores no input: its kind registered is all it waits for.
 */
function madeOf(
	kinds: ReadonlyMap<KindName, TableItem<KindInfo>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
	hooks: ReadonlyMap<KindName, TableItem<KindHook>>,
	make: { readonly kind: KindName; readonly made: MadeAs },
): MadeNow {
	const own = hooks.get(make.kind)?.value;
	if (own === undefined) return ABSENT;
	switch (make.made.of) {
		case "workspace":
			return workspaceKinds.has(make.kind) ? { kind: "ready", made: own.made } : ABSENT;
		case "thing": {
			const schema = kinds.get(make.kind)?.value.input;
			if (schema === undefined) return ABSENT;
			const reason = checkValue(schema, make.made.input);
			if (reason !== undefined) return { kind: "unfit", reason };
			return { kind: "ready", made: own.made };
		}
	}
}

/** No `made` hook registered for a pending make (see `madeOf`). */
const ABSENT: MadeNow = { kind: "absent" };

/**
 * What clears removed `row` as registered now: its kind's `deleted` hook, or none; a wait while no plugin registers its
 * kind. Looked up at each call, never kept across an await (Chord §17: a contribution may end meanwhile).
 */
function deleteOf(hooks: ReadonlyMap<KindName, TableItem<KindHook>>, { kind }: RetireArgs): DeleteOf {
	const own = hooks.get(kind)?.value;
	if (own === undefined) return WAIT;
	return own.deleted === undefined ? NONE : { kind: "hook", deleted: own.deleted };
}

/** A kind without a hook, and one waiting for its kind (`DeleteOf`). */
const NONE: DeleteOf = { kind: "none" };
const WAIT: DeleteOf = { kind: "wait" };

/**
 * Whom Make tick `@make:<name>` names (a thing kind, a workspace kind, or an interface: one name space), as the tick
 * writes check it: a kind's `makers`, or an interface (every kind of it, each capped by its own); `undefined` for a
 * name nobody registers now.
 */
function makeTargetOf(
	kinds: ReadonlyMap<KindName, TableItem<KindInfo>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
	interfaces: ReadonlyMap<KindName, unknown>,
	name: KindName,
): MakeTarget | undefined {
	const kind = kinds.get(name)?.value ?? workspaceKinds.get(name)?.value;
	if (kind !== undefined) return { kind: "makers", makers: kind.makers };
	// An interface its owner registers, or one a registered kind implements (its owner not installed: a tick write,
	// rare).
	const implemented = interfaces.has(name) || [...kinds.values()].some(({ value }) => value.interface?.name === name);
	return implemented ? INTERFACE_TARGET : undefined;
}

/** An interface's Make tick's target (see `makeTargetOf`). */
const INTERFACE_TARGET: MakeTarget = { kind: "interface" };

/** Every named query of the store, each with the index its condition and order search. */
function namedQueries(self: StoreSelf<P4Principal>, t: Tables) {
	return {
		things: self.queries(
			t.things,
			{
				map: ({ thing, kind, name, view, madeBy, madeAt, linkCount }) => ({
					thing,
					kind,
					name,
					view,
					madeBy,
					madeAt,
					linkCount,
				}),
			},
			{
				// The key.
				one: ({ thing }: { thing: ThingId }) => query(Things).where((r) => eq(r.thing, thing)),
				// The key, IN: the things of a list (their kinds and names).
				ofIds: ({ things }: { things: ThingId[] }) => query(Things).where((r) => inArray(r.thing, things)),
				// Index `by_maker`: what a source made of a kind (a one thing: `OneThing`).
				ofMaker: ({ sourceKey, kind }: { sourceKey: SourceKey; kind: KindName }) =>
					query(Things).where((r) => and(eq(r.madeByKey, sourceKey), eq(r.kind, kind))),
				// Index `by_maker`: what the makers whose keys begin with `start` made (`Things.madeByPersonOrAgent`).
				ofMakers: ({ start }: { start: string }) =>
					query(Things)
						.where((r) => prefix(r.madeByKey, start))
						.orderBy((r) => r.madeByKey, "asc")
						.orderBy((r) => r.kind, "asc"),
			},
		),
		workspaces: self.queries(
			t.workspaces,
			{
				// A workspace's own line: its kind and name are its own (a workspace is no thing).
				map: ({ workspace, kind, name, view, parent, showsThings, showsPeople, pathText, archivedAt }) => ({
					workspace,
					kind,
					name,
					view,
					parent,
					showsThings,
					showsPeople,
					path: pathOf(pathText),
					pathText,
					archivedAt,
				}),
			},
			{
				// The key.
				one: ({ workspace }: { workspace: WorkspaceId }) =>
					query(Workspaces).where((w) => eq(w.workspace, workspace)),
				// The key, IN: the lines of a set of workspaces (`Things.archivedOf`'s, and their paths' ancestors).
				ofIds: ({ workspaces }: { workspaces: WorkspaceId[] }) =>
					query(Workspaces).where((w) => inArray(w.workspace, workspaces)),
				// Index `children`: `parent` fixed, in the order of the key.
				children: ({ parent }: { parent: WorkspaceId }) =>
					query(Workspaces)
						.where((w) => eq(w.parent, parent))
						.orderBy((w) => w.workspace, "asc"),
				// Index `by_maker`: the lines made by the makers whose keys begin with `start` (`Things.madeByPersonOrAgent`).
				ofMakers: ({ start }: { start: string }) =>
					query(Workspaces)
						.where((w) => prefix(w.madeByKey, start))
						.orderBy((w) => w.madeByKey, "asc"),
				// Index `by_name`: a kind's lines, live and archived, by folded name (`Things.hasWorkspaceOfKind`).
				ofKind: ({ kind }: { kind: KindName }) =>
					query(Workspaces)
						.where((w) => eq(w.kind, kind))
						.orderBy((w) => w.sort, "asc"),
			},
		),
		links: self.queries(
			t.links,
			{
				// The joined set is `ThingColumns` (the thing's facts that decide no access, decision 176): a link's
				// thing exists.
				map: ({ workspace, thing, kind }, partner) => ({
					workspace,
					thing,
					kind,
					name: partner.name as string,
					linkCount: partner.linkCount as number,
				}),
			},
			{
				// The key: whether a thing is linked in a workspace.
				one: ({ workspace, thing }: { workspace: WorkspaceId; thing: ThingId }) =>
					query(Links)
						.where((l) => and(eq(l.workspace, workspace), eq(l.thing, thing)))
						.join(ThingColumns, (l) => ({ thing: l.thing })),
				// The key's prefix; each joined with its thing by key.
				here: ({ workspace }: { workspace: WorkspaceId }) =>
					query(Links)
						.where((l) => eq(l.workspace, workspace))
						.join(ThingColumns, (l) => ({ thing: l.thing })),
				// Index `by_thing`: where a thing is linked.
				where: ({ thing }: { thing: ThingId }) =>
					query(Links)
						.where((l) => eq(l.thing, thing))
						.join(ThingColumns, (l) => ({ thing: l.thing })),
			},
		),
		secrets: self.queries(
			t.secrets,
			{ map: ({ tokenHash, thing, vault, reference }) => ({ tokenHash, thing, vault, reference }) },
			{
				one: ({ tokenHash, thing }: { tokenHash: string; thing: ThingId }) =>
					query(Secrets).where((row) => and(eq(row.tokenHash, tokenHash), eq(row.thing, thing))),
				ofThing: ({ thing }: { thing: ThingId }) =>
					query(Secrets)
						.where((row) => eq(row.thing, thing))
						.orderBy((row) => row.tokenHash, "asc"),
			},
		),
		workspaceMembers: self.queries(
			t.workspaceMembers,
			{ map: ({ workspace, party, source }) => ({ workspace, party, source }) },
			{
				// The key's prefix.
				here: ({ workspace }: { workspace: WorkspaceId }) =>
					query(WorkspaceMembers).where((m) => eq(m.workspace, workspace)),
				// Index `archived_party`, in its order: where a party is put in, the live rows first.
				where: ({ partyKey }: { partyKey: PartyKey }) =>
					query(WorkspaceMembers)
						.where((m) => eq(m.partyKey, partyKey))
						.orderBy((m) => m.archivedAt, "asc"),
			},
		),
		switches: self.queries(
			t.switches,
			{ map: ({ workspace, item, shown }) => ({ workspace, item, shown }) },
			{
				// The key's prefix.
				here: ({ workspace }: { workspace: WorkspaceId }) =>
					query(Switches).where((w) => eq(w.workspace, workspace)),
			},
		),
		ticks: self.queries(
			t.ticks,
			{
				map: ({ workspace, thing, kind, party, source, tick, gives, version }) => ({
					workspace,
					thing,
					kind,
					version,
					party,
					source,
					tick,
					gives,
				}),
			},
			{
				// The key's prefix: the rows written here, on things and on the workspace itself (item 88).
				here: ({ workspace }: { workspace: WorkspaceId }) =>
					query(TickRows).where((g) => eq(g.workspace, workspace)),
			},
		),
		persons: self.queries(
			t.persons,
			{ map: ({ person, name, owner, madeBy }) => ({ person, name, owner: owner === 1, madeBy }) },
			{
				// The key.
				one: ({ person }: { person: PersonId }) => query(Persons).where((p) => eq(p.person, person)),
				// Index `by_owner`: the persons with the owner flag.
				owners: (_args: Record<never, never>) => query(Persons).where((p) => eq(p.owner, 1)),
				// The key's order, whole: every person (the owner's picker, things-decisions 178).
				all: (_args: Record<never, never>) => query(Persons),
			},
		),
		personNames: self.queries(
			t.persons,
			{ map: ({ person, name }) => ({ person, name }), reads: ["person", "name"] },
			{
				// The key, IN: the persons of a list in one read (`People`: the notes' authors' names).
				ofIds: ({ persons }: { persons: PersonId[] }) => query(Persons).where((p) => inArray(p.person, persons)),
			},
		),
		groups: self.queries(
			t.groups,
			{ map: ({ group, name, managedBy, outside }) => ({ group, name, managedBy, outside }) },
			{
				// The key.
				one: ({ group }: { group: GroupId }) => query(Groups).where((g) => eq(g.group, group)),
				// The key, IN: the groups of a list.
				ofIds: ({ groups }: { groups: GroupId[] }) => query(Groups).where((g) => inArray(g.group, groups)),
				// The key's order, whole: every group (the owner's picker, things-decisions 178).
				all: (_args: Record<never, never>) => query(Groups),
			},
		),
		groupMembersNamed: self.queries(
			t.groupMembers,
			{
				// What `Group.members` shows, as is (the joined set is `PersonColumns`: its `name` is a string).
				map: ({ person, source }, partner) => ({ person, name: partner.name as string, source }),
			},
			{
				// The key's prefix, in its order (person, then source); each joined with its person by key.
				ofGroup: ({ group }: { group: GroupId }) =>
					query(GroupMembers)
						.where((m) => eq(m.group, group))
						.join(PersonColumns, (m) => ({ person: m.person })),
			},
		),
		personGroups: self.queries(
			t.groupMembers,
			{
				// What `Person.groups` shows (the joined set is `GroupColumns`: its `name` and `managedByKey` are strings).
				map: ({ group, source }, partner) => ({
					group,
					name: partner.name as string,
					managedBy: managedByOf(partner.managedByKey as ManagedByKey),
					source,
				}),
			},
			{
				// Index `by_person`, then the key; each joined with its group by key.
				ofPerson: ({ person }: { person: PersonId }) =>
					query(GroupMembers)
						.where((m) => eq(m.person, person))
						.join(GroupColumns, (m) => ({ group: m.group })),
			},
		),
		groupMembers: self.queries(
			t.groupMembers,
			{
				// The joined set is `GroupColumns`: its `outside` is a boolean.
				map: ({ group, person, source }, partner) => ({ group, person, source, outside: partner.outside === true }),
			},
			{
				// Index `by_person`, then the key; each joined with its group by key (a member of no group: none).
				ofPerson: ({ person }: { person: PersonId }) =>
					query(GroupMembers)
						.where((m) => eq(m.person, person))
						.join(GroupColumns, (m) => ({ group: m.group })),
				// The key's prefix: one person's rows in one group (whether they are in it).
				one: ({ group, person }: { group: GroupId; person: PersonId }) =>
					query(GroupMembers)
						.where((m) => and(eq(m.group, group), eq(m.person, person)))
						.join(GroupColumns, (m) => ({ group: m.group })),
			},
		),
		home: self.queries(
			t.home,
			{ map: ({ app }) => ({ app }), reads: ["app"] },
			{
				// The key: the one row.
				one: (_args: Record<never, never>) => query(HomeMark).where((h) => eq(h.mark, HOME)),
			},
		),
	};
}
