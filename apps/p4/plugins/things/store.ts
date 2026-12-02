// The things store (`ThingsStore`): the only writer of the things plugin's tables (data model F: on disk only what
// people set), their named queries, every write, and the World (`world.ts`): the tables in memory (`caches.ts`) with
// the rules and views over them, which its object owns and hands admissions through `AccessHandles`. Every write is one
// transaction; one a rule allows is decided in its commit step (`tx.check`: the rules over the caches through the
// step, `access-rules.ts`), and the World follows every commit before the write answers, so a caller's next admission sees
// it. The World sees the kinds as the snapshot the store installs at each registry change; a check reads the
// registries now. Each kind's summary in use is judged synchronously (`summaries.ts`). Effects come after the
// commit: the `deleted` hooks of what it removed (`lifecycle.ts`), the sign-ins of the persons it removed
// (`sign-outs.ts`), a kind's one thing made again (`one.ts`). Pi and the machine owner's person are made at the first
// start. The writes themselves are the tree's (`tree.ts`), the tick rows' (`ticks.ts`), the people's (`people.ts`), the
// cleanup's (`cleanup.ts`) and the make path's (`make.ts`); the tables are `tables.ts`'s.

import {
	and,
	type CheckRead,
	type Context,
	type Ctx,
	eq,
	type FacetHost,
	forbidden,
	inArray,
	invalid,
	type P4Principal,
	prefix,
	query,
	type Schema,
	type StoreSelf,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue, ServerRuntime } from "@earendil-works/p4/v1/server";
import { AccessRules, type Asks, stepAccess } from "./access-rules.ts";
import { openCaches, readsOf } from "./caches.ts";
import { callerOfKey } from "./callers.ts";
import { Cleanup } from "./cleanup.ts";
import {
	AccessHandles,
	type ArchivedOf,
	type KindHook,
	KindHooks,
	SignOuts,
	ThingInterfaces,
	ThingKinds,
	ThingMarks,
	ThingsStore,
	WorkspaceKinds,
} from "./contract.server.ts";
import { type Caller, type Party, partyKey, WORKSPACE_KIND } from "./contract.ts";
import type { OwnerHistories } from "./interface.ts";
import { InviteWrites, inviteRefusal, makeCheck } from "./invites.ts";
import { incarnationOf, untilRegistrationChange } from "./jobs.ts";
import type { KindInfo } from "./kind.ts";
import { type DeleteOf, type RetireArgs, serveLifecycle } from "./lifecycle.ts";
import { type Kinds, lookupOf } from "./lookup.ts";
import { type MakeStore, make } from "./make.ts";
import { catalogOf, type MakeCatalog } from "./makes.ts";
import { messages } from "./messages.ts";
import { MarkWrites } from "./my-marks.ts";
import { OneSeeding } from "./one.ts";
import { type MadeNow, PendingMakesRun } from "./pending-makes.ts";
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
import { namesOf, offeredTo, offers } from "./picker.ts";
import { readAll } from "./read-all.ts";
import { serveRemoval } from "./removal.ts";
import { RowFacts } from "./row-facts.ts";
import { serveSignOuts } from "./sign-outs.ts";
import { Summaries } from "./summaries.ts";
import type { SummaryDeclaration } from "./summary.ts";
import {
	type Changes,
	HomeMark,
	Links,
	Marks,
	type Retired,
	type Retiring,
	SummaryForms,
	Switches,
	type Tables,
	ThingColumns,
	Things,
	TickRows,
	WorkspaceMembers,
	Workspaces,
} from "./tables.ts";
import { type MakeTarget, TickWrites } from "./ticks.ts";
import { archivedRefusal, linkRefusal, moveRefusal, putPartyRefusal, type TreeKinds, TreeWrites } from "./tree.ts";
import { WORKSPACE_ITEM, type WorkspaceKindInfo } from "./workspace.ts";
import { World } from "./world.ts";

/**
 * A caller's permission for a write: whether it may (asked over the caches through the write's step), and what the
 * write answers if not (or throws).
 */
export type Permission<R> = { allowed(asks: Asks): boolean; refused(): R };

/**
 * A write's check, decided at its turn in its commit step (`tx.check`): the caller's permission first (none for
 * server code), then the write's structure (`structure` throws why it may not run: a missing or wrong target, ...),
 * so a caller the permission refuses learns nothing of the targets. Such a write's body only stages. A write only
 * server code or the store makes has no check: it refuses in its body, which holds the store's line through its commit
 * step, so its refusal is decided at its turn too.
 */
export type Checked<R> = { readonly permission?: Permission<R>; readonly structure?: (asks: Asks) => void };

/** Puts a check into the running write (`checkIn`): a write that reads what its check needs first (an invite's row). */
export type CheckIn = <R>(checked: Checked<R>) => void;

/** A check's refusal, thrown in the commit step: the write answers what the check's `refused` gives. */
class Refused {
	readonly refused: () => unknown;

	constructor(refused: () => unknown) {
		this.refused = refused;
	}
}

/** The key of the install's default home view's one row (`things.home`). */
const HOME = "home";

/** Serves `ThingsStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(ThingsStore, (_params, self) => {
		const t = {
			things: self.table(Things),
			workspaces: self.table(Workspaces),
			links: self.table(Links),
			workspaceMembers: self.table(WorkspaceMembers),
			switches: self.table(Switches),
			ticks: self.table(TickRows),
			home: self.table(HomeMark),
			marks: self.table(Marks),
			summaryForms: self.table(SummaryForms),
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
		let installed: ReadonlyMap<string, TableItem<KindInfo>> | undefined;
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
		// The World reads a workspace's own tick rows as the `Workspace` contract's: its entry beside the kinds.
		const kindsNow = () => {
			lookup ??= lookupOf(new Map([...kindTable(), [WORKSPACE_KIND, WORKSPACE_ITEM]]), ownerTable());
			return lookup;
		};
		const kindItem = (kind: string): TableItem<KindInfo> | undefined =>
			kind === WORKSPACE_KIND ? WORKSPACE_ITEM : kindTable().get(kind);
		const kindOf = (kind: string): TableItem<KindInfo> => {
			const item = kindItem(kind);
			if (item === undefined) throw invalid("args", `things: no kind ${kind}`);
			return item;
		};
		const workspaceKind = (kind: string) => workspaceKinds.value.get(kind)?.value;
		const cleanup = new Cleanup(t);
		const grants = new TickWrites(t, caches, kindItem, (name) =>
			makeTargetOf(kindTable(), workspaceKinds.value, interfaces.value, name),
		);
		const treeKinds: TreeKinds = { kind: kindOf, workspaceKind };
		const tree = new TreeWrites(t, caches, treeKinds, grants, cleanup);
		const invites = new InviteWrites(t, caches, tree, people);
		const marksRegistry = self.registry(ThingMarks);
		const marks = new MarkWrites(t, () => marksRegistry.value);
		// Each kind's summary in use, judged against the form recorded for the kind (one commit records a new one).
		const summaries = new Summaries(caches.forms, (kind, form, ctx) =>
			self.tx(async (tx) => tx.put(t.summaryForms, { kind, ...form }), ctx),
		);
		// Every registered kind's declared summary now, judged; the views reading summaries resolve again if one in use
		// changed. Answers whether one did.
		const notifySummaries = (ctx: Context): boolean => {
			const declared = new Map<string, SummaryDeclaration>();
			for (const [name, { value }] of kinds.value)
				if (value.summary !== undefined) declared.set(name, value.summary);
			for (const [name, { value }] of workspaceKinds.value) {
				if (value.summary !== undefined) declared.set(name, value.summary);
			}
			return summaries.notify(declared, ctx);
		};
		// A kind's summary as its registry declares it now.
		const declaredKind = (name: string) => kinds.value.get(name)?.value ?? workspaceKinds.value.get(name)?.value;
		const facts = new RowFacts(
			t,
			caches,
			(name) => (kinds.value.has(name) ? "thing" : workspaceKinds.value.has(name) ? "workspace" : undefined),
			summaries,
		);
		// What a step check reads the kinds and the Make catalog as: the registries now, built again when one changed.
		let checkKinds:
			| { readonly of: readonly unknown[]; readonly kinds: Kinds; readonly catalog: MakeCatalog }
			| undefined;
		const kindsForChecks = () => {
			const of = [kinds.value, workspaceKinds.value, interfaces.value];
			if (checkKinds === undefined || of.some((value, i) => value !== checkKinds!.of[i])) {
				checkKinds = {
					of,
					kinds: lookupOf(new Map([...kinds.value, [WORKSPACE_KIND, WORKSPACE_ITEM]]), interfaces.value),
					catalog: catalogOf(kinds.value, workspaceKinds.value, interfaces.value),
				};
			}
			return checkKinds;
		};
		// The grants a kind cannot read, as checks meet them: reported once each for the store attempt's life.
		const checkReported = new Set<string>();
		/** The rules over the caches through a step check's `read` (a memo for that one check). */
		const accessRulesOf = (read: CheckRead): AccessRules => {
			const reads = readsOf(caches, read);
			const now = kindsForChecks();
			// A check runs in a write's commit, so once the store is live.
			const context = live!;
			return new AccessRules({
				reads,
				kinds: () => now.kinds,
				catalog: () => now.catalog,
				accessOf: stepAccess(reads, now.kinds, checkReported, context),
				reported: checkReported,
				context,
			});
		};
		/** Puts `checked` into `tx`: decided at the write's turn, a refused permission answering what its `refused` gives. */
		const checkIn = <R>(tx: Tx, { permission, structure }: Checked<R>): void => {
			tx.check((read) => {
				const asks = accessRulesOf(read);
				if (permission !== undefined && !permission.allowed(asks)) throw new Refused(permission.refused);
				structure?.(asks);
			});
		};
		/** `permission` for a caller over the wire (none for server code), then `structure`. */
		const guarded = <R>(
			caller: Caller | undefined,
			permission: (caller: Caller) => Permission<R>,
			structure: (asks: Asks) => void,
		): Checked<R> =>
			caller === undefined || caller.kind === "server"
				? { structure }
				: { permission: permission(caller), structure };
		// The World follows every commit that changed its caches, inside it (once `open` made it; the load is no commit).
		self.subscribeCommit((commit) => world?.apply(commit));
		// Set by `open`, before the store goes live: its own members (writes, the picker, `answerOf`) run only once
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
		// Only `open`, `attach` and `answer` reach admissions: writes and the World's other operations stay the store's.
		self.contribute(AccessHandles, {
			get open() {
				return world?.open === true;
			},
			attach: async (workspace, caller, observer) => world?.attach(workspace, caller, observer),
			answer: async (workspace, thing, caller) => world?.answerNow(workspace, thing, caller),
			group: async (group, caller, observer) => world?.attachGroup(group, caller, observer),
		});
		// The store's own context while it is live: what effects after a commit and a kind's one thing run under.
		let live: Ctx<P4Principal> | undefined;
		/**
		 * One write: its transaction under `ctx`, its check (when given) decided in its commit step, the World following
		 * the commit before the write answers; then its effects (the file's head).
		 */
		const write = async <R>(
			fn: (tx: Tx, changes: Changes) => Promise<R>,
			ctx: Context,
			checked?: Checked<R>,
		): Promise<R> => {
			const retired: Retired[] = [];
			const signedOut: string[] = [];
			let result: R;
			try {
				result = await self.tx(async (tx) => {
					if (checked !== undefined) checkIn(tx, checked);
					const retiring: Retiring = {
						sources: new Set(),
						things: new Set(),
						groups: new Set(),
						workspaces: new Set(),
					};
					const changes: Changes = { retired, signedOut, cut: [], cleared: [], retiring };
					const result = await fn(tx, changes);
					// The cleanup's last step, once all the write retires is known: the persons its sources made.
					await cleanup.settle(tx, changes);
					// What runs after the commit, started with it: the removed things' delete hooks, the removals of cut
					// workspaces, the tellings of cleared ones, the removed persons' sign-outs.
					for (const row of retired) lifecycle.retireIn(tx, row);
					for (const cut of changes.cut) removal.removeIn(tx, cut);
					for (const workspace of changes.cleared) removal.goneIn(tx, workspace);
					if (signedOut.length > 0) signOuts.endIn(tx, signedOut);
					return result;
				}, ctx);
			} catch (error) {
				// Its check refused it: what the check answers is the write's (`Checked<R>`, or one `checkIn` put in).
				if (error instanceof Refused) return error.refused() as R;
				throw error;
			}
			// The `made` still pending for what the write removed: aborted, once for all of them.
			if (retired.length > 0 && live !== undefined) {
				pendingRun.removed(new Set(retired.map((row) => row.thing)), live);
			}
			for (const row of retired) {
				// A kind's one thing is made again at once; a failure is reported where it failed (the next start seeds
				// it).
				if (kindTable().get(row.kind)?.value.one !== undefined && live !== undefined)
					seeding.thing(row.kind, live).catch(() => {});
			}
			return result;
		};
		// A job's finish runs on the live store (`live` set as it went live): the incarnation it chains with.
		const incarnation = () => incarnationOf(live!);
		const removal = serveRemoval(self, {
			under: async (pathPrefix, ctx) => (await q.workspaces.under.page({ pathPrefix }, 1, ctx)).items[0]?.workspace,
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
			incarnation,
		});
		const pendingRun = new PendingMakesRun(self, {
			// A workspace's make stands once its line is there; a thing's once its row is.
			exists: async (tx, thing) =>
				(await tx.get(t.things, { thing })) !== undefined ||
				(await tx.get(t.workspaces, { workspace: thing })) !== undefined,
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
			if (notifySummaries(ctx)) world?.views.redeclared();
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
			if (!installKinds() && summariesChanged) world?.views.redeclared();
			if (live !== undefined) await seeding.all(live);
		});
		// An interface's owner registered, gone or replaced: what each kind is listed as implementing (answers, the
		// interfaces' Make offers) follows it, installed as the kinds are.
		self.on(interfaces, () => {
			installKinds();
		});
		// A mark declared or gone: the views naming marks resolve again.
		self.on(marksRegistry, () => world?.views.redeclared());
		// A workspace kind registered or gone: its summary judged, the World's catalog follows it (and resolves its views
		// again).
		self.on(workspaceKinds, (_kinds, ctx) => {
			notifySummaries(ctx);
			world?.catalogChanged();
		});
		return {
			...q,
			make: (args, ctx) => make(makeStore, { ...args, of: "thing" }, ctx),
			makeWorkspace: (args, ctx) => make(makeStore, { ...args, of: "workspace" }, ctx),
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
			setArchived: ({ caller, ...args }, ctx) =>
				write(
					(tx) => tree.setArchived(tx, args),
					ctx,
					guarded(
						caller,
						(c) => linkHere(args.parent, c),
						(asks) => archivedRefusal(asks.reads, args),
					),
				),
			archivedOf: ({ workspaces }, ctx) => archivedOf(q, workspaces, ctx),
			madePending: pendingRun.madePending(self),
			rename: ({ thing, name }, ctx) => write((tx) => tree.rename(tx, thing, name), ctx),
			setView: ({ thing, view }, ctx) => write((tx) => tree.setView(tx, thing, view), ctx),
			removeWorkspace: async ({ workspace }, ctx) => {
				await write((tx, changes) => tree.cut(tx, changes, workspace), ctx);
				return null;
			},
			setSwitch: (args, ctx) => write((tx) => tree.setSwitch(tx, args), ctx),
			setDefaults: (args, ctx) => write((tx) => tree.setDefaults(tx, args), ctx),
			setHomeView: ({ view }, ctx) =>
				write(async (tx) => {
					tx.put(t.home, { mark: HOME, view });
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
						(c) => offered({ workspace: args.workspace, caller: c, party: args.party }),
						(asks) => putPartyRefusal(asks.reads, args),
					),
				),
			removeParty: (args, ctx) => write(async (tx) => tree.removeParty(tx, args), ctx),
			createPerson: (args, ctx) => write((tx) => people.createPerson(tx, args), ctx),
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
						(c) => offered({ caller: c, party: { kind: "person", person: args.person } }),
						(asks) => addToGroupRefusal(asks.reads, args),
					),
				),
			picker: async ({ workspace, caller, query: text }, ctx) => {
				const rules = world!.rules;
				const keys = await offeredTo(rules, q, { workspace, caller }, ctx);
				return namesOf(rules.reads, keys, text);
			},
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
			redeemInvite: ({ link, person }, ctx) =>
				write((tx) => invites.redeem(tx, link, person, (checked) => checkIn(tx, checked)), ctx),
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
			answerOf: async ({ workspace, thing, caller }) =>
				world!.answerNow(workspace, thing, callerOfKey(caller)) ?? null,
			setFacts: async (args, ctx) => {
				// A summary is written at its kind's summary in use: the one its registry declares now, judged first when a
				// plugin's start publishes before the store's registry handler ran (its record committed first, queued
				// ahead of this write).
				const declared = args.summary === undefined ? undefined : declaredKind(args.kind)?.summary;
				if (declared !== undefined && declared !== summaries.of(args.kind)) {
					if (summaries.judge(args.kind, declared, live ?? ctx)) world?.views.redeclared();
				}
				return write((tx) => facts.set(tx, args), ctx);
			},
			setMark: ({ person, workspace, ...args }, ctx) =>
				write(async (tx) => marks.set(tx, { person, ...args }), ctx, {
					permission: letIn(workspace, args.row, { kind: "person", person }),
					structure: () => marks.refusal(args),
				}),
		};
	});
}

/** The picker's check, at the write's turn: the picker offers `caller` the party there; refused with `notOffered`. */
function offered({
	workspace,
	caller,
	party,
}: {
	readonly workspace?: string;
	readonly caller: Caller;
	readonly party: Party;
}): Permission<null> {
	return {
		allowed: (asks) => offers(asks, { ...(workspace === undefined ? {} : { workspace }), caller, party }),
		refused: () => {
			throw invalid("args", `things: ${partyKey(party)} is not offered to the caller here`, {
				message: messages.message("notOffered"),
			});
		},
	};
}

/**
 * A cell's check (`Workspace.setTick`, target §8: Manage ticks sets ticks on every thing here), at the write's turn:
 * `thing` is available in `workspace` (linked here, or coming down and not hidden). Refused with `notHere`.
 */
function hereCheck({ workspace, thing }: { readonly workspace: string; readonly thing: string }): Permission<null> {
	return {
		allowed: (asks) => asks.available(workspace, thing),
		refused: () => {
			throw invalid("args", `things: ${thing} is not available in ${workspace}`, {
				message: messages.message("notHere"),
			});
		},
	};
}

/**
 * Linking's check (target §8, §14 "Linkable"), at the write's turn: `thing` linked in a workspace above `workspace` (its
 * path) where `caller` has Link and is let in on the thing, and available in `workspace` (not hidden on its way down);
 * `Workspace.linkThing` is given only with Link here. Refused with `mayNotLink`. Only the workspaces above are asked,
 * one keyed read of the link each (the line's depth), never the thing's other links.
 */
function linkCheck(
	{ workspace, thing }: { readonly workspace: string; readonly thing: string },
	caller: Caller,
): Permission<null> {
	return {
		allowed: (asks) => {
			const { workspaces, links } = asks.reads;
			const line = workspaces.get({ workspace });
			if (line === undefined || !asks.available(workspace, thing)) return false;
			for (let at = line.parent; at !== ""; at = workspaces.get({ workspace: at })?.parent ?? "") {
				if (links.get({ workspace: at, thing }) === undefined) continue;
				const there = asks.answer(at, at, caller);
				if (there?.ticks.includes("link") === true && asks.answer(at, thing, caller) !== undefined) return true;
			}
			return false;
		},
		refused: () => {
			throw invalid("args", `things: no Link where ${thing} comes from above`, {
				message: messages.message("mayNotLink"),
			});
		},
	};
}

/**
 * Moving's check (target §8, `moveThing`), at the write's turn: Link in `workspace` and in `from`, the caller let in on
 * `thing` at `from`, and, when `from` is above `workspace` (on its path, keyed: O(depth)), the thing available in
 * `workspace` (not hidden on its way down). Refused with `mayNotMove`.
 */
function moveCheck(
	{ workspace, from, thing }: { readonly workspace: string; readonly from: string; readonly thing: string },
	caller: Caller,
): Permission<null> {
	return {
		allowed: (asks) => {
			const link = (at: string) => asks.answer(at, at, caller)?.ticks.includes("link") === true;
			if (!link(workspace) || !link(from)) return false;
			if (asks.answer(from, thing, caller) === undefined) return false;
			const line = asks.reads.workspaces.get({ workspace });
			const above = asks.reads.workspaces.get({ workspace: from });
			if (line === undefined) return false;
			const below = above !== undefined && line.pathText.startsWith(above.pathText);
			return !below || asks.available(workspace, thing);
		},
		refused: () => {
			throw invalid("args", `things: no Link where ${thing} is and here`, {
				message: messages.message("mayNotMove"),
			});
		},
	};
}

/**
 * `caller` let in on `thing` in `workspace` (a workspace's own: `thing` is it), at the write's turn (a person's mark on
 * a row they see there); refused with `notGiven` alike for a row they don't see and one that doesn't exist.
 */
function letIn<R>(workspace: string, thing: string, caller: Caller): Permission<R> {
	return {
		allowed: (asks) => asks.answer(workspace, thing, caller) !== undefined,
		refused: () => {
			throw forbidden(`things: ${thing} is not given in ${workspace}`, { message: messages.message("notGiven") });
		},
	};
}

/** Link in `workspace` for `caller`, at the write's turn (archiving a workspace right below, target §8). */
function linkHere<R>(workspace: string, caller: Caller): Permission<R> {
	return {
		allowed: (asks) => asks.answer(workspace, workspace, caller)?.ticks.includes("link") === true,
		refused: () => {
			throw forbidden(`things: no Link in ${workspace}`, { message: messages.message("notGiven") });
		},
	};
}

/**
 * Whether each of `workspaces` is archived now (target §8): its line's own mark, else one of its path's ancestors'.
 * Two keyed reads (the lines, then the ancestors they name), never the World; ids of no workspace are left out,
 * and so are those below a removed workspace (a removal cuts a subtree's top line at once and sweeps the lines below
 * later: such a line is no workspace any more).
 */
async function archivedOf(
	q: ReturnType<typeof namedQueries>,
	workspaces: readonly string[],
	ctx: Context,
): Promise<ArchivedOf[]> {
	const lines = await readAll(q.workspaces.ofIds, { workspaces: [...new Set(workspaces)] }, ctx);
	const marked = new Map(lines.map(({ workspace, archivedBy }) => [workspace, archivedBy !== null]));
	const ancestors = new Set<string>();
	for (const { path } of lines) for (const at of path.slice(0, -1)) if (!marked.has(at)) ancestors.add(at);
	if (ancestors.size > 0) {
		for (const { workspace, archivedBy } of await readAll(q.workspaces.ofIds, { workspaces: [...ancestors] }, ctx)) {
			marked.set(workspace, archivedBy !== null);
		}
	}
	const answers: ArchivedOf[] = [];
	for (const { workspace, path } of lines) {
		const above = path.slice(0, -1);
		if (!above.every((at) => marked.has(at))) continue;
		const archived =
			marked.get(workspace) === true ? "here" : above.some((at) => marked.get(at) === true) ? "above" : "no";
		answers.push({ workspace, archived });
	}
	return answers;
}

/**
 * Whether the `made` hook of what a pending make makes can run now (target §4, §8): `absent` while no plugin registers
 * its kind (its hooks); `unfit` while the code registered can't read the stored input (its `resolved`, else its
 * `input`, refuses it: an upgrade that changed it), so a pending make waits for code that can instead of handing it a
 * value its types don't describe.
 */
function madeOf(
	kinds: ReadonlyMap<string, TableItem<KindInfo>>,
	workspaceKinds: ReadonlyMap<string, TableItem<WorkspaceKindInfo>>,
	hooks: ReadonlyMap<string, TableItem<KindHook>>,
	make: { readonly kind: string; readonly of: "thing" | "workspace"; readonly input: unknown },
): MadeNow {
	const own = hooks.get(make.kind)?.value;
	const schema =
		make.of === "thing" ? kinds.get(make.kind)?.value.input : madeReadsOf(workspaceKinds.get(make.kind)?.value);
	if (own === undefined || schema === undefined) return ABSENT;
	const reason = checkValue(schema, make.input);
	if (reason !== undefined) return { kind: "unfit", reason };
	return { kind: "ready", made: own.made };
}

/** What a workspace kind's `made` reads: its resolved input, else its input. */
function madeReadsOf(info: WorkspaceKindInfo | undefined): Schema | undefined {
	return info === undefined ? undefined : (info.resolved ?? info.input);
}

/** No `made` hook registered for a pending make (see `madeOf`). */
const ABSENT: MadeNow = { kind: "absent" };

/**
 * What clears removed `row` as registered now: its kind's `deleted` hook, or none; a wait while no plugin registers its
 * kind. Looked up at each call, never kept across an await (Chord §17: a contribution may end meanwhile).
 */
function deleteOf(hooks: ReadonlyMap<string, TableItem<KindHook>>, { kind }: RetireArgs): DeleteOf {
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
	kinds: ReadonlyMap<string, TableItem<KindInfo>>,
	workspaceKinds: ReadonlyMap<string, TableItem<WorkspaceKindInfo>>,
	interfaces: ReadonlyMap<string, unknown>,
	name: string,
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
				one: ({ thing }: { thing: string }) => query(Things).where((r) => eq(r.thing, thing)),
				// The key, IN: the things of a list (their kinds and names).
				ofIds: ({ things }: { things: string[] }) => query(Things).where((r) => inArray(r.thing, things)),
				// Index `by_maker`: what a source made of a kind (a one thing: `OneThing`).
				ofMaker: ({ sourceKey, kind }: { sourceKey: string; kind: string }) =>
					query(Things).where((r) => and(eq(r.madeByKey, sourceKey), eq(r.kind, kind))),
			},
		),
		workspaces: self.queries(
			t.workspaces,
			{
				// A workspace's own line: its kind and name are its own (a workspace is no thing).
				map: ({
					workspace,
					kind,
					name,
					view,
					parent,
					showsThings,
					showsPeople,
					path,
					pathText,
					archivedAt,
					archivedBy,
				}) => ({
					workspace,
					kind,
					name,
					view,
					parent,
					showsThings,
					showsPeople,
					path,
					pathText,
					archivedAt,
					archivedBy,
				}),
			},
			{
				// The key.
				one: ({ workspace }: { workspace: string }) => query(Workspaces).where((w) => eq(w.workspace, workspace)),
				// The key, IN: the lines of a set of workspaces (`Things.archivedOf`'s, and their paths' ancestors).
				ofIds: ({ workspaces }: { workspaces: string[] }) =>
					query(Workspaces).where((w) => inArray(w.workspace, workspaces)),
				// Index `children`: `parent` fixed, in the order of the key.
				children: ({ parent }: { parent: string }) =>
					query(Workspaces)
						.where((w) => eq(w.parent, parent))
						.orderBy((w) => w.workspace, "asc"),
				// Index `under`: the workspaces whose path text starts with `pathPrefix` (a subtree), in its order.
				under: ({ pathPrefix }: { pathPrefix: string }) =>
					query(Workspaces)
						.where((w) => prefix(w.pathText, pathPrefix))
						.orderBy((w) => w.pathText, "asc"),
			},
		),
		links: self.queries(
			t.links,
			{
				// The joined set is `ThingColumns` (the thing's facts that decide no access, decision 176): a link's
				// thing exists.
				map: ({ workspace, thing, of }, partner) => ({
					workspace,
					thing,
					kind: of,
					name: partner.name as string,
					linkCount: partner.linkCount as number,
				}),
			},
			{
				// The key: whether a thing is linked in a workspace.
				one: ({ workspace, thing }: { workspace: string; thing: string }) =>
					query(Links)
						.where((l) => and(eq(l.workspace, workspace), eq(l.thing, thing)))
						.join(ThingColumns, (l) => ({ thing: l.thing })),
				// The key's prefix; each joined with its thing by key.
				here: ({ workspace }: { workspace: string }) =>
					query(Links)
						.where((l) => eq(l.workspace, workspace))
						.join(ThingColumns, (l) => ({ thing: l.thing })),
				// Index `by_thing`: where a thing is linked.
				where: ({ thing }: { thing: string }) =>
					query(Links)
						.where((l) => eq(l.thing, thing))
						.join(ThingColumns, (l) => ({ thing: l.thing })),
			},
		),
		workspaceMembers: self.queries(
			t.workspaceMembers,
			{ map: ({ workspace, party, source }) => ({ workspace, party, source }) },
			{
				// The key's prefix.
				here: ({ workspace }: { workspace: string }) =>
					query(WorkspaceMembers).where((m) => eq(m.workspace, workspace)),
				// Index `by_party`: where a party is put in.
				where: ({ partyKey }: { partyKey: string }) =>
					query(WorkspaceMembers).where((m) => eq(m.partyKey, partyKey)),
			},
		),
		switches: self.queries(
			t.switches,
			{ map: ({ workspace, item, shown }) => ({ workspace, item, shown }) },
			{
				// The key's prefix.
				here: ({ workspace }: { workspace: string }) => query(Switches).where((w) => eq(w.workspace, workspace)),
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
				here: ({ workspace }: { workspace: string }) => query(TickRows).where((g) => eq(g.workspace, workspace)),
			},
		),
		persons: self.queries(
			t.persons,
			{ map: ({ person, name, owner, madeBy }) => ({ person, name, owner: owner === 1, madeBy }) },
			{
				// The key.
				one: ({ person }: { person: string }) => query(Persons).where((p) => eq(p.person, person)),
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
				ofIds: ({ persons }: { persons: string[] }) => query(Persons).where((p) => inArray(p.person, persons)),
			},
		),
		groups: self.queries(
			t.groups,
			{ map: ({ group, name, managedBy, outside }) => ({ group, name, managedBy, outside }) },
			{
				// The key.
				one: ({ group }: { group: string }) => query(Groups).where((g) => eq(g.group, group)),
				// The key, IN: the groups of a list.
				ofIds: ({ groups }: { groups: string[] }) => query(Groups).where((g) => inArray(g.group, groups)),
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
				ofGroup: ({ group }: { group: string }) =>
					query(GroupMembers)
						.where((m) => eq(m.group, group))
						.join(PersonColumns, (m) => ({ person: m.person })),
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
				ofPerson: ({ person }: { person: string }) =>
					query(GroupMembers)
						.where((m) => eq(m.person, person))
						.join(GroupColumns, (m) => ({ group: m.group })),
				// The key's prefix: one person's rows in one group (whether they are in it).
				of: ({ group, person }: { group: string; person: string }) =>
					query(GroupMembers)
						.where((m) => and(eq(m.group, group), eq(m.person, person)))
						.join(GroupColumns, (m) => ({ group: m.group })),
			},
		),
		home: self.queries(
			t.home,
			{ map: ({ view }) => ({ view }), reads: ["view"] },
			{
				// The key: the one row.
				one: (_args: Record<never, never>) => query(HomeMark).where((h) => eq(h.mark, HOME)),
			},
		),
	};
}
