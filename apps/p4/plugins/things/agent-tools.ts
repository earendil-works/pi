// The things plugin's extension on a session's worker (target §6): installed in every conversation, its namespace
// `p4__things__workspace` (the `Workspace` contract's agent form), what lets the agents look around before they act.
// `things` lists what lives at a place (the session by default) and comes down to it, as the agents see it, with the
// override marks and, per row, the code-mode namespace whose tools act on it in the calling conversation (`toolsIn`,
// from the conversation's resolved agent: exactly what `api()` answers there); `workspaces` the places they have a
// role in, each with that role and its path, and the places on those paths where they have none, inert (named, nothing
// else); the section `where` says where the session is and what the agents may make there. Every field of an answer
// is described in its schema (`described`): code mode shows the descriptions beside the fields' types. Each tool
// reads its lists once, as the agents, in its call scope (`chord`): nothing stays followed after the call (`replay:
// "safe"`). `things` names each row's home from the path `Locate` reads after the list: a move between the two reads
// (a home no longer on the path) fails the call with "try again", never an answer pairing old rows with a new path.
// The `where` section reads a `Locate` of the session and the session's `Workspace` the extension's object holds for
// the worker's life: a rename or a move of the session or its parent, or a change of what the agents may make there
// (`makes`: a role, a plugin installed or removed), changes it, and so does a make tool appearing or going; nothing
// else does (the prompt cache stays warm). It is silent until the `Locate` is live.

import {
	agentKind,
	agentTool,
	arr,
	bool,
	type Ctx,
	contribute,
	described,
	type FacetHost,
	forbidden,
	invalid,
	type KindName,
	kindOfAgent,
	Locate,
	lit,
	obj,
	oneOf,
	opt,
	type P4Principal,
	PI_WORKSPACE,
	type Reference,
	type RolePlaceRow,
	RolePlaces,
	Rung,
	type Static,
	str,
	ThingId,
	type ThingListRow,
	ThingsList,
	union,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type Agent,
	chord,
	defineExtension,
	HarnessPlugins,
	namespacesOf,
	section,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { kindWord, noPlace, WORKSPACE_FROM } from "./agent-make.ts";
import { NO_KIND, sessionWorkspace } from "./contract.ts";
import { answered, defineTool } from "./contract.worker.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { type LocateAnswer, NOT_ASKED } from "./locate.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import { Workspace } from "./workspace.ts";

/** The extension's namespace: the `Workspace` contract's agent form. */
export const WORKSPACE_TOOLS = agentKind(Workspace.name);

/** A place's id and name, as a row's `home` and each step of a `path` give it. */
const Place = obj({
	workspace: described(WorkspaceId, "The place's id."),
	name: described(str(), "The place's name."),
});

/** A thing as `things` answers it: each field says what it means to the model reading it (`api()`). */
export const ThingRow = obj({
	thing: described(ThingId, "The thing's id: what its kind's tools take."),
	name: described(str(), "The thing's name."),
	kind: described(
		str(),
		"The thing's kind, as code-mode names write it (`p4__notes__notes`): what the `kind` filter takes.",
	),
	toolsIn: opt(
		described(
			str(),
			'The code-mode namespace whose tools act on this thing: `api("<namespace>")` lists them. Absent: no tool ' +
				"acts on it. It still shapes your work (a model provider gives models, a machine is where commands run, " +
				"instructions are in your prompt), and the session's own agent thing is you.",
		),
	),
	from: described(
		oneOf("here", "above"),
		"`here`: it lives in the place you asked about. `above`: it lives in a place above that one and comes down " +
			"to it, so it applies there too.",
	),
	home: described(Place, "Where it lives: that place's id and name (on your own path)."),
	may: described(
		arr(str()),
		"What you may do with it there: your ticks on it (`read`, `write`, `use`, `configure`, ...), with every " +
			"tick one of them gives. A tool refuses a call whose tick is not here.",
	),
	hidden: opt(
		described(lit(true), "Hidden there: it applies to nobody there. You see it only because you may show it again."),
	),
	inEffect: opt(
		described(
			bool(),
			"Only for a kind where the nearest one applies (session defaults, coding tools): whether this one is the " +
				"one that applies there. Of such rows not hidden, the last is in effect.",
		),
	),
	overrides: opt(
		described(
			ThingId,
			"On the one in effect, when one of its kind comes before it: the id of the one it replaces there.",
		),
	),
});

/** A thing as `things` answers it (see `ThingRow`). */
export type ThingRow = Static<typeof ThingRow>;

/** A place's path from Pi down to it, as a `workspaces` row gives it. */
const PlacePath = described(arr(Place), "The places from Pi down to it, itself last, each with its id and name.");

/** A place's id, as a `workspaces` row gives it. */
const PlaceId = described(
	WorkspaceId,
	"The place's id: what `things` takes as `workspace` and make tools take as `workspace`.",
);

/**
 * A workspace as `workspaces` answers it: a place where the agents have a role (its workspace kind's agent form, the
 * rung), or one on the way to such a place where they have none (`inert`); each with its path from Pi.
 */
export const PlaceRow = union([
	obj({
		workspace: PlaceId,
		name: described(str(), "The place's name."),
		kind: described(
			str(),
			"Its workspace kind, as code-mode names write it (`p4__sessions__session`, `p4__coding__project`, " +
				"`p4__things__plain`): what the `kind` filter takes.",
		),
		role: described(
			Rung,
			"Your role there, which holds below it too unless a place below is Private: `viewer`, `participant`, " +
				"`editor` or `admin`.",
		),
		path: PlacePath,
	}),
	obj({
		workspace: described(WorkspaceId, "The place's id."),
		name: described(str(), "The place's name."),
		inert: described(
			lit(true),
			"A place above you where you have no role: you can't open or list it; it's only on your path.",
		),
		path: PlacePath,
	}),
]);

/** A workspace as `workspaces` answers it (see `PlaceRow`). */
export type PlaceRow = Static<typeof PlaceRow>;

/**
 * Serves the extension on a session's worker: one object for the worker's life, holding the session's `Locate` and
 * its `Workspace` (for the `where` section).
 */
export function serveAgentTools(host: FacetHost<P4Principal>): void {
	contribute(host, thingsPlugin.id("agent"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const session = sessionWorkspace(runtime.value.session);
		const where = self.open(
			async (context) => runtime.value.host.hold(Locate, { ...NOT_ASKED, workspace: session }, context),
			(located) => located.release(),
		);
		// The holding holds the session's `Workspace` too: Chord shares the one wire hold.
		const here = self.open(
			async (context) => runtime.value.host.hold(Workspace, { workspace: session }, context),
			(held) => held.release(),
		);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: thingsPlugin.id("agent"),
				namespace: {
					name: WORKSPACE_TOOLS,
					description: "What you can reach: things here and from above, and the workspaces you have a role in.",
				},
				tools: [things(session), workspaces()],
				// Silent until the session's path has come (the worker's first moments): never a render error.
				sections: [
					section("where", ({ agent }) =>
						where.value.state.value.kind === "live"
							? whereText(where.value.located.value, makeableHere(here.value, agent))
							: undefined,
					),
				],
			}),
		]);
	});
}

/** `things`: what lives at a place (session `session` by default) and comes down to it, as the agents see it there. */
function things(session: WorkspaceId) {
	return defineTool({
		name: agentTool(Workspace.name, "things"),
		description:
			`Things in your session, or in a place (${WORKSPACE_FROM}), and those coming down to it from above, ` +
			"nearest last. Each row's fields say what they mean; `toolsIn` names the namespace of the tools that act " +
			"on a thing.",
		parameters: obj({
			workspace: opt(
				described(WorkspaceId, "The place to list (a `workspaces` row's `workspace`); your session when left out."),
			),
			kind: opt(
				described(
					str(),
					"Only things of this kind (a row's `kind`), or of every kind implementing this interface " +
						"(`p4__environments__machine`: every machine).",
				),
			),
		}),
		structuredOutputSchema: arr(ThingRow),
		replay: "safe",
		execute: async ({ workspace, kind }, api, context) => {
			const namespaces = toolNamespaces(await api.agent(context));
			return answered(await chord(async (ctx) => thingsAt(workspace ?? session, kind, namespaces, ctx), context));
		},
	});
}

/** `workspaces`: the places the agents have a role in, at or below `under`, and the inert places on their paths. */
function workspaces() {
	return defineTool({
		name: agentTool(Workspace.name, "workspaces"),
		description:
			"Workspaces where you have a role, each with your role and its path from Pi, a parent before its " +
			"children; without `kind`, also the places on their paths where you have none (`inert`). Each row's " +
			"fields say what they mean.",
		parameters: obj({
			under: opt(
				described(WorkspaceId, "Only places at or below this one (a row's `workspace`); Pi when left out."),
			),
			kind: opt(described(str(), "Only places of this workspace kind (a row's `kind`), and no inert ones.")),
		}),
		structuredOutputSchema: arr(PlaceRow),
		replay: "safe",
		execute: async ({ under, kind }, _api, context) => {
			return answered(await chord(async (ctx) => placesBelow(under, kind, ctx), context));
		},
	});
}

/**
 * The code-mode namespaces in which `agent`'s scripts can call a tool (the namespaces `api()` shows tools of): each
 * callable tool's extension's namespace.
 */
export function toolNamespaces(agent: Agent): ReadonlySet<string> {
	const of = namespacesOf(agent.extensions);
	const names = new Set<string>();
	for (const tool of agent.callable) {
		const namespace = of.get(tool.name);
		if (namespace !== undefined) names.add(namespace.name);
	}
	return names;
}

/**
 * The rows of `things` at `at` of the kind or interface `kind` names (`undefined`: any), each with the namespace among
 * `namespaces` whose tools act on it.
 */
async function thingsAt(
	at: WorkspaceId,
	kind: string | undefined,
	namespaces: ReadonlySet<string>,
	ctx: Ctx<P4Principal>,
): Promise<ThingRow[]> {
	const view = await ctx.get(ThingKindsView, {});
	const kinds = view.kinds.value;
	const wanted =
		kind === undefined ? NO_KIND : kindNamed(kind, "kind", (name) => name in kinds || name in view.interfaces.value);
	const list = await unlessNotGiven(ctx.get(ThingsList, { workspace: at, kind: wanted, from: "" }));
	if (list === undefined) throw noPlace(at);
	const rows = await readOnce(list.list, ctx);
	// Where each row lives, named: its place is on the agents' own path to `at` (a name theirs to see).
	const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: at });
	if (located.value.kind !== "ready") throw noPlace(at);
	const names = new Map(located.value.path.map((row) => [row.workspace, row.name]));
	const home = (workspace: WorkspaceId) => {
		const name = names.get(workspace);
		// The list came before the path: a home missing from it moved in between.
		if (name === undefined) throw movedMeanwhile(at);
		return { workspace, name };
	};
	return marked(rows, at, {
		overrides: (row) => kinds[row.kind]?.override === true,
		home,
		toolsIn: (row) => toolsIn(row, namespaces),
	});
}

/** The refusal of a `things` call whose list and path disagree: a place moved between the two reads. */
function movedMeanwhile(at: WorkspaceId): Error {
	return forbidden(`a place on ${at}'s path moved while it was read: try again`, {
		message: messages.message("catchingUp"),
	});
}

/**
 * The namespace among `namespaces` whose tools act on `row`'s thing: its kind's agent form, else the agent form of the
 * interface it implements; `undefined` when neither has tools.
 */
export function toolsIn(row: ThingListRow, namespaces: ReadonlySet<string>): string | undefined {
	const own = agentKind(row.kind);
	if (namespaces.has(own)) return own;
	if (row.implements === "") return undefined;
	const shared = agentKind(row.implements);
	return namespaces.has(shared) ? shared : undefined;
}

/** What `marked` reads of a things list's rows besides their order. */
export type RowFacts = {
	/** Whether a row's kind is an override kind (the nearest applies). */
	readonly overrides: (row: ThingListRow) => boolean;
	/** A place on the path, named. */
	readonly home: (workspace: WorkspaceId) => ThingRow["home"];
	/** The namespace whose tools act on a row's thing (`undefined`: none). */
	readonly toolsIn: (row: ThingListRow) => string | undefined;
};

/**
 * The rows of `things` from the rows of `at`'s things list (nearest last), each home named and its tools' namespace
 * given by `facts`, with the override marks: per override kind, among its rows not hidden the last applies
 * (`inEffect`) and overrides the one before it; every other one doesn't.
 */
export function marked(rows: readonly ThingListRow[], at: WorkspaceId, facts: RowFacts): ThingRow[] {
	const inEffect = new Map<KindName, ThingId>();
	const before = new Map<ThingId, ThingId>();
	for (const row of rows) {
		if (!facts.overrides(row) || row.hidden) continue;
		const last = inEffect.get(row.kind);
		if (last !== undefined) before.set(row.thing, last);
		inEffect.set(row.kind, row.thing);
	}
	return rows.map((row) => {
		const effect = facts.overrides(row) ? inEffect.get(row.kind) === row.thing : undefined;
		const overridden = effect === true ? before.get(row.thing) : undefined;
		const tools = facts.toolsIn(row);
		return {
			thing: row.thing,
			name: row.name,
			kind: agentKind(row.kind),
			...(tools === undefined ? {} : { toolsIn: tools }),
			from: row.from === null ? "here" : "above",
			home: facts.home(row.from ?? at),
			may: row.ticks,
			...(row.hidden ? { hidden: true as const } : {}),
			...(effect === undefined ? {} : { inEffect: effect }),
			...(overridden === undefined ? {} : { overrides: overridden }),
		};
	});
}

/**
 * The rows of `workspaces` at or below `under` (Pi when left out) of the workspace kind `kind` names, by path; without
 * `kind`, with the inert places on their paths (`withInert`).
 */
async function placesBelow(
	under: WorkspaceId | undefined,
	kind: string | undefined,
	ctx: Ctx<P4Principal>,
): Promise<PlaceRow[]> {
	const kinds = kind === undefined ? "" : await workspaceKindNamed(kind, ctx);
	const list = await unlessNotGiven(ctx.get(RolePlaces, { under: under ?? PI_WORKSPACE, kinds }));
	if (list === undefined) throw noPlace(under ?? PI_WORKSPACE);
	const rows = await readOnce(list.list, ctx);
	return byPath(kind === undefined ? withInert(rows, under ?? PI_WORKSPACE) : placed(rows));
}

/** `RolePlaces`' rows as `workspaces` answers them: each kind in agent form. */
function placed(rows: readonly RolePlaceRow[]): PlaceRow[] {
	return rows.map(({ workspace, name, kind, role, path }) => ({ workspace, name, kind: agentKind(kind), role, path }));
}

/**
 * `RolePlaces`' rows (`placed`) and, once each, every place on their paths at or below `under` (`PI_WORKSPACE`: from
 * Pi) that is no row: one where the agents have no rung, which only leads to their places (inert). Its path is the
 * row's down to it.
 */
export function withInert(rows: readonly RolePlaceRow[], under: WorkspaceId): PlaceRow[] {
	const answered: PlaceRow[] = placed(rows);
	const listed = new Set<WorkspaceId>(rows.map(({ workspace }) => workspace));
	for (const { path } of rows) {
		// Every row is at or below `under`: it is on the row's path.
		const from = under === PI_WORKSPACE ? 0 : path.findIndex((step) => step.workspace === under);
		path.forEach(({ workspace, name }, i) => {
			if (i < from || listed.has(workspace)) return;
			listed.add(workspace);
			answered.push({ workspace, name, inert: true, path: path.slice(0, i + 1) });
		});
	}
	return answered;
}

/**
 * The workspace kind an agent form `form` names; the kinds view is read only for it (a lookup without `kind` needs
 * none).
 */
async function workspaceKindNamed(form: string, ctx: Ctx<P4Principal>): Promise<KindName> {
	const known = (await ctx.get(ThingKindsView, {})).workspaceKinds.value;
	return kindNamed(form, "workspace kind", (name) => name in known);
}

/**
 * Rows (by key, as `RolePlaces` has them, the inert ones after) ordered by path: the ids from Pi joined, so a parent
 * comes before its children and siblings in a fixed order.
 */
export function byPath<R extends { readonly path: readonly { readonly workspace: WorkspaceId }[] }>(
	rows: readonly R[],
): R[] {
	const keyed = rows.map((row) => ({ key: row.path.map((step) => step.workspace).join("/"), row }));
	keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
	return keyed.map(({ row }) => row);
}

/**
 * The kind an agent form `form` names among those `known` knows; else the model's mistake (`form` is no `what` here),
 * with its fix.
 */
function kindNamed(form: string, what: string, known: (name: KindName) => boolean): KindName {
	const name = kindOfAgent(form);
	if (name === undefined || !known(name))
		throw invalid("args", `${form} is no ${what} here: use a row's \`kind\`, or leave \`kind\` out`);
	return name;
}

/** A whole list's rows as they are now: followed for one look, then let go (a list is sent only while followed). */
async function readOnce<R>(
	list: Watchable<{ readonly rows: readonly R[] }>,
	ctx: Ctx<P4Principal>,
): Promise<readonly R[]> {
	const listed = await list.watch(ctx);
	const rows = listed.value.rows;
	await listed.stop();
	return rows;
}

/**
 * The kinds the agents may make in the session (`here`'s `makes`) that have a make tool in `agent`'s conversation, in
 * agent form, sorted; none while the session's `Workspace` isn't live.
 */
export function makeableHere(here: Reference<typeof Workspace>, agent: Agent): string[] {
	if (here.state.value.kind !== "live" || here.makes === undefined) return [];
	const callable = new Set(agent.callable.map(({ name }) => name));
	return here.makes.value
		.filter((kind) => callable.has(agentTool(kind, "make")))
		.map(agentKind)
		.sort();
}

/**
 * The `where` section: the session and the workspace right above it (its kind's last name part, `workspace` for a
 * plain one), or "right below Pi"; then the kinds the agents may make there (`makeable`, in agent form), when there
 * are some. None while its `Locate` denies.
 */
export function whereText(located: LocateAnswer, makeable: readonly string[]): string | undefined {
	if (located.kind !== "ready") return undefined;
	const { path } = located;
	const session = path.at(-1)!;
	const parent = path.at(-2);
	const here = `You are in ${kindWord(session.kind)} "${session.name}" (${session.workspace})`;
	const at =
		parent === undefined || path.length === 2
			? `${here}, right below Pi.`
			: `${here}, in ${kindWord(parent.kind)} "${parent.name}" (${parent.workspace}).`;
	return makeable.length === 0 ? at : `${at} Here you may make: ${makeable.join(", ")}.`;
}
