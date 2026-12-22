// One request's tools. Intersect the person's live Chord grants with the app's scope and each kind's opt-ins.
import {
	agentTool,
	arr,
	bool,
	type Ctx,
	checkValue,
	editor,
	forbidden,
	isChordError,
	type JsonValue,
	type KindInfo,
	KindName,
	Locate,
	type NativeWatchable,
	NO_KIND,
	NOT_ASKED,
	obj,
	type Reference,
	RolePlaceRow,
	RolePlaces,
	reaches,
	type Schema,
	type Static,
	str,
	type TableItem,
	ThingId,
	type ThingListRow,
	ThingsList,
	toolOfAgent,
	until,
	type Watchable,
	Workspace,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { holdScope } from "./apps.ts";
import type { Member, Registration } from "./contract.server.ts";
import type { AppGrant } from "./contract.ts";
import { makeSchema, Name, Target } from "./schemas.ts";

/** The MCP description, with a hint derived from the same rule that limits read-only apps. */
export type Tool = {
	description: string;
	name: string;
	inputSchema: Schema;
	outputSchema: Schema;
	annotations: { readOnlyHint: boolean };
};

/** A tool and its checked dispatch, valid only in this request. */
export type Entry = { tool: Tool; call: (input: JsonValue) => Promise<unknown> };

type Registry = {
	registrations: ReadonlyMap<string, TableItem<Registration>>;
	kinds: ReadonlyMap<KindName, TableItem<KindInfo>>;
};

type Delegation = Awaited<ReturnType<typeof holdScope>> & { registry: Registry };
type Scope = Delegation & { editing: Reference<typeof Workspace> | undefined; direct?: Located };
type Located = { thing: ThingId; location: Reference<typeof Locate> };
type Add = ReturnType<typeof builder>["add"];

const ws = (verb: string) => agentTool(Workspace.name, verb);
const Empty = obj({});
const Done = obj({ ok: bool() });
const RenameThing = obj({ thing: ThingId, name: Name });
const ListedWorkspaces = obj({ workspaces: arr(RolePlaceRow) });
const ListedThings = obj({ things: arr(obj({ thing: ThingId, kind: KindName, name: str(), ticks: arr(str()) })) });

/** `at` is canonical; `grant` is already capped along the live path from its root to `at`. */
export async function catalog(delegation: Delegation, ctx: Ctx, requested?: string, thing?: ThingId) {
	const { here, registry, grant, check } = delegation;
	const { entries, add } = builder(grant, check, requested);
	check();
	// Rename and Move require Editor. Making a thing has its own threshold.
	const editing = !grant.readOnly && reaches(grant.role, editor) ? here : undefined;
	const scope: Scope = { ...delegation, editing };
	const target = requested === undefined ? undefined : toolOfAgent(requested);
	if (requested !== undefined && !target) return entries;

	if (!target || target.name === Workspace.name) listings(scope, add, ctx);
	if (!grant.readOnly && (!target || target.verb === "make")) creations(scope, add, ctx);

	if (!target) {
		thingTools(await localThings(scope, ctx), scope, add, ctx);
	} else if (thing && target.verb !== "make") {
		// A call holds only its target, even on denial. Never search for the same tool on a different thing.
		const action = requested === ws("rename-thing") || requested === ws("remove-thing");
		if (!action && !registry.registrations.has(target.name)) return entries;
		try {
			scope.direct = { thing, location: await locate(scope, thing, ctx) };
		} catch (error) {
			if (isChordError(error) && error.code === "forbidden") return entries;
			throw error;
		}
		const local = currentThing(scope, scope.direct.location);
		if (local) thingTools([local], scope, add, ctx);
	}
	check();
	return entries;
}

function listings(scope: Scope, add: Add, ctx: Ctx) {
	add(
		ws("workspaces"),
		"List the workspaces available to this app here and below, with paths relative to here.",
		Empty,
		ListedWorkspaces,
		async () => ({ workspaces: await workspaces(scope, ctx) }),
		"read",
	);
	add(
		ws("things"),
		"List registered things living here and the ticks giving their tools to this app.",
		Empty,
		ListedThings,
		async () => ({
			things: (await localThings(scope, ctx)).map(({ row, ticks, members }) => ({
				thing: row.thing,
				kind: row.kind,
				name: row.name,
				ticks: ticks.filter((tick) => members.some((member) => member.givenBy.includes(tick))),
			})),
		}),
		"read",
	);
}

function thingTools(rows: readonly LocalThing[], scope: Scope, add: Add, ctx: Ctx) {
	const rename = withTicks(scope.editing, "rename");
	if (rename && rows.some((r) => r.rename))
		add(ws("rename-thing"), "Rename a thing living here.", RenameThing, Done, async (args) => {
			if (!currentThing(scope, await locate(scope, args.thing, ctx))?.rename) throw unavailable();
			await rename.renameThing(args, ctx);
			return { ok: true };
		});
	const move = withTicks(scope.editing, "move");
	if (move && rows.some((r) => r.remove))
		add(ws("remove-thing"), "Permanently delete a thing living here.", Target, Done, async (args) => {
			if (!currentThing(scope, await locate(scope, args.thing, ctx))?.remove) throw unavailable();
			await move.removeThing(args, ctx);
			return { ok: true };
		});

	// A member is listed once even if several things offer it. Calls still check their own target.
	const seen = new Set<Member>();
	for (const { members } of rows) {
		for (const member of members) {
			if (seen.has(member)) continue;
			seen.add(member);
			const { tool, description, input, output, access } = member;
			add(tool, description, input, output, (args) => invoke(scope, member, args, ctx), access);
		}
	}
}

// The schema used for discovery also checks both sides of each call. Writes are denied by default in read-only mode.
function builder(grant: AppGrant, check: () => void, requested?: string) {
	const entries = new Map<string, Entry>();
	function add<S extends Schema, O extends Schema>(
		name: string,
		description: string,
		inputSchema: S,
		outputSchema: O,
		run: (args: Static<S>) => Promise<Static<O>>,
		access: Member["access"] = "write",
	) {
		if ((grant.readOnly && access !== "read") || (requested !== undefined && requested !== name)) return;
		if (entries.has(name)) throw new Error("roam-mcp: duplicate tool");
		entries.set(name, {
			tool: { name, description, inputSchema, outputSchema, annotations: { readOnlyHint: access === "read" } },
			call: async (input) => {
				if (checkValue(inputSchema, input) !== undefined) throw new InvalidArguments();
				// Handlers that await a hold also check synchronously after that await, before dispatch.
				check();
				// checkValue validates against the exact schema whose static type the handler expects.
				const result = await run(input as Static<S>);
				if (access === "read") check();
				if (checkValue(outputSchema, result) !== undefined) throw new Error("roam-mcp: unexpected result");
				return result;
			},
		});
	}
	return { entries, add };
}

async function workspaces(scope: Scope, ctx: Ctx) {
	const { at, here, grant } = scope;
	if (!grant.descendants) {
		const { workspace, name, kind } = here.info.value;
		return [{ workspace, name, kind, role: grant.role, path: [{ workspace, name }] }];
	}
	const places = await ctx.get(RolePlaces, { under: at, kind: "", containers: false, makes: "", activity: false });
	const { rows } = await listSnapshot(places, scope, ctx);
	const roles = new Map(rows.map((row) => [row.workspace, row.role]));
	const allowed: RolePlaceRow[] = [];
	// RolePlaces includes a destination reached through an inert ancestor. The app needs a role at every step.
	destinations: for (const row of rows) {
		const start = row.path.findIndex((step) => step.workspace === at);
		if (start < 0) continue;
		const path = row.path.slice(start);
		let role = grant.role;
		for (const step of path) {
			const current = roles.get(step.workspace);
			if (!current) continue destinations;
			if (!reaches(current, role)) role = current;
		}
		allowed.push({ workspace: row.workspace, kind: row.kind, name: row.name, path, role });
	}
	return allowed;
}

// Bind only the current contract. The kind's own registration, not an adapter's copy, decides rungs and placement.
function registered(name: KindName, { registrations, kinds }: Registry) {
	const selected = registrations.get(name)?.value;
	const info = kinds.get(name)?.value;
	if (!selected || !info) return;
	const { version, fingerprint } = selected.kind.contract;
	if (version !== info.contract.version || fingerprint !== info.contract.fingerprint) return;
	return { selected, info };
}

// Workspace.makes is the live set for this person, including any device policy restrictions.
function creations({ here, registry, grant }: Scope, add: Add, ctx: Ctx) {
	const make = withTicks(here, "make");
	if (!make) return;
	for (const name of here.makes?.value ?? []) {
		const binding = registered(name, registry);
		if (!binding?.selected.make) continue;
		const { selected, info } = binding;
		if (!info.make || info.make.for === "agents" || !reaches(grant.role, info.make.atLeast.people)) continue;
		// The make input isn't part of the contract fingerprint. Use the live registration's schema.
		add(
			agentTool(name, "make"),
			`Create a ${name} here. Refresh tools/list after creating the first one.`,
			info.input === selected.kind.info.input ? binding.selected.make : makeSchema(info.input),
			Target,
			(args) => make.makeThing({ ...args, kind: name }, ctx),
		);
	}
}

// Both sets are already closed over ticks giving other ticks. The app cap includes no plugin role extras.
function project(row: ThingListRow, { registry, grant, editing }: Scope, granted?: ReadonlySet<string>) {
	if (row.from !== null || row.hidden || !row.letIn || !row.available || row.blocked) return;
	const binding = registered(row.kind, registry);
	if (!binding) return;
	const { selected, info } = binding;
	const cap = info.table.rungs.people[grant.role];
	const ticks = row.ticks.filter((tick) => cap.has(tick) && (!granted || granted.has(tick)));
	// Even a plain member requires admission through at least one tick.
	if (!ticks.length) return;
	const members = selected.members.filter(
		(member) =>
			(!grant.readOnly || member.access === "read") &&
			(!member.givenBy.length || member.givenBy.some((tick) => ticks.includes(tick))),
	);
	const rename = editing?.granted.has("rename") && selected.rename;
	const remove =
		editing?.granted.has("move") &&
		selected.remove &&
		row.places &&
		!row.fixed &&
		row.kept === null &&
		(!info.placeAtLeast || reaches(grant.role, info.placeAtLeast.people));
	if (!members.length && !rename && !remove) return;
	return { row, ticks, members, contract: selected.kind.contract, rename, remove };
}

type LocalThing = NonNullable<ReturnType<typeof project>>;

async function localThings(scope: Scope, ctx: Ctx) {
	const listed = await ctx.get(ThingsList, { workspace: scope.at, kind: NO_KIND, from: "here" });
	const things: LocalThing[] = [];
	for (const row of (await listSnapshot(listed, scope, ctx)).rows) {
		const local = project(row, scope);
		if (local) things.push(local);
	}
	return things;
}

function locate(scope: Scope, thing: ThingId, ctx: Ctx) {
	if (scope.direct?.thing === thing) return scope.direct.location;
	return ctx.get(Locate, { ...NOT_ASKED, workspace: scope.at, under: scope.grant.workspace, thing });
}

// Synchronous with dispatch: an ended reference keeps its last value, and a thing moved up can still be readable.
function currentThing(scope: Scope, location: Reference<typeof Locate>, granted?: ReadonlySet<string>) {
	scope.check();
	if (location.state.value.kind !== "live") return;
	const answer = location.located.value;
	if (answer.kind === "ready" && answer.placement === "here" && answer.path.at(-1)?.present)
		return project(answer.row, scope, granted);
}

async function invoke(scope: Scope, member: Member, args: Static<Member["input"]>, ctx: Ctx) {
	const location = await locate(scope, args.thing, ctx);
	const local = currentThing(scope, location);
	if (!local?.members.includes(member)) throw unavailable();
	const held = await ctx.get(local.contract, { workspace: scope.at, thing: args.thing });
	function checkMember() {
		if (held.state.value.kind !== "live" || !currentThing(scope, location, held.granted)?.members.includes(member))
			throw unavailable();
	}
	checkMember();
	// memberNames checked the section at registration. Chord omits a gated member on denial and
	// checks access again at dispatch; the dynamic key loses the member type here.
	const field: unknown = held[member.name];
	if (field === undefined) throw unavailable();
	let value: unknown;
	if (member.kind === "state") {
		const sources = [...scope.sources, location.state, location.located, held.state];
		value = await snapshot(field as Watchable<unknown>, sources, checkMember, ctx);
	} else {
		const call = field as (...params: unknown[]) => Promise<unknown>;
		const { args: params = {} } = args;
		value = member.noArgs ? await call(ctx) : await call(params, ctx);
	}
	if (member.access === "read") checkMember();
	return { value };
}

/** An argument failure has no private details to put on the wire. */
export class InvalidArguments extends Error {}

function unavailable() {
	return forbidden("roam-mcp: unavailable");
}

async function listSnapshot<T>(
	ref: Pick<Reference<typeof ThingsList>, "state"> & { list: Watchable<T> },
	scope: Scope,
	ctx: Ctx,
) {
	function check() {
		scope.check();
		if (ref.state.value.kind !== "live") throw unavailable();
	}
	return snapshot(ref.list, [...scope.sources, ref.state], check, ctx);
}

// A lazy state can wait indefinitely for its first value. Recheck on changes, not just after it arrives:
// losing the app, the path or a required tick must cancel that wait. An unrelated rename is harmless.
async function snapshot<T>(
	state: Watchable<T>,
	sources: readonly NativeWatchable<unknown>[],
	check: () => void,
	ctx: Ctx,
) {
	const watching = new AbortController();
	const context = withAbortSignal(watching.signal, ctx);
	const stop = () => watching.abort(unavailable());
	function lost() {
		try {
			check();
			return false;
		} catch {
			return true;
		}
	}
	try {
		check();
		for (const source of sources) void until(source, lost, context).then(stop, stop);
		await state.watch(context);
		context.abortSignal?.throwIfAborted();
		check();
		return state.value;
	} finally {
		watching.abort();
	}
}
