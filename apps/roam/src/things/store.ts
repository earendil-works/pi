// The things store (`ThingsStore`): the only writer of the things layer's tables (data model F: on disk only what
// people set), their named queries, every write, and the World (`world.ts`): the tables in memory (`caches.ts`) with
// the rules and views over them, which its object owns and hands admissions through `AccessHandles`. Every write is one
// transaction; one a rule allows is decided in its commit step (`tx.check`: the rules over the caches through the step,
// `access-rules.ts`), and the World follows every commit before the write answers, so a caller's next admission sees
// it. The World sees the kinds as the snapshot the store installs at each registry change; a check reads the registries
// now. Each kind's summary in use is judged synchronously (`summaries.ts`). Effects come after the commit: the
// `deleted` hooks and the records' owners' steps for what it removed (`lifecycle.ts`), the plugins' steps for the
// persons it removed (`persons-removed.ts`), a kind's seeded thing made again (`one.ts`). Pi and the machine owner's
// person are made at the first start. The writes themselves are the tree's (`tree.ts`), the role rows'
// (`role-rows.ts`), the people's (`people.ts`), the cleanup's (`cleanup.ts`), the records plugins bind to things
// (`thing-records.ts`) and the make path's (`make.ts`, a keyed make's claim and wait `keyed-make.ts`); the tables are
// `tables.ts`'s.

import { withoutAbortSignal } from "@earendil-works/chord/context";
import {
	and,
	type Context,
	type Ctx,
	epochNow,
	eq,
	type FacetHost,
	forbidden,
	type GroupId,
	inArray,
	invalid,
	type JsonValue,
	type KindName,
	type ManagedByKey,
	type PartyKey,
	type PersonId,
	type PiRoamPrincipal,
	type PluginName,
	type Problem,
	query,
	reportError,
	type SourceKey,
	type Static,
	type StoreSelf,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type ConfigState, checkValue, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	type AdminPiConfig,
	type PiConfig,
	PiConfigFile,
	POLICY_REPORTER,
	POLICY_VALUES_REPORTER,
} from "../config/pi-config.ts";
import type { Asks } from "./access-rules.ts";
import { ArchiveWrites } from "./archive.ts";
import { archivedRows } from "./archived-lists.ts";
import { type Caches, openCaches } from "./caches.ts";
import { callerOfKey } from "./callers.ts";
import { ThingCalls } from "./calls.ts";
import {
	allOf,
	type Checked,
	Checks,
	guarded,
	letInCheck,
	managerCheck,
	moveCheck,
	moveWorkspaceCheck,
	offerCheck,
	ownerCheck,
	type Permission,
	permitted,
	placeCheck,
	shareCheck,
	tickCheck,
} from "./checks.ts";
import { Cleanup } from "./cleanup.ts";
import {
	AccessHandles,
	type ArchivedOf,
	type CheckedFrom,
	type InterfaceEntry,
	KeptDeclarations,
	type KindHook,
	KindHooks,
	LockedKeeps,
	PersonsRemoved,
	PluginGroupSources,
	PolicySnapshots,
	type RegisteredKind,
	type RestoreId,
	Selections,
	ThingCleanups,
	ThingInterfaces,
	ThingKinds,
	ThingMarks,
	ThingsStore,
	WorkspaceChanges,
	WorkspaceKinds,
	type WorldFacts,
} from "./contract.server.ts";
import {
	type Attention,
	asThing,
	asWorkspace,
	type Caller,
	type KeptClaim,
	managedByKey,
	managedByOf,
	type Party,
	pluginOfName,
	sourceKey,
	takenByRemoveMember,
	WORKSPACE_KIND,
} from "./contract.ts";
import { runDeadlines } from "./deadlines.ts";
import { ElevationEndWrites } from "./elevation-ends.ts";
import { ElevationWrites, elevationRefusal, type StoredElevation } from "./elevations.ts";
import { SYSTEM_CLOCK } from "./expiries.ts";
import {
	InviteWrites,
	inviteRefusal,
	linkCheck,
	makeCheck,
	redeemerOf,
	refusedRedemption,
	revokeRefusal,
} from "./invites.ts";
import { incarnationOf, untilRegistrationChange } from "./jobs.ts";
import { keptChanged, keptFromColumns, keptOtherwise, staleConfig } from "./kept.ts";
import { ANSWER_LIVE, KeyedMakes, type LiveStep } from "./keyed-make.ts";
import type { KindInfo } from "./kind.ts";
import { FormRecorder } from "./kind-forms.ts";
import { type DeleteOf, type RetireArgs, serveLifecycle } from "./lifecycle.ts";
import { type Kinds, kindsLookupOf } from "./lookup.ts";
import { type MakeStore, make } from "./make.ts";
import { catalogOf } from "./makes.ts";
import { messages } from "./messages.ts";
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
	groupRefusal,
	openPeopleTables,
	PeopleWrites,
	PersonColumns,
	Persons,
	removableRefusal,
	revokeDirectAccessRefusal,
	setOwnerRefusal,
} from "./people.ts";
import { servePersonsRemoved } from "./persons-removed.ts";
import { pluginGroupManager, rosterGrantRefusal, suspendPluginGroups, syncPluginGroups } from "./plugin-groups.ts";
import { syncPluginPeople } from "./plugin-people.ts";
import { keptRefusal, type PolicyNow, policyNow } from "./policy.ts";
import { NO_LOCKS } from "./policy-locks.ts";
import { PushRecords } from "./policy-records.ts";
import type { PolicyReport } from "./policy-report.ts";
import { InstalledPolicy } from "./policy-store.ts";
import { type PolicyValues, type PushReport, policyValuesOf, valuesEntries } from "./policy-values-report.ts";
import { readAll } from "./read-all.ts";
import { serveRemoval } from "./removal.ts";
import { AskRole } from "./request-builtins.ts";
import type { ElevationEnding } from "./request-contract.ts";
import { serveRequestDeliveries } from "./request-delivery.ts";
import { AskElevation } from "./request-elevation.ts";
import { RequestTypes } from "./request-server.ts";
import { RequestStore, requestFormAllows } from "./request-store.ts";
import { RequestForms } from "./request-tables.ts";
import { makeFromRequest, ThingRequestForm, thingRequestKinds } from "./request-thing.ts";
import { isRestoreRefusal, ThingRestores } from "./restores.ts";
import {
	extrasRefusal,
	type HeldRole,
	noRoleThere,
	openRefusal,
	type RoleRowArgs,
	type RoleTarget,
	RoleWrites,
	type RowAt,
	roleRowRefusal,
} from "./role-rows.ts";
import { RowFacts } from "./row-facts.ts";
import { participant, reaches } from "./rungs.ts";
import { RunsFacts } from "./runs-facts.ts";
import { EVERY_KIND, NOTHING_ASKED, type PassOver, RunsPass } from "./runs-pass.ts";
import { Summaries } from "./summaries.ts";
import type { SummaryDeclaration } from "./summary.ts";
import {
	ArchiveClock,
	type Changes,
	ElevationEnds,
	Elevations,
	HomeMark,
	KindForms,
	Marks,
	NO_REQUEST,
	NOT_ARCHIVED,
	opensWithOf,
	Places,
	PolicyPushed,
	pathOf,
	type Retired,
	type Retiring,
	Roles,
	SET,
	Switches,
	type Tables,
	ThingColumns,
	ThingRecords,
	Things,
	Workspaces,
} from "./tables.ts";
import { RecordWrites, refusedRecordWrite } from "./thing-records.ts";
import { subtreeOf, ThingReferencesRegistry } from "./thing-references.ts";
import {
	comesDownTo,
	liveRefusal,
	livesAt,
	livesHereRefusal,
	moveRefusal,
	moveWorkspaceRefusal,
	removeRefusal,
	switchRefusal,
	type TreeKinds,
	TreeWrites,
	usesCount,
} from "./tree.ts";
import { WORKSPACE_ITEM, type WorkspaceKindInfo } from "./workspace.ts";
import { OWNERS_CHANGED, serveWorkspaceChanges } from "./workspace-changes.ts";
import { type PolicyChange, World } from "./world.ts";

const EXPIRED: ElevationEnding = { kind: "expired" };
const TAKEN_BACK: ElevationEnding = { kind: "taken-back" };
const REMOVED: ElevationEnding = { kind: "removed" };

/** `pi.json`'s state as the config reader publishes it. */
type PiConfigState = ConfigState<PiConfig, AdminPiConfig>;

/** The key of the install's default app's one row (`pi.things.home`). */
const HOME = "home";

/** Server code asking, as the rules name it (a report asked with no caller). */
const SERVER_CALLER = { kind: "server" } as const;

/** A move to where it is already takes nothing. */
const EMPTY_REPORT: MoveReport = {
	things: [],
	unseenThings: 0,
	parties: [],
	unseenParties: 0,
	groupUses: { roles: 0, invites: 0 },
	choices: [],
	archivedLeftOut: false,
};

/** Serves `ThingsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ThingsStore, (_params, self) => {
		const t = {
			things: self.table(Things),
			workspaces: self.table(Workspaces),
			places: self.table(Places),
			records: self.table(ThingRecords),
			roles: self.table(Roles),
			elevations: self.table(Elevations),
			elevationEnds: self.table(ElevationEnds),
			switches: self.table(Switches),
			marks: self.table(Marks),
			kindForms: self.table(KindForms),
			archiveClock: self.table(ArchiveClock),
			home: self.table(HomeMark),
			...openPeopleTables(self),
		};
		const kinds = self.registry(ThingKinds);
		const requestTypes = self.registry(RequestTypes);
		const requestForms = self.table(RequestForms);
		const hooks = self.registry(KindHooks);
		const workspaceKinds = self.registry(WorkspaceKinds);
		const interfaces = self.registry(ThingInterfaces);
		const personsRemovedSteps = self.registry(PersonsRemoved);
		const workspaceChangeHandlers = self.registry(WorkspaceChanges);
		const groupSources = self.registry(PluginGroupSources);
		const verifiedGroupSource = (key: ManagedByKey) => groupSources.value.get(key)?.value.kind === "verified";
		/** Who may write a role row for `party` at `target` (`setRole`, `setRung`, `setRoleExtra`): Share there, a party offered. */
		const roleWriteCheck =
			({ workspace, thing }: RoleTarget, party: Party) =>
			(c: Caller): Permission =>
				allOf(shareCheck({ workspace, thing }, c), offerCheck({ workspace, caller: c, party }));
		/** Why role row `row` may not be put at `target` (`setRole`, `setRoleExtra`), at the write's turn, server code's too. */
		const roleWriteRefusal = (asks: Asks, target: RoleTarget, row: RoleRowArgs): void => {
			// A live workspace only (an archived one is no workspace until restored).
			liveRefusal(asks.reads, target.workspace);
			roleRowRefusal(asks.reads, rowAt(target.workspace, target.thing), row.party);
			rosterGrantRefusal(asks.reads, row, verifiedGroupSource);
			extrasRefusal(asks, target, row.party, row.extras);
		};
		const cleanups = self.registry(ThingCleanups);
		const runningCalls = self.registry(ThingCalls);
		const calls = () => runningCalls.value;
		// The process's restore under way, if any: every write refused meanwhile (`restores.ts`).
		const restores = self.registry(ThingRestores);
		// Why the restore under way is stuck, if it is: kept here, beside the gate, for the restoring plugin's code now.
		const stuck = self.writable<Problem | null>(null);
		// Whether a restore is under way, beside the gate: what keepers follow to pass again when it ends.
		const restoring = self.writable(restores.value.active());
		// The machine's user names the owner's person at the first start.
		const runtime = self.registry(ServerRuntime);
		// Pi's id, for a group row's home: the queries run once the store is live, when `open` has made the World.
		const q = namedQueries(self, t, () => world!.pi);
		const caches = openCaches(self, t);
		const people = new PeopleWrites(t);
		const requestAccess = self.writable(uuidv7());
		// Moved when a removal deleted requests: a deleted row need not have been anyone's newest.
		const requestDeletions = self.writable(uuidv7());
		const requestWrites = self.writable(0);
		const requestWritten = () => requestWrites.set(requestWrites.value + 1);
		const afterRequestWrite = <R>(committed: Promise<R>): Promise<R> =>
			committed.then((result) => {
				requestWritten();
				return result;
			});
		// The kinds as the World sees them: one snapshot, installed at each registry change (`kindsChanged`), so a
		// question of the World never mixes two generations of a kind.
		let installed: ReadonlyMap<KindName, TableItem<RegisteredKind>> | undefined;
		// The interfaces' owners installed with them: what a kind is listed as implementing follows its owner.
		let installedOwners: ReadonlyMap<KindName, TableItem<InterfaceEntry>> | undefined;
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
		// The World reads a workspace's ticks as the `Workspace` contract's: its entry beside the kinds.
		const kindsNow = () => {
			lookup ??= kindsLookupOf(kindTable(), ownerTable(), policy.now ?? NO_LOCKS)(recordedTicks);
			return lookup;
		};
		const kindOf = (kind: KindName): TableItem<KindInfo> => {
			const item = kind === WORKSPACE_KIND ? WORKSPACE_ITEM : kindTable().get(kind);
			if (item === undefined) throw invalid("args", `things: no kind ${kind}`);
			return item;
		};
		const workspaceKind = (kind: KindName) => workspaceKinds.value.get(kind)?.value;
		const cleanup = new Cleanup(t);
		const records = new RecordWrites(t, (thing) => pendingRun.makingThingKind(thing));
		const roles = new RoleWrites(t);
		const elevationWrites = new ElevationWrites(t);
		const elevationEnds = new ElevationEndWrites(t, () => deliveries);
		// Their agents told of the ends `ended` (deleted in `tx`), their deliveries started once the store is live.
		const tellEnded = (tx: Tx, ended: readonly StoredElevation[], end: ElevationEnding, named?: string) =>
			elevationEnds.tell(tx, ended, end, live !== undefined, named);
		// Raised by every commit that changed the live elevations: the ends' loop reads its nearest end again.
		const elevationsChanged = self.writable(0);
		self.subscribeCommit((commit) => {
			if (commit.changes(caches.elevations).length > 0) elevationsChanged.set(elevationsChanged.value + 1);
		});
		const treeKinds: TreeKinds = { kind: kindOf, workspaceKind };
		const tree = new TreeWrites(t, caches, treeKinds, roles, cleanup);
		// A make still to run `made` holds its subtree's archive back (set once the make jobs are declared, below).
		const archive = new ArchiveWrites(t, caches, (workspaces, things) => pendingRun.makingIn(workspaces, things));
		const invites = new InviteWrites(t, caches, tree, people, roles);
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
			// Told where judged: either registry's handler may run first and judge the other's kinds too.
			world?.summariesChanged(changed);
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
		// The installed policy (target §4, "Policy"; `policy-store.ts`): compiled from `pi.json`'s state as the store
		// opens, before it serves anything, and at each change of the file, the kinds and the keepers' declarations; the
		// snapshot every reader judges by, contributed read-only.
		const declarations = self.registry(KeptDeclarations);
		const lockedKeeps = self.registry(LockedKeeps);
		const snapshot = self.writable<PolicyNow | undefined>(undefined);
		self.contribute(PolicySnapshots, snapshot);
		const report = self.writable<PolicyReport | null>(null);
		// Pi's id, set by `open` before the first install (keyed things' ids derive from it).
		let piId: WorkspaceId | undefined;
		const policy = new InstalledPolicy({
			home: runtime.value.home,
			pi: () => piId!,
			// The kinds the World has installed: the two never judge by different registrations.
			kinds: kindTable,
			workspaceKinds: () => workspaceKinds.value,
			hooks: () => hooks.value,
			// The owners the World has installed with the kinds.
			interfaces: ownerTable,
			declarations: () => declarations.value,
			keeps: () => lockedKeeps.value,
			recorded: function* () {
				for (const { kind } of caches.forms.rows()) yield kind;
			},
			seed: (kind) => seedIn(caches, kind),
		});
		/**
		 * After an install (`change`: what it changed; none: nothing installed): the snapshot published, the World told,
		 * a new report kept beside `pi.json`'s state (every installed generation reports, an empty one too, and again when
		 * the kinds change; a change of declarations alone reports nothing new).
		 */
		const applyPolicy = (change: PolicyChange | undefined) => {
			const now = policy.now;
			if (change === undefined || now === undefined) return;
			applyLocks(change);
			if (policy.report === report.value) return;
			report.set(policy.report!);
			runtime.value.config.report(PiConfigFile.name, {
				generation: now.compiled.generation,
				reporter: POLICY_REPORTER,
				entries: policy.entries(),
			});
		};
		/**
		 * The check that a caller's removal or archive of workspace `workspace` takes no thing a locked switch keeps,
		 * living in its subtree, archived there already too: where each kept thing lives is read from disk now (the
		 * caches hold live rows only, and a check can't await), decided at the commit by the locks then. The keeps it read
		 * must still be the installed ones then: a keep added meanwhile has no place read, so the check throws
		 * `KEEPS_CHANGED` and `keptWrite` runs the write again.
		 */
		const keptInside = async (tx: Tx, workspace: WorkspaceId): Promise<() => void> => {
			const keeps = policy.now!.keeps;
			const places = keeps.size === 0 ? [] : await tree.placesOf(tx, keeps.keys());
			return () => {
				const now = policy.now!;
				if (now.keeps !== keeps) throw KEEPS_CHANGED;
				for (const { thing, path } of places) {
					if (!path.includes(workspace)) continue;
					const refusal = keptRefusal(now, thing, "inside");
					if (refusal !== undefined) throw refusal;
				}
			};
		};
		/** `write`, run again while its `keptInside` check finds the keeps changed since its body read them. */
		const keptWrite = async <R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Context): Promise<R> => {
			for (;;) {
				try {
					return await write(fn, ctx);
				} catch (error) {
					if (error !== KEEPS_CHANGED) throw error;
				}
			}
		};
		/**
		 * After a change of the locks alone (a pusher's bind or settle; and, within `applyPolicy`, of any install): the
		 * snapshot published, the kinds' rung tables and locked seeds read anew, the World told.
		 */
		const applyLocks = (change: PolicyChange | undefined) => {
			const now = policy.now;
			if (change === undefined || now === undefined) return;
			snapshot.set(now);
			lookup = undefined;
			publishRequests();
			world?.policyChanged(now, change);
			// What a policy or lock change blocks changes who reaches a request's thing.
			requestAccess.set(uuidv7());
			reportValues();
		};
		// The values and locks of the config files' `kinds` entries (`policy-values-report.ts`): each pusher's last
		// report, and what owners and `pi.json`'s report read, again at each install, lock change and pusher's report.
		const pushes = new Map<KindName, PushReport>();
		const policyValues = self.writable<PolicyValues | null>(null);
		const reportValues = () => {
			const now = policy.now;
			if (now === undefined) return;
			const values = policyValuesOf({
				layers: policy.valuesLayers(),
				now,
				kinds: kindTable(),
				workspaceKinds: workspaceKinds.value,
				hooks: hooks.value,
				requests: policy.lockRequests,
				pushes,
			});
			policyValues.set(values);
			runtime.value.config.report(PiConfigFile.name, {
				generation: now.compiled.generation,
				reporter: POLICY_VALUES_REPORTER,
				entries: valuesEntries(values, hooks.value),
			});
		};
		// The seeded kinds' pushes (`policy-push.ts`): their lock requests by kind (serial and time, what the pushers bind
		// and settle by), the seeded things they wait on, and the records of what was pushed.
		const lockRequests = self.writable<Readonly<Record<string, { serial: number }>>>({});
		const publishRequests = () => {
			const now = policy.lockRequests;
			const before = lockRequests.value;
			const keys = Object.keys(before);
			if (
				keys.length === now.size &&
				keys.every((kind) => now.get(kind as KindName)?.serial === before[kind]!.serial)
			)
				return;
			lockRequests.set(Object.fromEntries([...now].map(([kind, { serial }]) => [kind, { serial }])));
		};
		const seeds = self.writable<Readonly<Record<string, ThingId>>>({});
		/**
		 * `pi.json`'s state `state` installed: what changed applied, and the records of fields no layer names any more
		 * removed (noted at once, their rows deleted after, under `ctx`).
		 */
		const installConfig = (state: PiConfigState, ctx: Context) => {
			const change = policy.config(state);
			applyPolicy(change);
			if (change === undefined) return;
			pushRecords.removeUnnamed(policy.namedFields(), state.generation, ctx).catch((error: unknown) => {
				// Refused while a restore runs: its end deletes them (`endRestore`).
				if (!isRestoreRefusal(error)) reportError("things: the records of fields gone from pi.json", error, ctx);
			});
		};
		// A caller-checked write's check: the access rules over the caches through its step (`checks.ts`).
		const checks = new Checks(caches, {
			kinds: () => kinds.value,
			// A check runs in a write's commit, so once the store is live: the policy is installed then.
			policy: () => policy.now!,
			workspaceKinds: () => workspaceKinds.value,
			interfaces: () => interfaces.value,
			// A check runs in a write's commit, so once the store is live.
			context: () => live!,
		});
		// The World follows every commit that changed its caches, inside it (once `open` made it; the load is no
		// commit).
		self.subscribeCommit((commit) => world?.apply(commit));
		// After the World has applied the commit, invalidate the Inbox for changes to access or shown names.
		self.subscribeCommit((commit) => {
			if (
				commit.changes(caches.roles).length > 0 ||
				// An elevation granted or gone; a renewal changing only its end changes no access.
				commit
					.changes(caches.elevations)
					.some(({ before, after }) => before === undefined || after === undefined) ||
				commit.changes(caches.groupMembers).length > 0 ||
				commit.changes(caches.places).length > 0 ||
				commit.changes(caches.switches).length > 0 ||
				commit
					.changes(caches.persons)
					.some(({ before, after }) => before?.owner !== after?.owner || before?.name !== after?.name) ||
				commit
					.changes(caches.workspaces)
					.some(
						({ before, after }) =>
							before?.private !== after?.private ||
							before?.parent !== after?.parent ||
							before?.name !== after?.name,
					)
			)
				requestAccess.set(uuidv7());
		});
		// Set by `open`, before the store goes live: its own members (writes, `answerOf`) run only once
		// live, so they read it set (`world!`); the handles other objects call may come before, so they ask
		// (`world?.`).
		let world: World | undefined;
		// The machine's owner, the person the `owner` mark names (whom the owner link signs in as), read once by `open`.
		// Kept, not read per use, only because the mark never changes: it is written once, at the first start, and nothing
		// writes it again. It is no cache of the owner flag, which several persons may have and which changes: that is
		// always read from the persons rows.
		let machineOwner: PersonId | undefined;
		// Ends the store attempt's follow of `pi.json`'s state.
		let detachConfig: (() => void) | undefined;
		// Opened before the store goes live (its caches loaded): Pi and the owner's person are made once. The World
		// works under the attempt's own context. Closed with the attempt: its watchers attach to the next World.
		self.open(
			async (ctx) => {
				machineOwner = await self.tx(async (tx) => {
					// Admissions can read the World as soon as it exists, so clear unverified memberships first.
					suspendPluginGroups(tx, t, []);
					const pi = await tree.ensurePi(tx);
					piId = pi;
					const owner = await people.ensureOwner(tx, runtime.value.machine.user);
					// The owner made at the first start holds Pi as Admin (target §11): the row the owner flag writes.
					if (owner.kind === "made")
						await roles.systemRow(tx, { kind: "owner", pi, person: { kind: "person", person: owner.person } });
					// The records of pushed values, before the first install compares them with the files.
					await pushRecords.load(tx);
					// Elevations past their end while the store was closed, gone before anything is served; their ends are
					// recorded here and told once the store is live (`startAll`: a job starts only then). No archive list is
					// open yet: none to tell of an archived one's end.
					await tellEnded(tx, await elevationWrites.expire(tx, epochNow(), { archivedUnder: new Set() }), EXPIRED);
					return owner.person;
				}, ctx);
				// `pi.json`'s state attached first and its first value installed before the World is made: no gap, and
				// nothing is served before a policy is in place. A later state installs only when it is newer.
				const attached = await runtime.value.config.attach(PiConfigFile)(
					{
						advance: (call) => {
							// The file's states, as the config reader publishes them (a follow observer sees values untyped).
							// A record removal's transaction runs under the store's live context once it is live.
							if (call.kind === "value") installConfig(call.value as PiConfigState, live ?? ctx);
						},
						end: () => {},
					},
					ctx,
				);
				if (attached === undefined) throw new Error("things: pi.json's state can't be followed");
				detachConfig = attached.detach;
				installConfig(attached.value, ctx);
				const catalog = () => catalogOf(kindTable(), workspaceKinds.value, policy.now!);
				world = new World(
					caches,
					{
						kinds: kindsNow,
						policy: () => policy.now!,
						catalog,
						marks: () => marksRegistry.value,
						summaries,
						selections: () => selectionsRegistry.value,
						verifiedGroupSource,
						// At the store's turn: the caches and the World's memos are those of every earlier commit.
						archived: (source, read) =>
							self.tx(async (tx) => {
								read.started();
								const found = await archivedRows(tx, t, world!.listReads(), source);
								read.depends(found.depends);
								return found.rows;
							}, ctx),
						clock: SYSTEM_CLOCK,
						machineOwner: () => machineOwner!,
					},
					ctx,
				);
				return world;
			},
			(opened) => {
				detachConfig?.();
				opened.close();
			},
		);
		// Admissions and lists read the World through this handle; writes stay in the store.
		self.contribute(AccessHandles, {
			get open() {
				return world?.open === true;
			},
			mayRespondToRequest: (head, person) => world !== undefined && requests.mayRespond(head, person),
			attach: async (workspace, caller, observer) => world?.attach(workspace, caller, observer),
			answer: async (workspace, thing, caller) => world?.answerNow(workspace, thing, caller),
			group: async (group, caller, observer) => world?.attachGroup(group, caller, observer),
			rows: async (source, observer) => world?.attachList(source, observer),
			value: async (source, observer) => world?.attachValue(source, observer),
			view: async (source, observer) => world?.attachView(source, observer),
			children: async (source, observer) => world?.attachChildren(source, observer),
			rolePlaces: async (source, observer) => world?.attachRolePlaces(source, observer),
			targetWorkspaces: async (source, observer) => world?.attachTargetWorkspaces(source, observer),
			targetThings: async (source, observer) => world?.attachTargetThings(source, observer),
			onPath: async (workspace, asker, observer) => world?.attachOnPath(workspace, asker, observer),
			line: async (workspace, observer) => world?.attachLine(workspace, observer),
			activity: async (workspace, observer) => world?.attachActivity(workspace, observer),
			kindPulse: async (kind, observer) => world?.attachKindPulse(kind, observer),
			movePulse: async (source, observer) => world?.attachMovePulse(source, observer),
			judged: async (thing, kind, observer) => world?.judged(thing, kind, observer),
			// Asked only once the handle is open: the World exists then.
			pi: () => world!.pi,
			archived: async (source, observer) => world?.attachArchived(source, observer),
		});
		// The store's own context while it is live: what effects after a commit and a kind's seeded thing run under.
		let live: Ctx<PiRoamPrincipal> | undefined;
		/**
		 * A transaction of a write a restore refuses (`restores.ts`): refused at its turn on the line, so one that began
		 * before a restore has committed and none after it runs. Every write of the store's data goes through it: `write`'s
		 * and the records'.
		 */
		const gated: Transact = (body, ctx) =>
			self.tx(async (tx) => {
				restores.value.refuseWrite();
				return body(tx);
			}, ctx);
		// The records of values pushed to the seeded kinds, written through the restore gate (`policy-records.ts`).
		const pushRecords = new PushRecords(self.table(PolicyPushed), gated);
		/**
		 * One write (`gated`): its transaction under `ctx`, its check (when given) decided in its commit step, the World
		 * following the commit before the write answers; then its effects (the file's head).
		 */
		const write = <R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Context, checked?: Checked): Promise<R> =>
			writeIn(gated, fn, ctx, checked);
		const writeRequest = <R>(fn: (tx: Tx) => Promise<R>, ctx: Context, permission?: Permission): Promise<R> =>
			afterRequestWrite(
				write(
					(tx) => {
						// Check authority before validating a raise and again when it commits.
						if (permission !== undefined && !permission.allowed(world!.rules)) throw permission.refusal();
						return fn(tx);
					},
					ctx,
					permission === undefined ? undefined : { permission },
				),
			);
		/**
		 * Begins a restore by kind `kind` on the line (every write before it has committed, every one after it refuses),
		 * answering its id. The transaction runs whatever the caller does, so a discarded one never leaves the gate up;
		 * a caller cancelled while it waited, or before the answer, hears nothing of the gate, so it is ended here. A
		 * caller still asks under a context nobody cancels (a lost answer would leave the gate up until the restart).
		 */
		const beginRestore = async (kind: KindName, ctx: Context): Promise<{ restore: RestoreId }> => {
			let restore: RestoreId | undefined;
			try {
				await self.tx(async () => {
					restore = restores.value.begin(kind);
				}, withoutAbortSignal(ctx));
			} catch (error) {
				if (restore !== undefined) endRestore(restore);
				throw error;
			}
			// Set by the transaction's callback, which ran (it answered).
			const begun = restore!;
			if (ctx.abortSignal?.aborted === true) {
				endRestore(begun);
				throw ctx.abortSignal.reason;
			}
			restoring.set(true);
			return { restore: begun };
		};
		/** Ends restore `restore` at the gate (`restoring` follows it); whether it was the one under way. */
		const endRestore = (restore: RestoreId): boolean => {
			const ended = restores.value.end(restore);
			restoring.set(restores.value.active());
			return ended;
		};
		/**
		 * `write` through `transact`: `gated` for every write but the cleanup of work begun before a restore. A write
		 * whose workspace changes were queued for other handlers than those contributed at its commit is made again
		 * (`OWNERS_CHANGED`): a handler contributed meanwhile gets the change, or its catch-up read sees it.
		 */
		const writeIn = async <R>(
			transact: Transact,
			fn: (tx: Tx, changes: Changes) => Promise<R>,
			ctx: Context,
			checked?: Checked,
		): Promise<R> => {
			for (;;) {
				try {
					return await writeOnce(transact, fn, ctx, checked);
				} catch (error) {
					if (error !== OWNERS_CHANGED) throw error;
				}
			}
		};
		/** One try of `writeIn`. */
		const writeOnce = async <R>(
			transact: Transact,
			fn: (tx: Tx, changes: Changes) => Promise<R>,
			ctx: Context,
			checked?: Checked,
		): Promise<R> => {
			const retired: Retired[] = [];
			const removedPersons: PersonId[] = [];
			const archivedUnder = new Set<WorkspaceId>();
			const archivedRemoved = new Set<WorkspaceId>();
			const cut = new Set<WorkspaceId>();
			const result = await transact(async (tx) => {
				if (checked !== undefined) checks.put(tx, checked);
				const retiring: Retiring = {
					sources: new Set(),
					things: new Set(),
					groups: new Set(),
					workspaces: new Set(),
				};
				const changes: Changes = {
					retired,
					removedPersons,
					cut: [],
					cleared: [],
					archivedUnder,
					archivedRemoved,
					retiring,
					workspaceChanges: [],
				};
				const result = await fn(tx, changes);
				// The cleanup's last step, once all the write retires is known: the persons its sources made.
				await cleanup.settle(tx, changes);
				if (changes.cut.length > 0 || removedPersons.length > 0) {
					const departing = new Set<WorkspaceId>();
					for (const { workspace } of changes.cut) {
						departing.add(workspace);
						const root = caches.workspaces.get({ workspace });
						if (root !== undefined)
							for (const line of caches.workspaces.index("under").get(root.pathText).values())
								departing.add(line.workspace);
					}
					await requests.departing(tx, departing, removedPersons);
				}
				// What runs after the commit, started with it: the removed things' delete hooks, the removals of cut
				// workspaces, the tellings of cleared ones, the plugins' steps for the removed persons, and their handlers
				// of what the write archived, restored or cleared.
				for (const row of retired) lifecycle.retireIn(tx, row);
				for (const line of changes.cut) {
					// The agents elevated at the root told now, by its name, which its line's cut leaves nowhere else: their
					// elevations go with the cut, so no end of theirs comes after it (the sweep tells those below).
					const ended = await elevationWrites.at(tx, line.workspace);
					await tellEnded(tx, ended, REMOVED, line.name);
					elevationWrites.removeRows(tx, ended);
					removal.removeIn(tx, { workspace: line.workspace, kind: line.kind });
					cut.add(line.workspace);
				}
				for (const workspace of changes.cleared) removal.goneIn(tx, workspace);
				if (removedPersons.length > 0) personsRemoved.removedIn(tx, removedPersons);
				await workspaceTellings.queueIn(tx, changes.workspaceChanges);
				return result;
			}, ctx);
			if (cut.size > 0 || removedPersons.length > 0) requestWritten();
			// The archived lists the write changed, which no cache tells: asked now, after its commit.
			if (archivedUnder.size > 0) world?.archivedChanged(archivedUnder);
			if (archivedRemoved.size > 0) world?.archivedRemoved(archivedRemoved);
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
			// The cleanup of a removal committed before any restore began: a restore never holds it up.
			clear: async (clearing, ctx) => {
				let requestsGone = false;
				const archived = await writeIn(
					self.tx.bind(self),
					async (tx, changes) => {
						// The agents elevated at it told, read before the clear deletes them (a cut root's were told at its
						// cut; its own agents' elevations elsewhere go with their session: nobody to tell).
						await tellEnded(tx, await elevationWrites.at(tx, clearing.workspace), REMOVED);
						// Its requests, and what it renewed if it is a session (`ElevationApprovals`).
						requestsGone = await requests.clearWorkspace(tx, clearing.workspace);
						return tree.clear(tx, changes, clearing);
					},
					ctx,
				);
				// A deleted request need not have supplied the Inbox's newest recipient revision. No change of access.
				if (requestsGone) requestDeletions.set(uuidv7());
				return archived;
			},
			sweptArchived: () => world?.archivedSwept(),
			hooks,
			workspaceGoneNames: () =>
				[...hooks.value].filter(([, { value }]) => value.workspaceGone !== undefined).map(([name]) => name),
			workspaceGoneOf: (kind) => hooks.value.get(kind)?.value.workspaceGone,
			incarnation,
			calls,
		});
		const lifecycle = serveLifecycle(self, {
			hooks,
			deleteOf: (row) => deleteOf(hooks.value, row),
			cleanups,
			recordOwners: (thing, ctx) => self.tx((tx) => records.owners(tx, thing), ctx),
			incarnation,
			calls,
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
			calls,
			// A job's finish runs on the live store (`live` set as it went live), under no context of its own.
			count: (name) => live!.telemetry.metrics?.counter(name).add(1),
		});
		const keyed = new KeyedMakes({
			// A make runs once the store is live: Pi is there.
			pi: () => world!.pi,
			runs: [...pendingRun.runs, lifecycle.running],
			standing: async (thing, ctx) => {
				const row = await self.tx((tx) => tx.get(t.things, { thing }), ctx);
				if (row === undefined) return "none";
				return row.archivedAt === NOT_ARCHIVED ? "live" : "archived";
			},
		});
		const makeStore: MakeStore = {
			kinds: () => kinds.value,
			workspaceKinds: () => workspaceKinds.value,
			hooks: () => hooks.value,
			write: (fn, ctx, checked) => write(fn, ctx, checked),
			refuseWrite: () => restores.value.refuseWrite(),
			makeRefusal: async (workspace, caller, kind) => world!.makeRefusalNow(workspace, caller, kind),
			configCurrent: (file, generation) => runtime.value.config.current(file, generation),
			policy: () => policyNow(snapshot),
			asServer: (fn, context) => runtime.value.host.root(fn, context),
			tree,
			pending: pendingRun,
		};
		/**
		 * A kept make's live step (`keyed-make.ts`, `kept.ts`): one server write whose body holds the store's line from its
		 * start through its commit. The thing must be its keeper's from its file in Pi (else `keptOtherwise`); its layer
		 * is written only when the claim's differs, at the commit only while the claim's generation is current.
		 */
		const keptLive =
			(claim: KeptClaim): LiveStep =>
			(thing, ctx) =>
				write(async (tx) => {
					const row = await tx.get(t.things, { thing });
					if (row === undefined || row.archivedAt !== NOT_ARCHIVED) return "gone";
					const place = await tx.get(t.places, { thing });
					if (
						place?.workspace !== world!.pi ||
						row.fixed ||
						row.keptBy !== claim.keeper ||
						row.keptFile !== claim.file
					)
						throw keptOtherwise(thing);
					// Unchanged: no check, nothing written.
					if (row.keptLayer === claim.layer) return "live";
					tx.check(() => {
						if (!makeStore.configCurrent(claim.file, claim.generation)) throw staleConfig(claim.file);
					});
					tx.update(t.things, { thing }, { keptLayer: claim.layer });
					return "live";
				}, ctx);
		const seeding = new OneSeeding({
			kinds: () => kinds.value,
			read: (fn, ctx) => self.tx(fn, ctx),
			make: makeStore,
			seeded: (kind, thing) => {
				// Bound into its lock's gate before any pusher hears of it: from now on only this thing is frozen.
				applyLocks(policy.seedMade(kind, thing));
				if (seeds.value[kind] !== thing) seeds.set({ ...seeds.value, [kind]: thing });
			},
		});
		const personsRemoved = servePersonsRemoved(self, { steps: personsRemovedSteps, incarnation });
		const workspaceTellings = serveWorkspaceChanges(self, {
			handlers: workspaceChangeHandlers,
			archivedOf: (workspaces, ctx) => archivedOf(q, workspaces, ctx),
			root: (fn, context) => runtime.value.host.root(fn, context),
			incarnation,
		});
		const deliveries = serveRequestDeliveries(self, {
			incarnation,
			available: ({ delivery }, ctx) =>
				gated(
					(tx) =>
						delivery.kind === "elevation"
							? elevationEnds.pending(tx, delivery.id)
							: requests.deliveryPending(tx, delivery),
					ctx,
				),
			chosen: (id, ctx) => gated((tx) => elevationEnds.chosen(tx, id), ctx),
			choose: (id, chosen, ctx) => gated((tx) => elevationEnds.conversation(tx, id, chosen), ctx),
			resolve: ({ delivery }, ctx) =>
				gated(
					(tx) =>
						delivery.kind === "elevation"
							? elevationEnds.notice(tx, delivery.id, world!.listReads())
							: requests.resolveDelivery(tx, delivery),
					ctx,
				),
			acknowledge: ({ delivery }, result, ctx) =>
				gated(async (tx) => {
					if (delivery.kind === "elevation") elevationEnds.told(tx, delivery.id);
					else await requests.acknowledgeDelivery(tx, delivery, result);
				}, ctx),
		});
		const requests: RequestStore = new RequestStore(
			self,
			requestForms,
			() => world!.listReads(),
			() => requestTypes.value,
			deliveries,
			{ checks, elevations: elevationWrites },
			thingRequestKinds(
				() => kinds.value,
				() => interfaces.value,
			),
		);
		const runsFacts = new RunsFacts(t, caches, () => kinds.value);
		const runsPass = new RunsPass({
			t,
			read: (fn, ctx) => self.tx(fn, ctx),
			kinds: () => kinds.value,
			hooks: () => hooks.value,
		});
		// The pass of what things run, one routine: its first call as the store goes live, over every kind, then once per
		// ask, over the kinds the asks named since the last pass began (folded).
		let passOver: PassOver = EVERY_KIND;
		const passAsked = self.writable(0);
		const askPass = (over: PassOver) => {
			passOver = RunsPass.folded(passOver, over);
			passAsked.set(passAsked.value + 1);
		};
		self.on(passAsked, (_asked, ctx) => {
			const over = passOver;
			passOver = NOTHING_ASKED;
			return runsPass.run(over, ctx);
		});
		self.onLive(async (ctx) => {
			// Live first: what arrives while the store goes live (a reload, a job's wake) finds it live, never a gap.
			live = ctx;
			world?.views.redeclaredFor(notifySummaries(ctx));
			// The ends the open recorded (or an earlier run's, still to tell), their deliveries started.
			await write((tx) => elevationEnds.startAll(tx), ctx);
			await seeding.all(ctx);
		});
		self.onLive((ctx) => {
			// Use the routine's lifetime signal, not its call: an idle timer must not hold up the old World's reload.
			// The loop takes no ctx.get references. An in-flight transaction is still fenced by the store's attempt.
			void runDeadlines(
				requestWrites,
				restoring,
				(turn) => self.tx((tx) => requests.deadline(tx), turn),
				async (deadline, turn) => {
					try {
						await gated((tx) => requests.applyDeadline(tx, deadline, turn), turn);
					} catch (error) {
						if (!isRestoreRefusal(error)) throw error;
					}
				},
				"request deadlines",
				ctx,
			).catch((error: unknown) => {
				if (ctx.abortSignal?.aborted !== true) reportError("things: applying request deadlines", error, ctx);
			});
		});
		self.onLive((ctx) => {
			// The elevations' ends (target §11): each a write at its `until`, the timer armed for the nearest one and
			// read again after every commit that changed the elevations (as the request deadlines' loop above).
			void runDeadlines(
				elevationsChanged,
				restoring,
				async (turn) => {
					const at = await self.tx((tx) => elevationWrites.nextEnd(tx), turn);
					return at === undefined ? null : { at };
				},
				async (_due, turn) => {
					try {
						await write(
							async (tx, changes) =>
								await tellEnded(tx, await elevationWrites.expire(tx, epochNow(), changes), EXPIRED),
							turn,
						);
					} catch (error) {
						if (!isRestoreRefusal(error)) throw error;
					}
				},
				"elevations' ends",
				ctx,
			).catch((error: unknown) => {
				if (ctx.abortSignal?.aborted !== true) reportError("things: applying elevations' ends", error, ctx);
			});
		});
		// The kinds and the interfaces' owners now, installed as the World's snapshot and the policy's together, on every
		// path that sees them (no `ThingBlocks` watcher keeps a judgement of the registration before); answers whether
		// they changed (the World then asked every view and resolved its views again).
		const installKinds = (): boolean => {
			const snapshot = kinds.value;
			const owners = interfaces.value;
			// The registries tell their value as the store goes live too: the snapshot in use changes nothing.
			if (snapshot === kindTable() && owners === ownerTable()) return false;
			const ownersChanged = owners !== ownerTable();
			installed = snapshot;
			installedOwners = owners;
			// The policy over the new kinds installed before the World answers with them (an interface's owner changed:
			// compiled again, whether policy may restrict its kinds being its owner's): a new registration of a locked
			// kind is gated in its first answer, never offered or answered ungated in between.
			const change = ownersChanged ? policy.interfacesChanged() : policy.resolveAgain();
			lookup = undefined;
			world?.kindsChanged();
			applyPolicy(change);
			requestAccess.set(uuidv7());
			return true;
		};
		// The kinds' seeded things made (a kind loaded may bring one; a restore's end: those it refused), then what things
		// run settled: once per ask, folded, under the routine's own context (a seeded kind's `making` may `ctx.get`, so
		// never the context of a routine that already returned, such as `onLive`'s). The store's going live seeds by
		// itself (`onLive`), so the first call (nothing asked yet) does nothing.
		const seedAsked = self.writable<SeedAsks>(NO_SEED_ASKS);
		let seededFor = NO_SEED_ASKS;
		self.on(seedAsked, async ({ value: asked }, ctx) => {
			const done = seededFor;
			seededFor = asked;
			if (live === undefined) return;
			if (asked.restores !== done.restores) await seeding.afterRestore(ctx);
			if (asked.kinds !== done.kinds) await seeding.all(ctx);
			if (asked !== done) askPass(EVERY_KIND);
		});
		// A plugin loaded, reloaded or removed: the summaries judged, the new kinds installed (ticks read anew, every
		// view asked again, the World's views resolved again) and the policy with them, synchronously, so no other
		// routine finds the two judging by different registrations; a kind's seeded thing made in the routine above (a
		// delete waiting for the kind wakes on the registries itself, in its job).
		self.on(kinds, (_kinds, ctx) => {
			const summariesChanged = notifySummaries(ctx);
			if (!installKinds()) world?.views.redeclaredFor(summariesChanged);
			if (live !== undefined) seedAsked.set({ ...seedAsked.value, kinds: seedAsked.value.kinds + 1 });
		});
		// Like kind forms, this records registrations, not a request write that a restore must refuse.
		self.on(requestTypes, async (_change, ctx) => {
			await self.tx(async (tx) => {
				for (const { value: type } of requestTypes.value.values()) {
					// The internal declaration's raise, not the plugin registry, owns its recorded form.
					if (type.name === AskRole.name || type.name === AskElevation.name || type.name === ThingRequestForm.name)
						continue;
					const recorded = await tx.get(requestForms, { type: type.name });
					if (recorded === undefined || type.version > recorded.version) {
						tx.put(requestForms, { type: type.name, version: type.version, fingerprint: type.fingerprint });
					} else if (!requestFormAllows(type, recorded)) {
						reportError(
							`things: incompatible request declaration for ${type.name}`,
							new Error("Keep the recorded schema and version, or raise the version and supply migrations."),
							ctx,
						);
					}
				}
			}, ctx);
			requestAccess.set(uuidv7());
		});
		// A kind's hooks changed (what its things run): the declarations resolved again.
		self.on(hooks, () => applyPolicy(policy.resolveAgain()));
		// A keeper's declarations, or a switch's locked keeps, changed: resolved and installed at once (a withdrawn
		// declaration blocks in the change that withdraws it).
		self.on(declarations, () => applyPolicy(policy.resolveAgain()));
		self.on(lockedKeeps, () => applyPolicy(policy.resolveAgain()));
		// An interface's owner registered, gone or replaced: what each kind is listed as implementing (answers, the
		// interfaces' Make offers) follows it, installed as the kinds are, the policy compiled again with it.
		self.on(interfaces, () => void installKinds());
		// A mark declared or gone: the views naming marks resolve again.
		self.on(marksRegistry, () => world?.views.redeclared());
		self.on(selectionsRegistry, () => world?.selectionsChanged());
		// A roster's offers change even when no memberships or names did (for example an empty group).
		self.on(groupSources, () => world?.groupSourcesChanged());
		self.on(groupSources, async (_change, ctx) => {
			// Suspension is access maintenance, not a roster write: it still runs during a restore.
			await self.tx(
				async (tx) =>
					suspendPluginGroups(
						tx,
						t,
						Array.from(groupSources.value.values(), ({ value }) => value),
					),
				ctx,
			);
		});
		// A workspace kind registered or gone: its summary judged, the World's catalog follows it (and resolves its
		// views again).
		self.on(workspaceKinds, (_kinds, ctx) => {
			const summariesChanged = notifySummaries(ctx);
			world?.catalogChanged(summariesChanged);
			applyPolicy(policy.resolveAgain());
		});
		return {
			...q,
			...requests.queries(self),
			requestAccessRevision: self.derive([requestAccess], ([revision]) => revision),
			requestDeletions: self.derive([requestDeletions], ([revision]) => revision),
			inboxPage: ({ person, ...args }, ctx) => self.tx((tx) => requests.page(tx, person, args), ctx),
			inboxActionablePage: ({ person, ...args }, ctx) =>
				self.tx((tx) => requests.actionablePage(tx, person, args), ctx),
			inboxCount: ({ person }, ctx) => self.tx((tx) => requests.count(tx, person), ctx),
			sessionRequestPage: ({ session, page }, ctx) => self.tx((tx) => requests.pageSession(tx, session, page), ctx),
			readSessionRequest: ({ session, request }, ctx) =>
				self.tx((tx) => requests.readSession(tx, session, request), ctx),
			raiseSessionRequest: ({ session, ask }, ctx) => {
				const caller = { kind: "agent", session } as const;
				const permission: Permission = {
					allowed: (asks) => {
						const who = asks.who(caller);
						const own = asks.roleAt(who, session).role;
						if (own === "none" || !reaches(own, participant)) return false;
						// An elevation is the exception: it may ask above the session without already holding a role there.
						const at = ask.workspace ?? session;
						if (at === session || ask.type === AskElevation.name) return true;
						const target = asks.roleAt(who, at).role;
						return target !== "none" && reaches(target, participant);
					},
					refusal: () =>
						forbidden("things: the asking session is unavailable", { message: messages.message("notGiven") }),
				};
				return writeRequest((tx) => requests.raiseSession(tx, session, ask), ctx, permission);
			},
			withdrawSessionRequest: ({ session, request }, ctx) =>
				writeRequest((tx) => requests.withdrawSession(tx, session, request), ctx),
			raise: async ({ caller, ...args }, ctx) => {
				if (
					caller !== undefined &&
					(caller.kind !== "person" || args.by.kind !== "person" || args.by.person !== caller.person)
				)
					throw forbidden("things: Workspace.raise must come from the person asking", {
						message: messages.message("notGiven"),
					});
				const permission = permitted(caller, (person) => tickCheck(args.workspace, "request", person));
				return writeRequest((tx) => requests.raise(tx, args), ctx, permission);
			},
			readRequest: ({ request, person, at }, ctx) => self.tx((tx) => requests.read(tx, request, person, at), ctx),
			answerRequest: async ({ request, person, answer }, ctx) => {
				const turn = await write((tx) => requests.answer(tx, request, person, answer), ctx);
				if (turn.kind === "recorded") {
					requestWritten();
					return turn.outcome;
				}
				// Make prepares outside the Things transaction. Its final write rechecks and settles the same request.
				return afterRequestWrite(
					makeFromRequest(
						makeStore,
						turn.workspace,
						person,
						turn.answer,
						(tx, thing) => requests.completeThing(tx, request, person, turn.answer, thing),
						ctx,
					),
				);
			},
			declineRequest: ({ request, person, why }, ctx) =>
				writeRequest((tx) => requests.decline(tx, request, person, why), ctx),
			withdrawRequest: ({ request, person }, ctx) =>
				writeRequest((tx) => requests.withdraw(tx, request, person), ctx),
			markRuns: ({ thing }, ctx) => write((tx) => runsFacts.mark(tx, thing), ctx),
			settleRuns: ({ thing, token, current }, ctx) =>
				write((tx) => runsFacts.settle(tx, thing, token, current), ctx),
			judgedRow: async ({ thing }) => runsFacts.judgedRow(thing),
			make: ({ key, kept, ...args }, ctx) => {
				if (args.fixed && (args.caller !== undefined || args.workspace !== world!.pi || key !== undefined))
					throw invalid("args", "things: a fixed make requires server code, Pi as its workspace, and no key");
				if (args.prepared !== undefined && args.caller !== undefined)
					throw invalid("args", "things: a prepared value is server code's, with no caller");
				if (kept !== undefined && (args.caller !== undefined || args.workspace !== world!.pi || key === undefined))
					throw invalid(
						"args",
						"things: a kept make requires server code, Pi as its workspace, and a key (a fixed one has none)",
					);
				if (key === undefined) return make(makeStore, { ...args, makes: "thing" }, ctx);
				// A keyed make claims its key before `make` runs: refused before the claim, as `make` refuses at its entry.
				restores.value.refuseWrite();
				const request = { ...args, ...(kept === undefined ? {} : { kept }), makes: "thing" } as const;
				return keyed.make(
					args.kind,
					key,
					(thing) => make(makeStore, { ...request, thing }, ctx),
					kept === undefined ? ANSWER_LIVE : keptLive(kept),
					ctx,
				);
			},
			makeWorkspace: (args, ctx) => make(makeStore, { ...args, makes: "workspace" }, ctx),
			remove: ({ caller, kept, ...args }, ctx) => {
				if (kept !== undefined && caller !== undefined)
					throw invalid("args", "things: a kept removal is server code's, with no caller");
				return write(
					(tx, changes) => tree.remove(tx, changes, args),
					ctx,
					guarded(
						caller,
						(c) =>
							allOf(
								tickCheck(args.workspace, "move", c),
								placeCheck(args.workspace, args.thing, c, (asks) =>
									livesAt(asks.reads, args.workspace, args.thing),
								),
							),
						(asks) => {
							// A keeper's removal, at the commit: still its keeper's from its file (gone counts as changed), and
							// its file's state still the one it was decided from.
							if (kept !== undefined) {
								const row = asks.reads.things.get({ thing: args.thing });
								if (row === undefined || row.keptBy !== kept.keeper || row.keptFile !== kept.file)
									throw keptChanged(args.thing);
								if (!makeStore.configCurrent(kept.file, kept.generation)) throw staleConfig(kept.file);
							}
							removeRefusal(asks.reads, args, caller);
							// Every removal, server code's too: a thing a locked switch keeps stays (target §4, "Policy").
							const held = keptRefusal(policy.now!, args.thing, "thing");
							if (held !== undefined) throw held;
						},
					),
				);
			},
			move: ({ caller, ...args }, ctx) => {
				// What a move acts on: a thing living where it moves from.
				const from = (asks: Asks) => livesAt(asks.reads, args.from, args.thing);
				return write(
					(tx) => tree.move(tx, args),
					ctx,
					guarded(
						caller,
						(c) =>
							allOf(
								moveCheck(args, c),
								placeCheck(args.from, args.thing, c, from),
								placeCheck(args.workspace, args.thing, c, from),
							),
						(asks) => moveRefusal(asks.reads, treeKinds, args),
					),
				);
			},
			setArchived: ({ caller, archived, ...args }, ctx) => {
				const permission = permitted(caller, (c) => tickCheck(args.parent, "move", c));
				const check = (tx: Tx) => (checked: Checked) => checks.put(tx, checked);
				// A caller's archive takes no thing a locked switch keeps, live or archived below already; server code's may
				// (target §4, "Policy").
				if (archived)
					return afterRequestWrite(
						keptWrite(async (tx, changes) => {
							const kept = permission === undefined ? NOTHING_KEPT : await keptInside(tx, args.workspace);
							const { after, workspaces } = await archive.archive(
								tx,
								args,
								permission,
								check(tx),
								kept,
								changes,
							);
							if (workspaces.length > 0) await requests.departing(tx, new Set(workspaces), []);
							return after;
						}, ctx),
					);
				const restored = write(async (tx, changes) => {
					// The elevations past their end first (index `by_until`): a restore brings none back, and the archive
					// lists they leave are told (`expire`); its plan leaves out those ended by the same time.
					const now = epochNow();
					await tellEnded(tx, await elevationWrites.expire(tx, now, changes), EXPIRED);
					return archive.restore(tx, args, permission, check(tx), changes, now);
				}, ctx);
				// The rows a restore brings back were skipped by the pass while archived: what they run is settled now, by a
				// pass over the kinds of those still to settle (none: no pass).
				return restored.then(({ after, things }) => {
					const kinds = new Set<KindName>();
					for (const thing of things) {
						const row = caches.things.get({ thing });
						if (row !== undefined && row.runsState !== SET) kinds.add(row.kind);
					}
					if (live !== undefined && kinds.size > 0) askPass({ kind: "kinds", kinds });
					return after;
				});
			},
			moveWorkspace: ({ caller, ...args }, ctx) =>
				write(async (tx) => {
					// Read at its turn, decided by its check at the commit step (Move at both ends, then the structure over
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
			beginRestore: ({ kind }, ctx) => beginRestore(kind, ctx),
			endRestore: async ({ restore }) => {
				if (!endRestore(restore)) return null;
				stuck.set(null);
				// What the store holds may differ from what each lock verified: every lock gated and verified again.
				applyPolicy(policy.restored());
				// The records of fields gone from the files whose delete the restore's gate refused.
				if (live !== undefined) {
					const ctx = live;
					pushRecords.dropRemoved(ctx).catch((error: unknown) => {
						if (!isRestoreRefusal(error))
							reportError("things: the records of fields gone from pi.json", error, ctx);
					});
				}
				// The seeded things a restore refused are made now (a kind loaded meanwhile is usable at once), and what the
				// restored things run is settled.
				if (live !== undefined) seedAsked.set({ ...seedAsked.value, restores: seedAsked.value.restores + 1 });
				return null;
			},
			markRestoreStuck: async ({ restore, problem }) => {
				if (!restores.value.underWay(restore)) throw invalid("args", `things: restore ${restore} is not under way`);
				stuck.set(problem);
				return null;
			},
			stuckRestore: self.derive([stuck], ([now]) => now),
			restoring: self.derive([restoring], ([now]) => now),
			lockRequests: self.derive([lockRequests], ([now]) => now),
			seeds: self.derive([seeds], ([now]) => now),
			pushStep: async ({ kind, generation, claim }, ctx) => {
				if (generation !== policy.now?.compiled.generation) return null;
				await pushRecords.beginStep(kind, generation, claim, ctx);
				try {
					// A newer generation installed while an older step ran: this one is stale.
					if (generation !== policy.now?.compiled.generation) {
						pushRecords.endStep(kind, claim);
						return null;
					}
					await pushRecords.flush(kind, ctx);
					// A caller gone meanwhile gets no answer: its claim goes now (it ends it too, by its name).
					ctx.abortSignal?.throwIfAborted();
				} catch (error) {
					pushRecords.endStep(kind, claim);
					throw error;
				}
				return { records: Object.fromEntries(pushRecords.of(kind)) };
			},
			endPushStep: async ({ kind, claim }) => {
				pushRecords.endStep(kind, claim);
				return null;
			},
			clearPushed: async ({ kind, fields }, ctx) => {
				await pushRecords.clear(kind, fields, ctx);
				return null;
			},
			setPushed: async ({ kind, values, generation }, ctx) => {
				// The schema's `unknown()` is any JSON value: wire input is JSON.
				await pushRecords.set(kind, new Map(Object.entries(values as Record<string, JsonValue>)), generation, ctx);
				return null;
			},
			bindLock: async ({ kind, serial, seed, values }) => {
				applyLocks(
					policy.bindLock(kind, serial, seed, new Map(Object.entries(values as Record<string, JsonValue>))),
				);
				return null;
			},
			settleLock: async ({ kind, serial, outcome }) => {
				const settled =
					outcome.kind === "read"
						? { kind: "read" as const, read: new Map(Object.entries(outcome.read as Record<string, JsonValue>)) }
						: outcome;
				const { change, taken } = policy.settleLock(kind, serial, settled);
				applyLocks(change);
				return taken;
			},
			expireLock: async ({ kind, serial, since, why }) => {
				applyLocks(policy.expireLock(kind, serial, since, why));
				return null;
			},
			reportPush: async ({ kind, generation, fields, why }) => {
				// A step of an older generation reports nothing: its entries were judged against another file.
				if (generation !== policy.now?.compiled.generation) return null;
				pushes.set(kind, { generation, fields, why });
				reportValues();
				return null;
			},
			policyValues: self.derive([policyValues], ([now]) => now),
			// The live row in memory: one keyed read of the cache, no transaction.
			keptOf: async ({ thing }) => {
				const row = caches.things.get({ thing });
				return row === undefined ? null : keptFromColumns(row);
			},
			policyReport: self.derive([report], ([now]) => now),
			madePending: pendingRun.madePending(self),
			rename: ({ thing, name, from }, ctx) =>
				write((tx) => tree.rename(tx, thing, name), ctx, renameChecked(thing, from)),
			setView: ({ thing, view, from }, ctx) =>
				write((tx) => tree.setView(tx, thing, view), ctx, renameChecked(thing, from)),
			renameWorkspace: ({ workspace, name, caller }, ctx) =>
				write(
					(tx) => tree.renameWorkspace(tx, workspace, name),
					ctx,
					guarded(
						caller,
						(c) => tickCheck(workspace, "rename", c),
						(asks) => liveRefusal(asks.reads, workspace),
					),
				),
			setOpensWith: ({ workspace, opensWith, caller }, ctx) =>
				write(
					(tx) => tree.setOpensWith(tx, workspace, opensWith),
					ctx,
					guarded(
						caller,
						(c) => tickCheck(workspace, "rename", c),
						(asks) => liveRefusal(asks.reads, workspace),
					),
				),
			removeWorkspace: async ({ workspace, parent, caller }, ctx) => {
				await keptWrite(async (tx, changes) => {
					const permission =
						parent === undefined ? undefined : permitted(caller, (c) => tickCheck(parent, "move", c));
					// A caller's removal takes no thing a locked switch keeps (target §4, "Policy").
					const kept = permission === undefined ? NOTHING_KEPT : await keptInside(tx, workspace);
					// What the cut read on disk decides its refusal, after the caller's Move there.
					const refusal = await tree.cut(tx, changes, workspace, parent);
					checks.put(tx, {
						permission,
						structure: () => {
							if (refusal !== null) throw refusal;
							kept();
						},
					});
					return null;
				}, ctx);
				return null;
			},
			setSwitch: ({ caller, ...args }, ctx) =>
				write(
					(tx) => tree.setSwitch(tx, args),
					ctx,
					guarded(
						caller,
						(c) =>
							allOf(
								tickCheck(args.workspace, "hide", c),
								placeCheck(args.workspace, args.item.thing, c, (asks) =>
									comesDownTo(asks, args.workspace, args.item.thing),
								),
							),
						// A check runs in a write's commit, so once the store is live: the policy is installed then.
						(asks) => switchRefusal(asks, args, policy.now!),
					),
				),
			setDefaults: ({ caller, ...args }, ctx) =>
				write(
					(tx) => tree.setDefaults(tx, args),
					ctx,
					guarded(
						caller,
						(c) => tickCheck(args.workspace, "hide", c),
						(asks) => liveRefusal(asks.reads, args.workspace),
					),
				),
			setPrivate: ({ caller, ...args }, ctx) =>
				write(
					(tx) => tree.setPrivate(tx, args),
					ctx,
					guarded(
						caller,
						(c) => shareCheck({ workspace: args.workspace }, c),
						(asks) => {
							liveRefusal(asks.reads, args.workspace);
							if (!args.private) openRefusal(asks.reads, args.workspace);
						},
					),
				),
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
			setRole: ({ caller, workspace, thing, party, role, extras = [], source, by }, ctx) => {
				const row: RoleRowArgs = { at: thing ?? workspace, party, role, extras, source, by };
				return write(
					(tx) => roles.put(tx, row),
					ctx,
					guarded(caller, roleWriteCheck({ workspace, thing }, party), (asks) =>
						roleWriteRefusal(asks, { workspace, thing }, row),
					),
				);
			},
			setRung: ({ caller, workspace, thing, party, role, source, by }, ctx) => {
				// The row as staged, which the check reads at the write's turn.
				let row: RoleRowArgs | undefined;
				return write(
					async (tx) => {
						const kept =
							role === "none" ? [] : (await roles.held(tx, world!.rules, { workspace, thing }, party)).extras;
						row = { at: thing ?? workspace, party, role, extras: kept, source, by };
						return roles.put(tx, row);
					},
					ctx,
					guarded(caller, roleWriteCheck({ workspace, thing }, party), (asks) =>
						roleWriteRefusal(asks, { workspace, thing }, row!),
					),
				);
			},
			setRoleExtra: ({ caller, workspace, thing, party, extra, on, source, by }, ctx) => {
				const target = { workspace, thing };
				// What the write found and the row it puts (none when nothing changes), which the check reads at its turn.
				let held: HeldRole | undefined;
				let row: RoleRowArgs | undefined;
				return write(
					async (tx) => {
						held = await roles.held(tx, world!.rules, target, party);
						// No role to add one to (the check refuses it), or the role already as asked: no row.
						if (held.role === "none" || held.extras.includes(extra) === on) return null;
						const rest = held.extras.filter((name) => name !== extra);
						row = {
							at: thing ?? workspace,
							party,
							role: held.role,
							extras: on ? [...rest, extra] : rest,
							source,
							by,
						};
						return roles.put(tx, row);
					},
					ctx,
					guarded(caller, roleWriteCheck(target, party), (asks) => {
						if (held!.role === "none") throw noRoleThere(party, thing ?? workspace);
						// The role named, on or off alike: offered there, or held by the party's own row there.
						extrasRefusal(asks, target, party, [extra]);
						if (row !== undefined) roleWriteRefusal(asks, target, row);
					}),
				);
			},
			unsetRole: ({ caller, workspace, thing, party }, ctx) =>
				write(
					async (tx) => roles.remove(tx, thing ?? workspace, party),
					ctx,
					guarded(
						caller,
						(c) => shareCheck({ workspace, thing }, c),
						(asks) => roleRowRefusal(asks.reads, rowAt(workspace, thing), party),
					),
				),
			elevate: ({ workspace, party, until, by, request = NO_REQUEST }, ctx) =>
				write((tx) => elevationWrites.put(tx, { at: workspace, party, by, until, request }), ctx, {
					structure: (asks) => {
						liveRefusal(asks.reads, workspace);
						roleRowRefusal(asks.reads, { kind: "workspace", workspace }, party);
						elevationRefusal(asks.reads, party, until, epochNow());
					},
				}),
			takeBack: ({ caller, workspace, party }, ctx) =>
				write(
					async (tx) => {
						const ended = await elevationWrites.remove(tx, workspace, party);
						// The agents dropping their own know it: told only of another's Take back.
						const own = caller?.kind === "agent" && party.kind === "agent" && caller.session === party.session;
						if (ended !== undefined && !own)
							await tellEnded(
								tx,
								[ended],
								caller?.kind === "person" ? { kind: "taken-back", by: caller.person } : TAKEN_BACK,
							);
						return null;
					},
					ctx,
					// Share at its place, which the elevated agents hold there by it: their own Take back passes.
					{ permission: permitted(caller, (c) => shareCheck({ workspace }, c)) },
				),
			createPerson: (args, ctx) => write((tx) => people.createPerson(tx, args), ctx),
			renamePerson: (args, ctx) => write((tx) => people.renamePerson(tx, args), ctx),
			syncPluginPeople: (args, ctx) =>
				write((tx, changes) => syncPluginPeople(tx, changes, t, people, cleanup, args), ctx),
			syncPluginGroups: (args, ctx) => {
				const key = managedByKey(pluginGroupManager(args.source));
				const registration = groupSources.value.get(key)?.value;
				return write(async (tx, changes) => {
					tx.check(() => {
						// A disconnect followed by a reconnect may keep the key, but not the contribution.
						if (registration === undefined || groupSources.value.get(key)?.value !== registration)
							throw invalid("args", "things: the group source disconnected");
					});
					return syncPluginGroups(tx, changes, t, cleanup, args);
				}, ctx);
			},
			removePerson: ({ caller, person }, ctx) =>
				write(
					(tx, changes) => cleanup.removePeople(tx, changes, [person]),
					ctx,
					guarded(caller, ownerCheck, (asks) => removableRefusal(asks.reads, { person })),
				),
			revokeDirectAccess: ({ caller, person }, ctx) =>
				write(
					(tx) => roles.revokeDirectAccess(tx, person),
					ctx,
					guarded(caller, ownerCheck, (asks) => revokeDirectAccessRefusal(asks.reads, person)),
				),
			setOwner: ({ caller, person, owner }, ctx) =>
				write(
					async (tx) => {
						if (!(await people.setOwner(tx, { person, owner }))) return null;
						const pi = world!.pi;
						const party = { kind: "person", person } as const;
						// The row at Pi comes and goes with the flag (target §11: only the flag changes it).
						return owner
							? roles.systemRow(tx, { kind: "owner", pi, person: party })
							: roles.remove(tx, pi, party);
					},
					ctx,
					guarded(caller, ownerCheck, (asks) => setOwnerRefusal(asks.reads, { person, owner }, machineOwner!)),
				),
			makeGroup: (args, ctx) => write((tx) => people.makeGroup(tx, args), ctx),
			makeWorkspaceGroup: ({ workspace, name, caller }, ctx) =>
				write(
					async (tx) => people.makeGroup(tx, { name, managedBy: { kind: "workspace", workspace } }),
					ctx,
					guarded(
						caller,
						(c) => shareCheck({ workspace }, c),
						(asks) => liveRefusal(asks.reads, workspace),
					),
				),
			addToGroup: ({ caller, ...args }, ctx) =>
				write(
					async (tx) => people.addToGroup(tx, args),
					ctx,
					guarded(
						caller,
						(c) =>
							allOf(
								managerCheck(args.group, c),
								offerCheck({ caller: c, party: { kind: "person", person: args.person } }),
							),
						(asks) => addToGroupRefusal(asks.reads, args),
					),
				),
			inviteLink: ({ workspace, invite, caller }, ctx) =>
				self.tx(async (tx) => {
					const shown = await invites.link(tx, workspace, invite);
					if (shown === undefined) return null;
					if (caller !== undefined) {
						const permission = linkCheck(workspace, shown, caller);
						if (!permission.allowed(world!.rules)) throw permission.refusal();
					}
					return shown.link;
				}, ctx),
			createInvite: ({ caller, ...args }, ctx) =>
				write(
					(tx) => invites.create(tx, args),
					ctx,
					guarded(
						caller,
						(c) =>
							allOf(shareCheck({ workspace: args.workspace, thing: args.target }, c), makeCheck(args.group, c)),
						(asks) => inviteRefusal(asks.reads, args),
					),
				),
			revokeInvite: ({ caller, ...args }, ctx) =>
				write(
					(tx, changes) => invites.revoke(tx, changes, args),
					ctx,
					guarded(
						caller,
						(c) => shareCheck({ workspace: args.workspace }, c),
						(asks) => revokeRefusal(asks, args, caller),
					),
				),
			redeemInvite: ({ link, person, name }, ctx) =>
				write(
					(tx) => invites.redeem(tx, link, redeemerOf(person, name), (checked) => checks.put(tx, checked)),
					ctx,
				).catch(refusedRedemption),
			spendInvite: ({ link, person }, ctx) => write((tx) => invites.spend(tx, link, person), ctx),
			setSourceGroups: (args, ctx) => write((tx) => people.setSourceGroups(tx, args), ctx),
			removeFromGroup: (args, ctx) => write((tx) => people.removeFromGroup(tx, args), ctx),
			removeMember: ({ caller, ...args }, ctx) =>
				write((tx) => people.removeMember(tx, args), ctx, managerChecked(caller, args.group)),
			renameGroup: ({ caller, ...args }, ctx) =>
				write(async (tx) => people.renameGroup(tx, args), ctx, managerChecked(caller, args.group)),
			removeGroup: ({ caller, workspace, group }, ctx) =>
				write(
					(tx, changes) => cleanup.removeGroup(tx, changes, group),
					ctx,
					guarded(
						caller,
						(c) => allOf(shareCheck({ workspace }, c), managerCheck(group, c)),
						(asks) => {
							liveRefusal(asks.reads, workspace);
							groupRefusal(asks.reads, { group });
						},
					),
				),
			machineOwner: async (_args, ctx) => {
				// The machine's owner stays an owner, so is never removed: their row is there.
				const [owner] = (await q.persons.one.page({ person: machineOwner! }, 1, ctx)).items;
				return { person: owner!.person, name: owner!.name };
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
					if (summaries.judge(args.kind, declared, live!)) {
						world?.views.redeclaredFor([args.kind]);
						world?.summariesChanged([args.kind]);
					}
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
			checkRecordThing: ({ thing }, ctx) => self.tx((tx) => records.checkThing(tx, thing), ctx),
			reserveRecord: (args, ctx) => gated((tx) => records.reserve(tx, args), ctx).catch(refusedRecordWrite),
			commitRecord: (args, ctx) => gated((tx) => records.commit(tx, args), ctx).catch(refusedRecordWrite),
			pendingRecord: ({ owner }, ctx) => self.tx((tx) => records.pending(tx, owner), ctx),
			cancelPendingRecord: (args, ctx) => gated((tx) => records.cancelPending(tx, args), ctx),
			recordIsBound: (args, ctx) => self.tx((tx) => records.isBound(tx, args), ctx),
			removeRecord: (args, ctx) => gated((tx) => records.remove(tx, args), ctx),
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

/**
 * Whether the `made` hook of what a pending make makes can run now (target §4, §8): `absent` while no plugin registers
 * its kind (its hooks); for a thing, `unfit` while the code registered can't read the stored input (its `input` refuses
 * it: an upgrade that changed it), so a pending make waits for code that can instead of handing it a value its types
 * don't describe. A workspace's make stores no input: its kind registered is all it waits for.
 */
/**
 * A rename's or an Opens with's check through a workspace's object (`from`, `Workspace.renameThing`, `setView`): Rename
 * there for its caller, then the thing living there; none for server code's by id.
 */
function renameChecked(thing: ThingId, from: Static<typeof CheckedFrom> | undefined): Checked | undefined {
	if (from === undefined) return undefined;
	return guarded(
		from.caller,
		(c) => tickCheck(from.workspace, "rename", c),
		(asks) => livesHereRefusal(asks.reads, from.workspace, thing),
	);
}

/**
 * A change of group `group` by its manager (`Group.removeMember`, `renameGroup`): the manager check for its caller, then
 * the group's row, at the write's turn.
 */
function managerChecked(caller: Caller | undefined, group: GroupId): Checked {
	return guarded(
		caller,
		(c) => managerCheck(group, c),
		(asks) => groupRefusal(asks.reads, { group }),
	);
}

/** Where a role row is written: on `thing` when one is given, else at `workspace`. */
function rowAt(workspace: WorkspaceId, thing: ThingId | undefined): RowAt {
	return thing === undefined ? { kind: "workspace", workspace } : { kind: "thing", thing };
}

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

/** A transaction of the store under a context: its own (`self.tx`), or one a restore refuses (`gated`). */
type Transact = <T>(body: (tx: Tx) => Promise<T>, ctx: Context) => Promise<T>;

/** The seeding the store's routine is asked for: after each kinds change, and after each restore's end. */
type SeedAsks = { readonly kinds: number; readonly restores: number };

/** Nothing asked yet. */
const NO_SEED_ASKS: SeedAsks = { kinds: 0, restores: 0 };

/** A kind without a hook, and one waiting for its kind (`DeleteOf`). */
const NONE: DeleteOf = { kind: "none" };
const WAIT: DeleteOf = { kind: "wait" };

/** Every named query of the store, each with the index its condition and order search; `pi` answers Pi's id. */
function namedQueries(self: StoreSelf<PiRoamPrincipal>, t: Tables, pi: () => WorkspaceId) {
	return {
		things: self.queries(
			t.things,
			{
				map: (row) => ({
					thing: row.thing,
					kind: row.kind,
					name: row.name,
					view: row.view,
					madeBy: row.madeBy,
					madeAt: row.madeAt,
					kept: keptFromColumns(row),
				}),
			},
			{
				// The key.
				one: ({ thing }: { thing: ThingId }) => query(Things).where((r) => eq(r.thing, thing)),
				// The key, IN: the things of a list (their kinds and names).
				ofIds: ({ things }: { things: ThingId[] }) => query(Things).where((r) => inArray(r.thing, things)),
				// Index `by_maker`: what a source made of a kind (a seeded thing: `OneThing`).
				ofMaker: ({ sourceKey, kind }: { sourceKey: SourceKey; kind: KindName }) =>
					query(Things).where((r) => and(eq(r.madeByKey, sourceKey), eq(r.kind, kind))),
			},
		),
		kept: self.queries(
			t.things,
			// Only rows a keeper keeps match `ofKeeper` (its `keeper` is a plugin's name, never `NOT_KEPT`).
			{ map: (row) => ({ thing: row.thing, kind: row.kind, kept: keptFromColumns(row)! }) },
			{
				// Index `by_keeper`: a keeper's things from one file, in id order.
				ofKeeper: ({ keeper, file }: { keeper: PluginName; file: string }) =>
					query(Things).where((r) => and(eq(r.keptBy, keeper), eq(r.keptFile, file))),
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
					opensApp,
					parent,
					private: closed,
					showsThings,
					pathText,
					archivedAt,
				}) => ({
					workspace,
					kind,
					name,
					opensWith: opensWithOf({ view, opensApp }),
					parent,
					private: closed,
					showsThings,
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
				// Index `by_name`: a kind's lines, live and archived, by folded name (`Things.hasWorkspaceOfKind`).
				ofKind: ({ kind }: { kind: KindName }) =>
					query(Workspaces)
						.where((w) => eq(w.kind, kind))
						.orderBy((w) => w.sort, "asc"),
			},
		),
		places: self.queries(
			t.places,
			{
				// The joined set is `ThingColumns` (the thing's facts that decide no access, decision 176): a place's
				// thing exists.
				map: ({ workspace, thing, kind }, partner) => ({ workspace, thing, kind, name: partner.name as string }),
			},
			{
				// The key: where a thing lives.
				one: ({ thing }: { thing: ThingId }) =>
					query(Places)
						.where((p) => eq(p.thing, thing))
						.join(ThingColumns, (p) => ({ thing: p.thing })),
				// Index `by_workspace`: the things living in a workspace; each joined with its thing by key.
				here: ({ workspace }: { workspace: WorkspaceId }) =>
					query(Places)
						.where((p) => eq(p.workspace, workspace))
						.join(ThingColumns, (p) => ({ thing: p.thing })),
			},
		),
		records: self.queries(
			t.records,
			{ map: ({ owner, token, thing }) => ({ owner, token, thing }), reads: ["owner", "token", "thing"] },
			{
				one: ({ owner, token, thing }: { owner: PluginName; token: string; thing: ThingId }) =>
					query(ThingRecords).where((row) =>
						and(eq(row.token, token), eq(row.owner, owner), eq(row.thing, thing), eq(row.committed, true)),
					),
				// Index `by_owner_commit_thing`: an owner's committed records of a thing, by token.
				ofThing: ({ owner, thing }: { owner: PluginName; thing: ThingId }) =>
					query(ThingRecords)
						.where((row) => and(eq(row.owner, owner), eq(row.committed, true), eq(row.thing, thing)))
						.orderBy((row) => row.token, "asc"),
			},
		),
		roles: self.queries(
			t.roles,
			{ map: ({ at, party, role, extras, source, by }) => ({ at, party, role, extras, source, by }) },
			{
				// Index `by_at`: the rows at a place or on a thing.
				at: ({ at }: { at: ThingOrWorkspaceId }) => query(Roles).where((r) => eq(r.at, at)),
				// Index `archived_party`, in its order: a party's rows, the live ones first.
				ofParty: ({ partyKey }: { partyKey: PartyKey }) =>
					query(Roles)
						.where((r) => eq(r.partyKey, partyKey))
						.orderBy((r) => r.archivedAt, "asc"),
			},
		),
		elevations: self.queries(
			t.elevations,
			{
				map: ({ at, party, by, grantedAt, until, request }) => ({ at, party, by, grantedAt, until, request }),
			},
			{
				// The key's prefix: the elevations at a place.
				at: ({ at }: { at: WorkspaceId }) => query(Elevations).where((e) => eq(e.at, at)),
				// Index `archived_party`, in its order: a party's elevations, the live ones first.
				ofParty: ({ partyKey }: { partyKey: PartyKey }) =>
					query(Elevations)
						.where((e) => eq(e.partyKey, partyKey))
						.orderBy((e) => e.archivedAt, "asc"),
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
			{ map: ({ group, name, managedBy }) => ({ group, name, managedBy }) },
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
				map: ({ person, source }, partner) => ({
					person,
					name: partner.name as string,
					source,
					removable: takenByRemoveMember(source),
				}),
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
				map: ({ group, source }, partner) => {
					const managedBy = managedByOf(partner.managedByKey as ManagedByKey);
					// Its home: its managing workspace, else Pi (target §14, `Locate`'s "group").
					const home = managedBy.kind === "workspace" ? managedBy.workspace : pi();
					return { group, name: partner.name as string, managedBy, home, source };
				},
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
				map: ({ group, person, source }) => ({ group, person, source }),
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

/** A `keptInside` check that refuses nothing: server code's removals and archives. */
const NOTHING_KEPT = (): void => {};

/** Thrown by a `keptInside` check whose keeps changed since its write's body read them: `keptWrite` runs it again. */
const KEEPS_CHANGED = new Error("things: the locked keeps changed during the write");

/** Kind `kind`'s seeded thing among the live rows (the things cache's `byKind`): the one its own plugin made. */
function seedIn(caches: Caches, kind: KindName): ThingId | undefined {
	const maker = sourceKey({ kind: "plugin", plugin: pluginOfName(kind) });
	for (const row of caches.things.index("byKind").get(kind).values()) if (row.madeByKey === maker) return row.thing;
	return undefined;
}
