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
import { makeSchema, Name, Target } from "./schemas.ts";

type Tool<I = unknown, O = unknown> = {
	name: string;
	description: string;
	inputSchema: Schema<I>;
	outputSchema: Schema<O>;
	annotations: { readOnlyHint: boolean };
};

/** One authorized request, with live checks for the app, path and plugin registrations. */
export type Scope = Awaited<ReturnType<typeof holdScope>> & {
	registry: {
		registrations: ReadonlyMap<string, TableItem<Registration>>;
		kinds: ReadonlyMap<KindName, TableItem<KindInfo>>;
	};
};

/** Only validated calls reach activity tracking. The held target is checked again when run. */
export type Call = { name: string; run: () => Promise<unknown> };

/** An argument failure has no private details to put on the wire. */
export class InvalidArguments extends Error {}

function tool<I, O>(
	name: string,
	description: string,
	inputSchema: Schema<I>,
	outputSchema: Schema<O>,
	access: Member["access"] = "write",
): Tool<I, O> {
	return { name, description, inputSchema, outputSchema, annotations: { readOnlyHint: access === "read" } };
}

function memberTool(member: Member) {
	return tool(member.tool, member.description, member.input, member.output, member.access);
}

const ws = (verb: string) => agentTool(Workspace.name, verb);
const Workspaces = tool(
	ws("workspaces"),
	"List accessible workspaces here and below, with relative paths.",
	obj({}),
	obj({ workspaces: arr(RolePlaceRow) }),
	"read",
);
const Things = tool(
	ws("things"),
	"List registered things living here and the ticks giving their tools to this app.",
	obj({}),
	obj({ things: arr(obj({ thing: ThingId, kind: KindName, name: str(), ticks: arr(str()) })) }),
	"read",
);
const Done = obj({ ok: bool() });
const Rename = tool(ws("rename-thing"), "Rename a thing living here.", obj({ thing: ThingId, name: Name }), Done);
const Remove = tool(ws("remove-thing"), "Permanently delete a thing living here.", Target, Done);

/** Discovery needs all the local things. A tool offered by several of them appears only once. */
export async function listTools(scope: Scope, ctx: Ctx): Promise<Tool[]> {
	scope.check();
	const rows = await localThings(scope, ctx);
	scope.check();
	const tools: Tool[] = [Workspaces, Things];
	for (const name of scope.here.makes?.value ?? []) {
		const make = maker(scope, name);
		if (make) tools.push(make.tool);
	}
	if (rows.some((row) => row.rename)) tools.push(Rename);
	if (rows.some((row) => row.remove)) tools.push(Remove);
	const seen = new Set<Member>();
	for (const { members } of rows) {
		for (const member of members) {
			if (seen.has(member)) continue;
			seen.add(member);
			tools.push(memberTool(member));
		}
	}
	return tools;
}

/** Bind the call to exactly its target. Never search for a different thing that offers the same tool. */
export async function resolveTool(
	scope: Scope,
	name: string,
	input: Record<string, JsonValue>,
	ctx: Ctx,
): Promise<Call | undefined> {
	scope.check();
	if (name === Workspaces.name)
		return prepare(scope, Workspaces, input, async () => ({ workspaces: await workspaces(scope, ctx) }));
	if (name === Things.name)
		return prepare(scope, Things, input, async () => ({
			things: (await localThings(scope, ctx)).map(({ row, ticks, members }) => ({
				thing: row.thing,
				kind: row.kind,
				name: row.name,
				ticks: ticks.filter((tick) => members.some((member) => member.givenBy.includes(tick))),
			})),
		}));

	if (name !== Rename.name && name !== Remove.name) {
		const target = toolOfAgent(name);
		if (!target) return;
		const kind = scope.registry.registrations.get(target.name)?.value.kind.name;
		if (!kind) return;
		if (target.verb === "make") {
			if (!scope.here.makes?.value.includes(kind)) return;
			const creation = maker(scope, kind);
			if (!creation) return;
			return prepare(scope, creation.tool, input, (args) => {
				if (!scope.here.makes?.value.includes(kind)) throw unavailable();
				return creation.make.makeThing({ ...args, kind }, ctx);
			});
		}
	}
	if (typeof input.thing !== "string" || !input.thing) throw new InvalidArguments();
	// Only the id is needed for Locate. prepare validates the full input against the selected tool.
	const thing = input.thing as ThingId;
	let location: Reference<typeof Locate>;
	try {
		location = await ctx.get(Locate, { ...NOT_ASKED, workspace: scope.at, under: scope.grant.workspace, thing });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return;
		throw error;
	}
	const local = currentThing(scope, location);
	if (!local) return;
	if (name === Rename.name && local.rename)
		return prepare(scope, Rename, input, async (args) => {
			const rename = currentThing(scope, location)?.rename;
			if (!rename) throw unavailable();
			await rename.renameThing(args, ctx);
			return { ok: true };
		});
	if (name === Remove.name && local.remove)
		return prepare(scope, Remove, input, async (args) => {
			const move = currentThing(scope, location)?.remove;
			if (!move) throw unavailable();
			await move.removeThing(args, ctx);
			return { ok: true };
		});
	const member = local.members.find((m) => m.tool === name);
	if (member) return prepare(scope, memberTool(member), input, (args) => invoke(scope, location, member, args, ctx));
}

// Validate before recording a start. After that transaction the app or its live permissions may have changed.
function prepare<I, O>(scope: Scope, tool: Tool<I, O>, input: JsonValue, run: (args: I) => Promise<O>): Call {
	if (checkValue(tool.inputSchema, input) !== undefined) throw new InvalidArguments();
	return {
		name: tool.name,
		run: async () => {
			scope.check();
			// checkValue validated this input against the schema whose static type the handler expects.
			const result = await run(input as I);
			if (tool.annotations.readOnlyHint) scope.check();
			if (checkValue(tool.outputSchema, result) !== undefined) throw new Error("roam-mcp: unexpected result");
			return result;
		},
	};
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
function registered(name: KindName, { registrations, kinds }: Scope["registry"]) {
	const selected = registrations.get(name)?.value;
	const info = kinds.get(name)?.value;
	if (!selected || !info) return;
	const { version, fingerprint } = selected.kind.contract;
	if (version !== info.contract.version || fingerprint !== info.contract.fingerprint) return;
	return { selected, info };
}

// The person's Workspace.makes includes device policy. Apply the app's additional ceiling here.
function maker({ here, registry, grant }: Scope, name: KindName) {
	if (grant.readOnly) return;
	const make = withTicks(here, "make");
	const binding = registered(name, registry);
	if (!make || !binding?.selected.make) return;
	const { selected, info } = binding;
	if (!info.make || info.make.for === "agents" || !reaches(grant.role, info.make.atLeast.people)) return;
	// The input isn't part of the contract fingerprint. Use the live kind's schema.
	const input = info.input === selected.kind.info.input ? binding.selected.make : makeSchema(info.input);
	return {
		make,
		tool: tool(
			agentTool(name, "make"),
			`Create a ${name} here. Refresh tools/list after creating the first one.`,
			input,
			Target,
		),
	};
}

// Both sets are already closed over ticks giving other ticks. The app cap includes no plugin role extras.
function project(row: ThingListRow, { registry, grant, here }: Scope, granted?: ReadonlySet<string>) {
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
	const editing = !grant.readOnly && reaches(grant.role, editor) ? here : undefined;
	const rename = selected.rename && withTicks(editing, "rename");
	const remove =
		selected.remove &&
		row.places &&
		!row.fixed &&
		row.kept === null &&
		(!info.placeAtLeast || reaches(grant.role, info.placeAtLeast.people)) &&
		withTicks(editing, "move");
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

// Synchronous with dispatch: an ended reference keeps its last value, and a thing moved up can still be readable.
function currentThing(scope: Scope, location: Reference<typeof Locate>, granted?: ReadonlySet<string>) {
	scope.check();
	if (location.state.value.kind !== "live") return;
	const answer = location.located.value;
	if (answer.kind === "ready" && answer.placement === "here" && answer.path.at(-1)?.present)
		return project(answer.row, scope, granted);
}

async function invoke(
	scope: Scope,
	location: Reference<typeof Locate>,
	member: Member,
	args: Static<Member["input"]>,
	ctx: Ctx,
) {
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
