// The things store (`ThingsStore`): the only writer of the things plugin's tables (data model F: on disk only what
// people set), their named queries, every write, and the access index in memory (`access.ts`), which its object owns,
// reads through the same named queries (`reader.ts`), and hands admissions through `AccessHandles`. Every write is one
// transaction, run one at a time with the index's loads, and followed by the index before the write answers, so a
// caller's next admission sees it; the index and the writes see the kinds as one snapshot, installed in the index's
// queue. Effects come after the commit: the `deleted` hooks of what it removed (`lifecycle.ts`), the sign-ins of the
// persons it removed (`SignOuts`), a kind's one thing made again. Pi and the machine owner's person are made at the
// first start. The writes themselves are the tree's (`tree.ts`), the grants' (`grants.ts`), the people's
// (`people.ts`), the cleanup's (`cleanup.ts`) and the make path's (`make.ts`); the tables are `tables.ts`'s.

import {
	and,
	type Context,
	type Ctx,
	eq,
	type FacetHost,
	inArray,
	invalid,
	type P4Principal,
	prefix,
	query,
	reportError,
	type StoreSelf,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { AccessIndex, type Asks, type Touched } from "./access.ts";
import { callerOfKey } from "./callers.ts";
import { Cleanup } from "./cleanup.ts";
import { AccessHandles, SignOuts, type ThingHook, ThingHooks, ThingKinds, ThingsStore } from "./contract.server.ts";
import { type Caller, type Source, sourceKey } from "./contract.ts";
import { FamilyMemberRegistries, type FamilyMembersTable } from "./family.ts";
import { GrantWrites } from "./grants.ts";
import type { ServerHooks } from "./hooks.ts";
import type { KindInfo } from "./kind.ts";
import { type HookPart, Lifecycle, Pending } from "./lifecycle.ts";
import { type MakeStore, make } from "./make.ts";
import { messages } from "./messages.ts";
import {
	GroupColumns,
	GroupMembers,
	Groups,
	openPeopleTables,
	PeopleWrites,
	Persons,
	SignOuts as SignOutRows,
} from "./people.ts";
import { type Kinds, lookupOf, readAll, readerOf } from "./reader.ts";
import { Gone, Removal, Removing } from "./removal.ts";
import { WORKSPACE_KIND } from "./rules.ts";
import {
	type Changes,
	Grants,
	Links,
	type Retired,
	type Retiring,
	Switches,
	type Tables,
	ThingColumns,
	Things,
	WorkspaceMembers,
	Workspaces,
} from "./tables.ts";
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
			grants: self.table(Grants),
			...openPeopleTables(self),
		};
		const pending = self.table(Pending);
		const removing = self.table(Removing);
		const gone = self.table(Gone);
		const kinds = self.registry(ThingKinds);
		const hooks = self.registry(ThingHooks);
		const members = self.registry(FamilyMemberRegistries.server);
		const signOuts = self.registry(SignOuts);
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
		const grants = new GrantWrites(t, kindOf);
		const tree = new TreeWrites(
			{ ...t, pending, removing, gone },
			{ kind: kindOf, workspaceMember },
			grants,
			cleanup,
		);
		// The grants a kind cannot read, reported once each for this object's life.
		const reported = new Set<string>();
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
				index = new AccessIndex(readerOf(q, kindsNow, reported), kindsNow, ctx);
				return index;
			},
			(opened) => opened.close(),
		);
		// Only `open`, `attach` and `answer` reach admissions: writes and the index's other operations stay the store's.
		self.contribute(AccessHandles, {
			get open() {
				return index?.open === true;
			},
			attach: async (workspace, caller, observer, ctx) => index?.attach(workspace, caller, observer, ctx),
			answer: async (workspace, thing, caller, ctx) => index?.answer(workspace, thing, caller, ctx),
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
					const changes = { ...touched, retired, signedOut, retiring };
					const result = await fn(tx, changes);
					// The cleanup's last step, once all the write retires is known: the persons its sources made.
					await cleanup.settle(tx, changes);
					return result;
				}, ctx);
			// The store is live while it writes, so its index opened. A checked write is asked in the same operation.
			const result =
				checked === undefined
					? await index!.commit(transaction)
					: await index!.commitIf(checked.allowed, transaction, checked.refused);
			if (signedOut.length > 0 && live !== undefined) void signOut(signedOut, live);
			for (const row of retired) {
				lifecycle.retire(row);
				// A kind's one thing is made again at once; a failure is reported where it failed (the next start seeds it).
				if (kindTable().get(row.kind)?.value.one !== undefined && live !== undefined)
					seedKind(row.kind, live).catch(() => {});
			}
			return result;
		};
		const removal = new Removal({
			removing,
			gone,
			read: (fn, ctx) => self.tx(fn, ctx),
			under: async (pathPrefix, ctx) => (await q.workspaces.under.page({ pathPrefix }, 1, ctx)).items[0]?.workspace,
			clear: async (workspace, removed, ctx) => {
				await write(async (tx, changes) => {
					await tree.clear(tx, changes, workspace);
					if (removed) tx.delete(removing, { workspace });
					return null;
				}, ctx);
			},
			workspaceGones: () => workspaceGones(hooks.value, members.value),
		});
		const lifecycle = new Lifecycle({
			table: pending,
			write: (fn, ctx) => write((tx) => fn(tx), ctx),
			// The whole table: what waits for a delete hook is few rows, read at the start and when the hooks change.
			pending: (ctx) =>
				self.tx(async (tx) => {
					const rows = [];
					for await (const row of tx.rows(pending, query(Pending))) rows.push(row);
					return rows;
				}, ctx),
			deletes: (kind, familyMember, parts) => deletesOf(hooks.value, members.value, kind, familyMember, parts),
		});
		const makeStore: MakeStore = {
			kinds: () => kinds.value,
			familyMembers: () => members.value,
			hooks: () => hooks.value,
			write: (fn, ctx) => write(fn, ctx),
			tree,
			undo: (row, ctx) => lifecycle.undo(row, ctx),
		};
		/** The one things being made, by kind: one at a time per kind, a second ask waits for the first. */
		const seeding = new Map<string, Promise<string>>();
		/** The kinds' data (one per generation) whose one thing failed and was reported: each is reported once. */
		const failedSeeds = new WeakSet<KindInfo>();
		/**
		 * Kind `kind`'s one thing (target §3's `one`): the one its plugin made, else one made in Pi through the make
		 * path, with the input of the generation registered now; `invalid` for a kind that asks for none.
		 */
		const seedKind = (kind: string, ctx: Ctx<P4Principal>): Promise<string> => {
			const running = seeding.get(kind);
			if (running !== undefined) return running;
			const seeded = (async () => {
				for (;;) {
					const entry = kinds.value.get(kind);
					const one = entry?.value.one;
					if (entry === undefined || one === undefined) throw invalid("args", `things: ${kind} has no one thing`);
					try {
						const by: Source = { kind: "plugin", plugin: entry.plugin };
						const found = await self.tx((tx) => tree.one(tx, kind, by), ctx);
						if (found !== undefined) return found;
						const workspace = (await self.tx((tx) => tree.root(tx), ctx))!;
						// Its plugin reloaded during the reads: asked again of the new generation, so the maker, the input and
						// the schema `make` reads (at once, before its first wait) are one generation's.
						if (kinds.value.get(kind)?.value !== entry.value) continue;
						return await make(
							makeStore,
							{ kind, familyMember: one.familyMember, workspace, name: one.name, input: one.input, by },
							ctx,
							(tx, changes, made) => tree.makeOne(tx, changes, made),
						);
					} catch (error) {
						// Reported here only, once per generation of the kind whose attempt failed; every waiter (a seeding
						// pass, the re-seed after a delete, `ensure`) gets the rejection.
						if (!failedSeeds.has(entry.value)) {
							failedSeeds.add(entry.value);
							reportError(`things: the one thing of ${kind}`, error, ctx);
						}
						throw error;
					}
				}
			})();
			seeding.set(kind, seeded);
			void seeded.then(
				() => seeding.delete(kind),
				() => seeding.delete(kind),
			);
			return seeded;
		};
		/**
		 * Every kind that asks for a one thing has it, once its kind is registered: at the start, and when the registries
		 * change. A failure is reported once per generation of the kind; the next start, or a change, tries again.
		 */
		const seed = async (ctx: Ctx<P4Principal>): Promise<void> => {
			for (const [kind, { value }] of kinds.value) {
				if (value.one === undefined) continue;
				await seedKind(kind, ctx).catch(() => {});
			}
		};
		/**
		 * Ends the sign-ins of the removed persons `persons` (their rows in `things.sign-outs`, written in the commit that
		 * removed them) through the sign-in plugin's `SignOuts`, then drops the rows; without it, or on a failure, the
		 * rows stay for the next start (and the next contribution of `SignOuts`).
		 */
		const signOut = async (persons: readonly string[], ctx: Ctx<P4Principal>): Promise<void> => {
			const end = signOuts.value;
			if (end === undefined) return;
			try {
				await end(persons, ctx);
				await self.tx(async (tx) => {
					for (const person of persons) tx.delete(t.signOuts, { person });
					return null;
				}, ctx);
			} catch (error) {
				reportError("things: the sign-ins of removed persons; tried again at the next start", error, ctx);
			}
		};
		/** The sign-outs still to end, at the start and when the sign-in plugin's `SignOuts` arrives: one read of the table. */
		const signOutsLeft = async (ctx: Ctx<P4Principal>): Promise<void> => {
			// The whole table: removed persons whose sign-ins are still to end are few.
			const left = await self.tx(async (tx) => {
				const persons: string[] = [];
				for await (const { person } of tx.rows(t.signOuts, query(SignOutRows))) persons.push(person);
				return persons;
			}, ctx);
			if (left.length > 0) await signOut(left, ctx);
		};
		self.onLive(async (ctx) => {
			live = ctx;
			await Promise.all([lifecycle.serve(ctx), removal.serve(ctx), seed(ctx), signOutsLeft(ctx)]);
		});
		// A plugin loaded, reloaded or removed: the new kinds are installed in the index's queue, ticks read anew, every
		// loaded workspace read again; a kind's one thing made, its waiting deletes run.
		self.on(kinds, async () => {
			const snapshot = kinds.value;
			const install = () => {
				installed = snapshot;
				lookup = undefined;
			};
			if (index === undefined) install();
			else await index.kindsChanged(install);
			if (live !== undefined) await seed(live);
		});
		const resume = async (_value: unknown, ctx: Ctx<P4Principal>) => {
			await lifecycle.resume(ctx);
			await removal.resume(ctx);
		};
		self.on(hooks, resume);
		self.on(members, resume);
		self.on(signOuts, async (_value, ctx) => {
			if (live !== undefined) await signOutsLeft(ctx);
		});
		return {
			...q,
			make: (args, ctx) => make(makeStore, args, ctx),
			ensure: ({ kind }, ctx) => seedKind(kind, ctx),
			link: ({ caller, ...args }, ctx) =>
				write(
					(tx, touched) => tree.link(tx, touched, args),
					ctx,
					caller === undefined || caller.kind === "server" ? undefined : linkCheck(q, args, caller, ctx),
				),
			unlink: (args, ctx) => write((tx, touched) => tree.unlink(tx, touched, args), ctx),
			rename: ({ thing, name }, ctx) => write((tx, touched) => tree.rename(tx, touched, thing, name), ctx),
			setView: ({ thing, view }, ctx) => write((tx) => tree.setView(tx, thing, view), ctx),
			removeWorkspace: async ({ workspace }, ctx) => {
				const pathText = await write((tx, touched) => tree.cut(tx, touched, workspace), ctx);
				if (pathText !== undefined) removal.removed(workspace, pathText);
				return null;
			},
			setSwitch: (args, ctx) => write((tx, touched) => tree.setSwitch(tx, touched, args), ctx),
			setDefaults: (args, ctx) => write((tx, touched) => tree.setDefaults(tx, touched, args), ctx),
			setGrants: ({ source, grants: rows }, ctx) =>
				write((tx, touched) => grants.setGrants(tx, touched, source, rows), ctx),
			setTick: (args, ctx) => write((tx, touched) => grants.setTick(tx, touched, args), ctx),
			putParty: (args, ctx) => write((tx, touched) => tree.putParty(tx, touched, args), ctx),
			removeParty: (args, ctx) => write(async (tx, touched) => tree.removeParty(tx, touched, args), ctx),
			createPerson: (args, ctx) => write((tx) => people.createPerson(tx, args), ctx),
			makeGroup: (args, ctx) => write((tx) => people.makeGroup(tx, args), ctx),
			addToGroup: (args, ctx) => write((tx, touched) => people.addToGroup(tx, touched, args), ctx),
			removeFromGroup: (args, ctx) => write((tx, touched) => people.removeFromGroup(tx, touched, args), ctx),
			removeMember: (args, ctx) => write((tx, touched) => people.removeMember(tx, touched, args), ctx),
			machineOwner: async (_args, ctx) => {
				const marked = (await t.owner.get({ mark: "owner" }, ctx))?.person;
				const [owner] = marked === undefined ? [] : (await q.persons.one.page({ person: marked }, 1, ctx)).items;
				if (owner === undefined) throw invalid("args", "things: the machine's owner is gone");
				return { person: owner.person, name: owner.name };
			},
			deleteEverythingFrom: ({ source }, ctx) =>
				write((tx, touched) => cleanup.deleteEverythingFrom(tx, touched, sourceKey(source)), ctx),
			answerOf: async ({ workspace, thing, caller }, ctx) =>
				(await index!.answer(workspace, thing, callerOfKey(caller), ctx)) ?? null,
		};
	});
}

/**
 * Linking's check (target §8, §14 "Linkable"), asked in the write's operation: `thing` linked in a workspace above
 * `workspace` (its path) where `caller` has Link and is let in on the thing, and available in `workspace` (not hidden
 * on its way down); `Workspace.linkThing` is given only with Link here. Refused with `mayNotLink`. The thing's links are
 * read whole, page after page (index `by_thing`).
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
			const above = new Set(line.path.slice(0, -1));
			for (const { workspace: at } of await readAll(q.links.where, { thing }, ctx)) {
				if (!above.has(at)) continue;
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
 * The `deleted` hooks of `parts` of a thing of `kind` and family member `familyMember`: the family member's first,
 * then the kind's (target §4: the reverse of `making`'s order); `undefined` while no plugin registers the kind (its
 * delete waits for it).
 */
function deletesOf(
	hooks: ReadonlyMap<string, TableItem<ThingHook>>,
	members: FamilyMembersTable,
	kind: string,
	familyMember: string,
	parts: readonly HookPart[],
): readonly NonNullable<ServerHooks<unknown>["deleted"]>[] | undefined {
	const own = hooks.get(kind);
	if (own === undefined && kind !== WORKSPACE_KIND) return undefined;
	// A family's members are declared with its helpers: their server part has the hooks.
	const member = members.get(kind)?.get(familyMember)?.value.part as ServerHooks<unknown> | undefined;
	const deletes = [];
	if (parts.includes("member") && member?.deleted !== undefined) deletes.push(member.deleted);
	if (parts.includes("kind") && own?.value.deleted !== undefined) deletes.push(own.value.deleted);
	return deletes;
}

/** Every registered kind's and family member's `workspaceGone`, by who gave it (`<kind>`, `<kind>/<member>`). */
function workspaceGones(
	hooks: ReadonlyMap<string, TableItem<ThingHook>>,
	members: FamilyMembersTable,
): ReadonlyMap<string, NonNullable<ServerHooks<unknown>["workspaceGone"]>> {
	const all = new Map<string, NonNullable<ServerHooks<unknown>["workspaceGone"]>>();
	for (const [kind, { value }] of hooks) if (value.workspaceGone !== undefined) all.set(kind, value.workspaceGone);
	for (const [family, byName] of members) {
		for (const [name, { value }] of byName) {
			// A family's members are declared with its helpers: their server part has the hooks.
			const gone = (value.part as ServerHooks<unknown>).workspaceGone;
			if (gone !== undefined) all.set(`${family}/${name}`, gone);
		}
	}
	return all;
}

/** Every named query of the store, each with the index its condition and order search. */
function namedQueries(self: StoreSelf<P4Principal>, t: Tables) {
	return {
		things: self.queries(
			t.things,
			{
				map: ({ thing, kind, familyMember, version, name, view, madeBy, madeAt, linkCount }) => ({
					thing,
					kind,
					familyMember,
					version,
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
				// The joined set is `ThingColumns`: its family member and name are strings (a line whose thing is gone: "").
				map: ({ workspace, parent, showsThings, showsPeople, path, pathText }, partner) => ({
					workspace,
					familyMember: (partner.familyMember as string | undefined) ?? "",
					name: (partner.name as string | undefined) ?? "",
					parent,
					showsThings,
					showsPeople,
					path,
					pathText,
				}),
			},
			{
				// The key; joined with its thing by key (its family member and name).
				one: ({ workspace }: { workspace: string }) =>
					query(Workspaces)
						.where((w) => eq(w.workspace, workspace))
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
				// The joined set is `ThingColumns` (the thing's facts that decide no access, D231): a link's thing exists.
				map: ({ workspace, thing, of }, partner) => ({
					workspace,
					thing,
					kind: of,
					familyMember: partner.familyMember as string,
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
		grants: self.queries(
			t.grants,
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
					query(Grants)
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
