// The things store (`ThingsStore`): the only writer of the things plugin's tables (data model F: on disk only what
// people set), their named queries, every write, and the access index in memory (`access.ts`), which its object owns,
// reads through the same named queries (`reader.ts`), and hands admissions through `AccessHandles`. Every write is one
// transaction, run one at a time with the index's loads, and followed by the index before the write answers, so a
// caller's next admission sees it; the index and the writes see the kinds as one snapshot, installed in the index's
// queue. Effects come after the commit: the `deleted` hooks of what it removed (`lifecycle.ts`), the sign-ins of the
// persons it removed (`sign-outs.ts`), a kind's one thing made again (`one.ts`). Pi and the machine owner's person are
// made at the first start. The writes themselves are the tree's (`tree.ts`), the tick rows' (`ticks.ts`), the people's
// (`people.ts`), the cleanup's (`cleanup.ts`) and the make path's (`make.ts`); the tables are `tables.ts`'s.

import {
	and,
	BACKGROUND_CONTEXT,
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
	reportError,
	type Schema,
	type StoreSelf,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue, ServerRuntime } from "@earendil-works/p4/v1/server";
import { AccessIndex, type Asks, type Offered, type Touched } from "./access.ts";
import { callerOfKey } from "./callers.ts";
import { Cleanup } from "./cleanup.ts";
import {
	AccessHandles,
	type ArchivedOf,
	SignOuts,
	type ThingHook,
	ThingHooks,
	ThingKinds,
	ThingsStore,
} from "./contract.server.ts";
import { type Caller, type Party, partyKey, WORKSPACE_KIND } from "./contract.ts";
import { declaredOf, FamilyMemberRegistries, type FamilyMembersTable, fitOf } from "./family.ts";
import { unreadableWhy } from "./family-config.ts";
import type { ServerHooks } from "./hooks.ts";
import { incarnationOf, untilRegistrationChange } from "./jobs.ts";
import type { KindInfo } from "./kind.ts";
import { type DeleteOf, type HookPart, type RetireArgs, serveLifecycle } from "./lifecycle.ts";
import { type MakeStore, make } from "./make.ts";
import { catalogOf } from "./makes.ts";
import { messages } from "./messages.ts";
import { OneSeeding } from "./one.ts";
import { type MadeNow, PendingMakesRun } from "./pending-makes.ts";
import {
	GroupColumns,
	GroupMembers,
	Groups,
	openPeopleTables,
	PeopleWrites,
	PersonColumns,
	Persons,
} from "./people.ts";
import { namesOf, offeredTo, offers } from "./picker.ts";
import { type Kinds, lookupOf, readAll, readerOf } from "./reader.ts";
import { serveRemoval, type Told } from "./removal.ts";
import { serveSignOuts } from "./sign-outs.ts";
import {
	type Changes,
	Links,
	type Retired,
	type Retiring,
	Switches,
	type Tables,
	ThingColumns,
	Things,
	TickRows,
	WorkspaceMembers,
	Workspaces,
} from "./tables.ts";
import { TickWrites } from "./ticks.ts";
import { TreeWrites } from "./tree.ts";
import type { WorkspaceMemberData } from "./workspace.ts";

/** A write checked first, in the same operation of the index: whether it may run, and what it answers if not. */
export type Checked<R> = { allowed(asks: Asks): Promise<boolean>; refused(): R };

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
			...openPeopleTables(self),
		};
		const kinds = self.registry(ThingKinds);
		const hooks = self.registry(ThingHooks);
		const members = self.registry(FamilyMemberRegistries.server);
		const signOutsRegistry = self.registry(SignOuts);
		// The machine's user names the owner's person at the first start.
		const runtime = self.registry(ServerRuntime);
		const q = namedQueries(self, t);
		const people = new PeopleWrites(t);
		// The kinds as the store's index and writes see them: one snapshot, installed inside the index's queue when the
		// registry changes (`kindsChanged`), so an operation never mixes two generations of a kind.
		let installed: ReadonlyMap<string, TableItem<KindInfo>> | undefined;
		let lookup: Kinds | undefined;
		const kindTable = () => {
			installed ??= kinds.value;
			return installed;
		};
		const kindsNow = () => {
			lookup ??= lookupOf(kindTable());
			return lookup;
		};
		const kindOf = (kind: string): TableItem<KindInfo> => {
			const item = kindTable().get(kind);
			if (item === undefined) throw invalid("args", `things: no kind ${kind}`);
			return item;
		};
		const workspaceMember = (familyMember: string) =>
			// The workspace family's members are declared with its helper (`workspace.ts`): their data is a member's.
			members.value.get(WORKSPACE_KIND)?.get(familyMember)?.value.data as WorkspaceMemberData | undefined;
		const cleanup = new Cleanup(t);
		const grants = new TickWrites(t, kindOf, () => members.value);
		const tree = new TreeWrites(
			t,
			{
				kind: kindOf,
				workspaceMember,
				member: (kind, familyMember) => members.value.get(kind)?.get(familyMember)?.value,
			},
			grants,
			cleanup,
		);
		// The grants a kind cannot read, reported once each for this object's life.
		const reported = new Set<string>();
		// The things whose config their member's code can't read, by the declaration reported (version/fingerprint):
		// once each, forgotten with the thing (a thing's permanent deletion drops its entry).
		const reportedUnreadable = new Map<string, string>();
		// Set by `open`, before the store goes live: its own members (writes, the picker, `answerOf`) run only once
		// live, so they read it set (`index!`); the handles other objects call may come before, so they ask
		// (`index?.`).
		let index: AccessIndex | undefined;
		// Opened before the store goes live: Pi and the owner's person exist from the first start on, each made once (a
		// start after the first writes nothing); the index works under the attempt's own context. Closed with the
		// attempt: its watchers attach to the next attempt's index.
		self.open(
			async (ctx) => {
				await self.tx(async (tx) => {
					await people.ensureOwner(tx, runtime.value.machine.user);
					return tree.ensurePi(tx);
				}, ctx);
				const catalog = () => catalogOf(kindTable(), members.value);
				index = new AccessIndex(readerOf(q, kindsNow, reported), kindsNow, catalog, ctx);
				return index;
			},
			(opened) => opened.close(),
		);
		// Only `open`, `attach` and `answer` reach admissions, and a family's things' config (its read, its checked
		// write and the newer one's report): other writes and the index's other operations stay the store's.
		self.contribute(AccessHandles, {
			get open() {
				return index?.open === true;
			},
			attach: async (workspace, caller, observer, ctx) => index?.attach(workspace, caller, observer, ctx),
			answer: async (workspace, thing, caller, ctx) => index?.answer(workspace, thing, caller, ctx),
			group: async (group, caller, observer, ctx) => index?.attachGroup(group, caller, observer, ctx),
			config: async (thing, ctx) => (await q.configs.one.page({ thing }, 1, ctx)).items[0],
			setConfig: (args, ctx) => write((tx, touched) => tree.setConfig(tx, touched, args), ctx),
			reportUnreadable: (thing, familyMember, written, installed) => {
				const key = `${written.version}/${written.fingerprint}`;
				if (reportedUnreadable.get(thing) === key) return;
				reportedUnreadable.set(thing, key);
				reportError(
					`things: ${unreadableWhy(thing, familyMember, written, installed)}: it counts as not installed`,
					undefined,
					live ?? BACKGROUND_CONTEXT,
				);
			},
		});
		// The store's own context while it is live: what effects after a commit and a kind's one thing run under.
		let live: Ctx<P4Principal> | undefined;
		/**
		 * One write: its transaction under `ctx`, one at a time with the index's work (`AccessIndex.commit`), which
		 * follows it before the write answers; then its effects (the file's head).
		 */
		const write = async <R>(
			fn: (tx: Tx, changes: Changes) => Promise<R>,
			ctx: Context,
			checked?: Checked<R>,
		): Promise<R> => {
			const retired: Retired[] = [];
			const signedOut: string[] = [];
			const transaction = (touched: Touched) =>
				self.tx(async (tx) => {
					const retiring: Retiring = {
						sources: new Set(),
						things: new Set(),
						groups: new Set(),
						workspaces: new Set(),
					};
					const changes: Changes = { ...touched, retired, signedOut, cut: [], cleared: [], retiring };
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
			// The store is live while it writes, so its index opened. A checked write is asked in the same operation.
			const result =
				checked === undefined
					? await index!.commit(transaction)
					: await index!.commitIf(checked.allowed, transaction, checked.refused);
			// The `made` still pending for what the write removed: aborted, once for all of them.
			if (retired.length > 0 && live !== undefined) {
				pendingRun.removed(new Set(retired.map((row) => row.thing)), live);
			}
			for (const row of retired) {
				reportedUnreadable.delete(row.thing);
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
			clear: async (workspace, ctx) => {
				await write(async (tx, changes) => {
					await tree.clear(tx, changes, workspace);
					return null;
				}, ctx);
			},
			hooks,
			members,
			workspaceGoneNames: () => workspaceGoneNames(hooks.value, members.value),
			workspaceGoneOf: (name) => workspaceGoneOf(hooks.value, members.value, name),
			incarnation,
		});
		const lifecycle = serveLifecycle(self, {
			hooks,
			members,
			deleteOf: (row, part) => deleteOf(kinds.value, hooks.value, members.value, row, part),
			incarnation,
		});
		const pendingRun = new PendingMakesRun(self, {
			exists: async (tx, thing) => (await tx.get(t.things, { thing })) !== undefined,
			madeNow: (make) => madeOf(kinds.value, hooks.value, members.value, make),
			changed: (make, ctx) => untilRegistrationChange(hooks, members, make.kind, make.familyMember, ctx),
			retireIn: (tx, row) => lifecycle.retireIn(tx, row),
			// Under the store's own context: a cancelled make's request still leaves its cleanup due.
			retire: (row) => lifecycle.retire(row, live!),
			incarnation,
			// A job's finish runs on the live store (`live` set as it went live), under no context of its own.
			count: (name) => live!.telemetry.metrics?.counter(name).add(1),
		});
		const makeStore: MakeStore = {
			kinds: () => kinds.value,
			familyMembers: () => members.value,
			hooks: () => hooks.value,
			write: (fn, ctx, checked) => write(fn, ctx, checked),
			makes: async (workspace, caller, ctx) => (await index!.answer(workspace, workspace, caller, ctx))?.makes ?? [],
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
			await seeding.all(ctx);
		});
		// A plugin loaded, reloaded or removed: the new kinds are installed in the index's queue, ticks read anew,
		// every loaded workspace read again; a kind's one thing made (a delete waiting for the kind wakes on the registries
		// itself, in its job).
		self.on(kinds, async () => {
			const snapshot = kinds.value;
			const install = () => {
				installed = snapshot;
				lookup = undefined;
			};
			if (index === undefined) install();
			else await index.kindsChanged(install);
			if (live !== undefined) await seeding.all(live);
		});
		// A family member installed: the index's catalog follows it, and a family's one thing of it is made.
		self.on(members, async () => {
			await index?.membersChanged();
			if (live !== undefined) await seeding.all(live);
		});
		return {
			...q,
			make: (args, ctx) => make(makeStore, args, ctx),
			link: ({ caller, ...args }, ctx) =>
				write(
					(tx, touched) => tree.link(tx, touched, args),
					ctx,
					caller === undefined || caller.kind === "server" ? undefined : linkCheck(q, args, caller, ctx),
				),
			unlink: (args, ctx) => write((tx, touched) => tree.unlink(tx, touched, args), ctx),
			move: ({ caller, ...args }, ctx) =>
				write(
					(tx, touched) => tree.move(tx, touched, args),
					ctx,
					caller === undefined || caller.kind === "server" ? undefined : moveCheck(q, args, caller, ctx),
				),
			setArchived: ({ caller, ...args }, ctx) =>
				write(
					(tx, touched) => tree.setArchived(tx, touched, args),
					ctx,
					caller === undefined || caller.kind === "server" ? undefined : linkHere(args.parent, caller, ctx),
				),
			archivedOf: ({ workspaces }, ctx) => archivedOf(q, workspaces, ctx),
			madePending: pendingRun.madePending(self),
			rename: ({ thing, name }, ctx) => write((tx, touched) => tree.rename(tx, touched, thing, name), ctx),
			setView: ({ thing, view }, ctx) => write((tx) => tree.setView(tx, thing, view), ctx),
			setConfig: (args, ctx) => write((tx, touched) => tree.setConfig(tx, touched, args), ctx),
			removeWorkspace: async ({ workspace }, ctx) => {
				await write((tx, touched) => tree.cut(tx, touched, workspace), ctx);
				return null;
			},
			setSwitch: (args, ctx) => write((tx, touched) => tree.setSwitch(tx, touched, args), ctx),
			setDefaults: (args, ctx) => write((tx, touched) => tree.setDefaults(tx, touched, args), ctx),
			setTicks: ({ source, ticks: rows }, ctx) =>
				write((tx, touched) => grants.setTicks(tx, touched, source, rows), ctx),
			setTick: (args, ctx) => write((tx, touched) => grants.setTick(tx, touched, args), ctx),
			putParty: ({ caller, ...args }, ctx) =>
				write(
					(tx, touched) => tree.putParty(tx, touched, args),
					ctx,
					caller === undefined || caller.kind === "server"
						? undefined
						: offered(q, { workspace: args.workspace, caller, party: args.party }, ctx),
				),
			removeParty: (args, ctx) => write(async (tx, touched) => tree.removeParty(tx, touched, args), ctx),
			createPerson: (args, ctx) => write((tx) => people.createPerson(tx, args), ctx),
			makeGroup: (args, ctx) => write((tx) => people.makeGroup(tx, args), ctx),
			makeWorkspaceGroup: ({ workspace, name, source }, ctx) =>
				write(async (tx, touched) => {
					await tree.mustBeWorkspace(tx, workspace);
					const group = await people.makeGroup(tx, {
						name,
						managedBy: { kind: "workspace", workspace },
						outside: false,
					});
					await tree.putParty(tx, touched, { workspace, party: { kind: "group", group }, source });
					return group;
				}, ctx),
			addToGroup: ({ caller, ...args }, ctx) =>
				write(
					(tx, touched) => people.addToGroup(tx, touched, args),
					ctx,
					caller === undefined || caller.kind === "server"
						? undefined
						: offered(q, { caller, party: { kind: "person", person: args.person } }, ctx),
				),
			picker: async ({ workspace, caller, query: text }, ctx) => {
				const offeredNow: Offered = (at, candidates, who, context) => index!.offered(at, candidates, who, context);
				const keys = await offeredTo(q, offeredNow, { workspace, caller }, ctx);
				return namesOf(q, keys, text, ctx);
			},
			setProviderGroups: (args, ctx) => write((tx, touched) => people.setProviderGroups(tx, touched, args), ctx),
			removeFromGroup: (args, ctx) => write((tx, touched) => people.removeFromGroup(tx, touched, args), ctx),
			removeMember: (args, ctx) => write((tx, touched) => people.removeMember(tx, touched, args), ctx),
			machineOwner: async (_args, ctx) => {
				const marked = (await t.owner.get({ mark: "owner" }, ctx))?.person;
				const [owner] = marked === undefined ? [] : (await q.persons.one.page({ person: marked }, 1, ctx)).items;
				if (owner === undefined) throw invalid("args", "things: the machine's owner is gone");
				return { person: owner.person, name: owner.name };
			},
			deleteEverythingFrom: ({ source }, ctx) =>
				write((tx, touched) => cleanup.deleteEverythingFrom(tx, touched, source), ctx),
			answerOf: async ({ workspace, thing, caller }, ctx) =>
				(await index!.answer(workspace, thing, callerOfKey(caller), ctx)) ?? null,
		};
	});
}

/**
 * The picker's check, asked in the write's operation: the picker offers `caller` the party there; refused with
 * `notOffered`.
 */
function offered(
	q: ReturnType<typeof namedQueries>,
	{ workspace, caller, party }: { readonly workspace?: string; readonly caller: Caller; readonly party: Party },
	ctx: Context,
): Checked<null> {
	return {
		allowed: (asks) =>
			offers(q, asks.offered, { ...(workspace === undefined ? {} : { workspace }), caller, party }, ctx),
		refused: () => {
			throw invalid("args", `things: ${partyKey(party)} is not offered to the caller here`, {
				message: messages.message("notOffered"),
			});
		},
	};
}

/**
 * Linking's check (target §8, §14 "Linkable"), asked in the write's operation: `thing` linked in a workspace above
 * `workspace` (its path) where `caller` has Link and is let in on the thing, and available in `workspace` (not hidden
 * on its way down); `Workspace.linkThing` is given only with Link here. Refused with `mayNotLink`. Only the workspaces
 * above are asked, one keyed read of the link each (the line's depth), never the thing's other links.
 */
function linkCheck(
	q: ReturnType<typeof namedQueries>,
	{ workspace, thing }: { readonly workspace: string; readonly thing: string },
	caller: Caller,
	ctx: Context,
): Checked<null> {
	return {
		allowed: async (asks) => {
			const [line] = await readAll(q.workspaces.one, { workspace }, ctx);
			if (line === undefined || !(await asks.available(workspace, thing, ctx))) return false;
			for (const at of line.path.slice(0, -1)) {
				if ((await readAll(q.links.one, { workspace: at, thing }, ctx)).length === 0) continue;
				const there = await asks.answer(at, at, caller, ctx);
				if (there?.ticks.includes("link") === true && (await asks.answer(at, thing, caller, ctx)) !== undefined)
					return true;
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
 * Moving's check (target §8, `moveThing`), asked in the write's operation: Link in `workspace` and in `from`, the
 * caller let in on `thing` at `from`, and, when `from` is above `workspace` (on its path, keyed: O(depth)), the thing
 * available in `workspace` (not hidden on its way down). Refused with `mayNotMove`.
 */
function moveCheck(
	q: ReturnType<typeof namedQueries>,
	{ workspace, from, thing }: { readonly workspace: string; readonly from: string; readonly thing: string },
	caller: Caller,
	ctx: Context,
): Checked<null> {
	return {
		allowed: async (asks) => {
			const link = async (at: string) => (await asks.answer(at, at, caller, ctx))?.ticks.includes("link") === true;
			if (!(await link(workspace)) || !(await link(from))) return false;
			if ((await asks.answer(from, thing, caller, ctx)) === undefined) return false;
			const [line] = await readAll(q.workspaces.one, { workspace }, ctx);
			return line !== undefined && (!line.path.includes(from) || (await asks.available(workspace, thing, ctx)));
		},
		refused: () => {
			throw invalid("args", `things: no Link where ${thing} is and here`, {
				message: messages.message("mayNotMove"),
			});
		},
	};
}

/** Link in `workspace` for `caller`, asked in the write's operation (archiving a workspace right below, target §8). */
function linkHere<R>(workspace: string, caller: Caller, ctx: Context): Checked<R> {
	return {
		allowed: async (asks) => (await asks.answer(workspace, workspace, caller, ctx))?.ticks.includes("link") === true,
		refused: () => {
			throw forbidden(`things: no Link in ${workspace}`, { message: messages.message("notGiven") });
		},
	};
}

/**
 * Whether each of `workspaces` is archived now (target §8): its line's own mark, else one of its path's ancestors'.
 * Two keyed reads (the lines, then the ancestors they name), never the access index; ids of no workspace are left out,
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
 * Whether the `made` hooks of the thing a pending make makes can run now (target §4, §7): `absent` while no plugin
 * registers its kind, or, for a family's thing, no member that reads the declaration it was made under is installed (as
 * a delete waits, `deletesOf`): `made` never runs another declaration's code on it; `unfit` while the code registered
 * can't read the stored input (its `resolved`, else its `input`, refuses it: an upgrade that changed it), so a pending
 * make waits for code that can instead of handing it a value its types don't describe.
 */
function madeOf(
	kinds: ReadonlyMap<string, TableItem<KindInfo>>,
	hooks: ReadonlyMap<string, TableItem<ThingHook>>,
	members: FamilyMembersTable,
	make: { kind: string; familyMember: string; version: number; fingerprint: string; input: unknown },
): MadeNow {
	const { kind, familyMember, version, fingerprint, input } = make;
	const own = hooks.get(kind);
	const info = kinds.get(kind)?.value;
	if (info === undefined || (own === undefined && kind !== WORKSPACE_KIND)) return ABSENT;
	const entry = members.get(kind)?.get(familyMember);
	const compatible = entry !== undefined && fitOf({ version, fingerprint }, declaredOf(entry.value)) !== "other";
	if (!compatible && info.family === "many") return ABSENT;
	// A family's members are declared with its helpers: their data has an input and perhaps a resolved schema.
	const data = entry?.value.data as { readonly input: Schema; readonly resolved?: Schema } | undefined;
	const reason = checkValue(data === undefined ? info.input : (data.resolved ?? data.input), input);
	if (reason !== undefined) return { kind: "unfit", reason };
	// A family's members are declared with its helpers: their server part has the hooks.
	const member = entry?.value.part as ServerHooks<unknown> | undefined;
	return { kind: "ready", hooks: { kind: own?.value.made, member: member?.made } };
}

/** No `made` hooks registered for a pending make (see `madeOf`). */
const ABSENT: MadeNow = { kind: "absent" };

/**
 * What clears `row`'s part `part` as registered now: its `deleted` hook, or none; a wait while no plugin registers the
 * kind, or, for a family's thing, no member at the thing's version or newer is installed (target §7: the delete waits
 * whole, so its hooks run in order, by code that knows what the thing holds, once a compatible member is back). Looked
 * up at each call, never kept across an await (Chord §17: a contribution may end meanwhile).
 */
function deleteOf(
	kinds: ReadonlyMap<string, TableItem<KindInfo>>,
	hooks: ReadonlyMap<string, TableItem<ThingHook>>,
	members: FamilyMembersTable,
	{ kind, familyMember, memberVersion, memberFingerprint }: RetireArgs,
	part: HookPart,
): DeleteOf {
	const own = hooks.get(kind);
	if (own === undefined && kind !== WORKSPACE_KIND) return WAIT;
	const entry = members.get(kind)?.get(familyMember);
	const written = { version: memberVersion, fingerprint: memberFingerprint };
	const compatible = entry !== undefined && fitOf(written, declaredOf(entry.value)) !== "other";
	if (!compatible && kinds.get(kind)?.value.family === "many") return WAIT;
	// A family's members are declared with its helpers: their server part has the hooks.
	const deleted =
		part === "member" ? (entry?.value.part as ServerHooks<unknown> | undefined)?.deleted : own?.value.deleted;
	return deleted === undefined ? NONE : { kind: "hook", deleted };
}

/** A part without a hook, and one waiting for its kind or member (`DeleteOf`). */
const NONE: DeleteOf = { kind: "none" };
const WAIT: DeleteOf = { kind: "wait" };

/** Who gives a `workspaceGone` now: each registered kind and family member with one. */
function workspaceGoneNames(hooks: ReadonlyMap<string, TableItem<ThingHook>>, members: FamilyMembersTable): Told[] {
	const names: Told[] = [];
	for (const [name, { value }] of hooks) if (value.workspaceGone !== undefined) names.push({ kind: "kind", name });
	for (const [family, byName] of members) {
		for (const [member, { value }] of byName) {
			// A family's members are declared with its helpers: their server part has the hooks.
			if ((value.part as ServerHooks<unknown>).workspaceGone !== undefined) {
				names.push({ kind: "member", family, member });
			}
		}
	}
	return names;
}

/** The `workspaceGone` `told` (a `workspaceGoneNames` entry) gives now, if it still does. */
function workspaceGoneOf(
	hooks: ReadonlyMap<string, TableItem<ThingHook>>,
	members: FamilyMembersTable,
	told: Told,
): NonNullable<ServerHooks<unknown>["workspaceGone"]> | undefined {
	if (told.kind === "kind") return hooks.get(told.name)?.value.workspaceGone;
	const part = members.get(told.family)?.get(told.member)?.value.part as ServerHooks<unknown> | undefined;
	return part?.workspaceGone;
}

/** Every named query of the store, each with the index its condition and order search. */
function namedQueries(self: StoreSelf<P4Principal>, t: Tables) {
	return {
		things: self.queries(
			t.things,
			{
				map: ({ thing, kind, familyMember, version, fingerprint, name, view, madeBy, madeAt, linkCount }) => ({
					thing,
					kind,
					familyMember,
					version,
					fingerprint,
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
		configs: self.queries(
			t.things,
			{
				map: ({ thing, kind, familyMember, version, fingerprint, config }) => ({
					thing,
					kind,
					familyMember,
					version,
					fingerprint,
					config,
				}),
				reads: ["thing", "kind", "familyMember", "version", "fingerprint", "config"],
			},
			{
				// The key.
				one: ({ thing }: { thing: string }) => query(Things).where((r) => eq(r.thing, thing)),
			},
		),
		workspaces: self.queries(
			t.workspaces,
			{
				// The joined set is `ThingColumns`: its family member, fingerprint and name are strings, its version a
				// number (a line whose thing is gone: "" and 0).
				map: (
					{ workspace, parent, showsThings, showsPeople, path, pathText, archivedAt, archivedBy },
					partner,
				) => ({
					workspace,
					familyMember: (partner.familyMember as string | undefined) ?? "",
					memberVersion: (partner.version as number | undefined) ?? 0,
					memberFingerprint: (partner.fingerprint as string | undefined) ?? "",
					name: (partner.name as string | undefined) ?? "",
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
				// The key; joined with its thing by key (its family member and name).
				one: ({ workspace }: { workspace: string }) =>
					query(Workspaces)
						.where((w) => eq(w.workspace, workspace))
						.join(ThingColumns, (w) => ({ thing: w.workspace })),
				// The key, IN: the lines of a set of workspaces (`Things.archivedOf`'s, and their paths' ancestors).
				ofIds: ({ workspaces }: { workspaces: string[] }) =>
					query(Workspaces)
						.where((w) => inArray(w.workspace, workspaces))
						.join(ThingColumns, (w) => ({ thing: w.workspace })),
				// Index `children`: `parent` fixed, in the order of the key.
				children: ({ parent }: { parent: string }) =>
					query(Workspaces)
						.where((w) => eq(w.parent, parent))
						.orderBy((w) => w.workspace, "asc")
						.join(ThingColumns, (w) => ({ thing: w.workspace })),
				// Index `under`: the workspaces whose path text starts with `pathPrefix` (a subtree), in its order.
				under: ({ pathPrefix }: { pathPrefix: string }) =>
					query(Workspaces)
						.where((w) => prefix(w.pathText, pathPrefix))
						.orderBy((w) => w.pathText, "asc")
						.join(ThingColumns, (w) => ({ thing: w.workspace })),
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
					familyMember: partner.familyMember as string,
					memberVersion: partner.version as number,
					memberFingerprint: partner.fingerprint as string,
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
				map: ({ workspace, thing, party, source, tick, gives, version }, partner) => ({
					workspace,
					thing,
					// The joined set is `ThingColumns`: its `kind` is a string.
					kind: partner.kind as string,
					version,
					party,
					source,
					tick,
					gives,
				}),
			},
			{
				// The key's prefix; each joined with its thing by key (its kind).
				here: ({ workspace }: { workspace: string }) =>
					query(TickRows)
						.where((g) => eq(g.workspace, workspace))
						.join(ThingColumns, (g) => ({ thing: g.thing })),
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
	};
}
