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
	oneOf,
	type Reference,
	RolePlaceRow,
	RolePlaces,
	reaches,
	type Schema,
	type Static,
	str,
	type TableItem,
	ThingId,
	ThingKindsView,
	type ThingListRow,
	ThingsList,
	toolOfAgent,
	unknown,
	until,
	type Watchable,
	Workspace,
	WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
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
	registrations: ReadonlyMap<string, Registration>;
	kinds: ReadonlyMap<KindName, TableItem<KindInfo>>;
};

type Delegation = {
	at: WorkspaceId;
	registry: Registry;
	grant: AppGrant;
	check: () => void;
	sources: readonly NativeWatchable<unknown>[];
};
type Scope = Delegation & { editing: Reference<typeof Workspace> | undefined; direct?: Located };
type Located = { thing: ThingId; location: Reference<typeof Locate> };
type Add = ReturnType<typeof builder>["add"];

const ws = (verb: string) => agentTool(Workspace.name, verb);
const Empty = obj({});
const Done = obj({ ok: bool() });
const SetName = obj({ name: Name });
const RenameThing = obj({ thing: ThingId, name: Name });
const CreatedWorkspace = obj({ workspace: WorkspaceId });
const ListedWorkspaces = obj({ workspaces: arr(RolePlaceRow) });
const ListedThings = obj({ things: arr(obj({ thing: ThingId, kind: KindName, name: str(), ticks: arr(str()) })) });

/** `at` is canonical; `grant` is already capped along the live path from its root to `at`. */
export async function catalog(
	{ at, registry, grant, check, sources }: Delegation,
	ctx: Ctx,
	requested?: string,
	thing?: ThingId,
) {
	const { entries, add } = builder(grant, checkHere, requested);
	const target = requested === undefined ? undefined : toolOfAgent(requested);
	if (requested !== undefined && !target) return entries;
	const workspaceTool = target?.name === Workspace.name;
	const selected = target && !workspaceTool ? registry.registrations.get(target.name) : undefined;
	if (target && !workspaceTool && selected?.target !== "thing") return entries;

	const here = await ctx.get(Workspace, { workspace: at });
	function checkHere() {
		check();
		if (here.state.value.kind !== "live" || !here.info.value.present || here.info.value.workspace !== at)
			throw unavailable();
	}
	checkHere();
	// Workspace's Rename and Move require Editor. A make has its own threshold, independent of those ticks.
	const editing = !grant.readOnly && reaches(grant.role, editor) ? here : undefined;
	const scope: Scope = { at, registry, grant, editing, check: checkHere, sources };
	if (!target || workspaceTool) listings(here, scope, add, ctx);
	if (!grant.readOnly && (!target || target.verb === "make" || (workspaceTool && target.verb.startsWith("make-")))) {
		await creations(here, scope, add, ctx);
		checkHere();
	}
	if (!target || requested === ws("set-name")) {
		const place = registry.registrations.get(here.info.value.kind);
		const rename = withTicks(editing, "rename");
		if (rename && place?.target === "workspace" && place.rename)
			add(ws("set-name"), "Rename this workspace.", SetName, Done, (args) => changed(rename.setName(args, ctx)));
	}

	if (workspaceTool && requested !== ws("rename-thing") && requested !== ws("remove-thing")) return entries;
	if (target?.verb === "make") return entries;

	// Member, rename and removal calls need just one keyed hold. On denial, discover as usual: distinguish an
	// unavailable tool from a bad target without revealing whether the target exists. Always recheck at dispatch.
	let rows: LocalThing[] | undefined;
	if (requested && thing) {
		// Locate denies admission for a missing or hidden id. That says nothing about the workspace, or
		// whether this method is available on another thing. Only the discovery fallback can answer that.
		try {
			scope.direct = { thing, location: await locate(scope, thing, ctx) };
		} catch (error) {
			if (!isChordError(error) || error.code !== "forbidden") throw error;
		}
		const local = scope.direct && currentThing(scope, scope.direct.location);
		if (
			local &&
			((requested === ws("rename-thing") && local.rename) ||
				(requested === ws("remove-thing") && local.remove) ||
				local.members.some((member) => member.tool === requested))
		)
			rows = [local];
	}
	rows ??= await localThings(scope, selected?.target === "thing" ? selected.kind.name : NO_KIND, ctx);
	checkHere();
	if (!target || workspaceTool) thingActions(rows, scope, add, ctx);
	if (!workspaceTool) memberTools(rows, scope, requested, add, ctx);
	return entries;
}

function listings(here: Reference<typeof Workspace>, scope: Scope, add: Add, ctx: Ctx) {
	add(
		ws("workspaces"),
		"List the workspaces available to this app here and below, with paths relative to here.",
		Empty,
		ListedWorkspaces,
		async () => ({ workspaces: await workspaces(here, scope, ctx) }),
		"read",
	);
	add(
		ws("things"),
		"List registered things living here and the ticks giving their tools to this app.",
		Empty,
		ListedThings,
		async () => ({ things: (await localThings(scope, NO_KIND, ctx)).map(({ row }) => row) }),
		"read",
	);
}

function thingActions(rows: readonly LocalThing[], scope: Scope, add: Add, ctx: Ctx) {
	const rename = withTicks(scope.editing, "rename");
	if (rename && rows.some((r) => r.rename))
		add(ws("rename-thing"), "Rename a thing living here.", RenameThing, Done, async (args) => {
			if (!currentThing(scope, await locate(scope, args.thing, ctx))?.rename) throw unavailable();
			return changed(rename.renameThing(args, ctx));
		});
	const move = withTicks(scope.editing, "move");
	if (move && rows.some((r) => r.remove))
		add(ws("remove-thing"), "Permanently delete a thing living here.", Target, Done, async (args) => {
			if (!currentThing(scope, await locate(scope, args.thing, ctx))?.remove) throw unavailable();
			return changed(move.removeThing(args, ctx));
		});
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

async function workspaces(here: Reference<typeof Workspace>, scope: Scope, ctx: Ctx) {
	const { at, grant } = scope;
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
	const selected = registrations.get(name);
	const info = kinds.get(name)?.value;
	if (selected?.target !== "thing" || !info) return;
	const { version, fingerprint } = selected.kind.contract;
	if (version !== info.contract.version || fingerprint !== info.contract.fingerprint) return;
	return { selected, info };
}

// Workspace.makes is the live set for this person, including any device policy restrictions.
async function creations(here: Reference<typeof Workspace>, { registry, grant }: Scope, add: Add, ctx: Ctx) {
	const make = withTicks(here, "make");
	if (!make) return;
	const children: KindName[] = [];
	const things = new Map<KindName, ReturnType<typeof makeSchema>>();
	let kinds: Reference<typeof ThingKindsView> | undefined;
	for (const name of here.makes?.value ?? []) {
		const selection = registry.registrations.get(name);
		if (!selection?.make) continue;
		if (selection.target === "workspace") {
			if (!grant.descendants) continue;
			kinds ??= await ctx.get(ThingKindsView, {});
			if (kinds.state.value.kind !== "live") throw unavailable();
			const child = kinds.workspaceKinds.value[name];
			if (
				child?.make &&
				!child.agent &&
				child.make.for !== "agents" &&
				reaches(grant.role, child.make.atLeast.people)
			)
				children.push(name);
			continue;
		}
		const info = registered(name, registry)?.info;
		if (!info?.make || info.make.for === "agents" || !reaches(grant.role, info.make.atLeast.people)) continue;
		// The make input isn't part of the contract fingerprint. A different live registration wins.
		const schema = info.input === selection.kind.info.input ? selection.make : makeSchema(info.input);
		things.set(name, schema);
		add(
			agentTool(name, "make"),
			`Create a ${name} here. Refresh tools/list after creating the first one.`,
			schema,
			Target,
			(args) => make.makeThing({ ...args, kind: name }, ctx),
		);
	}
	if (children.length)
		add(
			ws("make-workspace"),
			"Create a registered child workspace. Supply its kind's input object.",
			obj({ kind: oneOf(...children), name: Name, input: unknown() }),
			CreatedWorkspace,
			(args) => make.makeWorkspace(args, ctx),
		);
	if (things.size)
		add(
			ws("make-thing"),
			"Create a registered thing here. Prefer the kind's typed make tool.",
			obj({ kind: oneOf<KindName[]>(...things.keys()), name: Name, input: unknown() }),
			Target,
			(args) => {
				const { kind, ...input } = args;
				if (checkValue(things.get(kind)!, input) !== undefined) throw new InvalidArguments();
				return make.makeThing(args, ctx);
			},
		);
}

async function changed(action: Promise<null>) {
	await action;
	return { ok: true };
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
	return {
		row: {
			thing: row.thing,
			kind: row.kind,
			name: row.name,
			ticks: ticks.filter((tick) => members.some((member) => member.givenBy.includes(tick))),
		},
		members,
		contract: selected.kind.contract,
		rename,
		remove,
	};
}

type LocalThing = NonNullable<ReturnType<typeof project>>;

async function localThings(scope: Scope, kind: KindName, ctx: Ctx) {
	const listed = await ctx.get(ThingsList, { workspace: scope.at, kind, from: "here" });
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

function memberTools(rows: readonly LocalThing[], scope: Scope, requested: string | undefined, add: Add, ctx: Ctx) {
	// The union is for discovery only. A grant on A must never authorize the same method on B.
	const allowed = new Map<Member, KindName>();
	for (const { row, members } of rows)
		for (const member of members) if (!requested || requested === member.tool) allowed.set(member, row.kind);
	for (const [member, kind] of allowed) {
		const state = member.kind === "state";
		const fullName = `${kind}.${member.name}`;
		const description = state ? `Read the latest ${fullName} state.` : `Call ${fullName} as the signed-in person.`;
		add(
			member.tool,
			description,
			member.input,
			member.output,
			async (args) => {
				const location = await locate(scope, args.thing, ctx);
				const local = currentThing(scope, location);
				if (!local?.members.includes(member)) throw unavailable();
				const held = await ctx.get(local.contract, { workspace: scope.at, thing: args.thing });
				function checkMember() {
					if (
						held.state.value.kind !== "live" ||
						!currentThing(scope, location, held.granted)?.members.includes(member)
					)
						throw unavailable();
				}
				checkMember();
				// memberNames checked the section at registration. Chord omits a gated member on denial and
				// checks access again at dispatch; the dynamic key loses the member type here.
				const field: unknown = held[member.name];
				if (field === undefined) throw unavailable();
				let value: unknown;
				if (state) {
					const sources = [...scope.sources, location.state, location.located, held.state];
					value = await snapshot(field as Watchable<unknown>, sources, checkMember, ctx);
				} else {
					const call = field as (...params: unknown[]) => Promise<unknown>;
					const { args: params = {} } = args;
					value = member.noArgs ? await call(ctx) : await call(params, ctx);
				}
				if (member.access === "read") checkMember();
				return { value };
			},
			member.access,
		);
	}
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
