// The things plugin's tools on a session's worker (target §6): their namespace `pi__things__workspace` (the `Workspace`
// contract's agent form), what lets the agents look around before they act, given through the places and things tools
// thing in effect, each while its switch is on (`worker.ts`, `switchedTools`); the `where` section, installed in every
// conversation, stays whatever the switches.
// `things` lists what lives at a place (the session by default) and comes down to it, as the agents see it, with the
// override marks and, per row, the code-mode namespace of the tools the calling conversation's scripts can call for
// it: the thing's own (an MCP server's, its tools naming it), else its kind's or its interface's (`toolsIn`), read from the agent the call's task phase resolved: what `api()` shows for
// that same agent (a selection changed while a script runs can reach this call before the script's own lookups);
// `workspaces` the places they have a role in, each with that role and its path, and the ancestors of those places
// where they have none, inert (named, nothing else); `open` shows a thing to the people viewing the session
// (`open-tool.ts`); `rename` renames the session, a place or a thing there (`rename-tool.ts`); `remove` deletes a thing
// or a workspace (`remove-tool.ts`); `archive` and `restore` archive a workspace and bring it back (`archive-tool.ts`);
// `move` moves a workspace or a thing to another place, `preview-move` reads what a workspace's move would take
// (`move-tool.ts`); `archived` lists what a restore brings back (`archive-tool.ts`); `hide` and `show_things` hide what
// comes down to a place (`hide-tools.ts`); `roles`, `candidates`, `set_role`, `set_role_extra`, `unset_role`,
// `set_private` and `preview_private` are Share (`share-tools.ts`), `invite`, `preview_invite`, `invites`,
// `invite_link` and `revoke_invite` its invite links (`invite-tools.ts`), and `groups`, `group`, `make_group`,
// `rename_group`, `remove_group`, `add_member` and `remove_member` its groups (`group-tools.ts`);
// `ask`, `requests` and `withdraw` handle this session's questions for people (`request-tools.ts`);
// the section `where` says where the session is and what the agents may make there
// with a make tool the model can use. Every field of an answer is described in its schema
// (`described`): code mode shows the descriptions beside the fields' types. Each tool reads its lists once, as the
// agents, in its call scope (`chord`): nothing stays followed after the call (`replay: "safe"`). `things` names each
// row's home from the path `Locate` reads after the list: a move between the two reads (a home no longer on the path)
// fails the call with "try again", never an answer pairing old rows with a new path. The `where` section reads a
// `Locate` of the session the extension's object holds for the worker's life, and the session's `Workspace` from the
// open harness's objects (`SessionHarness`): a move of the session or its parent, or a change of what the
// agents may make there (`makes`: a role, a plugin installed or removed, an `override` thing made) changes it, and so
// does a make tool offered or withdrawn; nothing else does (the prompt cache stays warm). Until the `Locate` is live (a
// cold worker) it keeps the text the model read last.

import {
	ATTENTION,
	agentKind,
	agentTool,
	arr,
	bool,
	type Ctx,
	contribute,
	described,
	EpochMs,
	type FacetHost,
	forbidden,
	invalid,
	type KindName,
	kindOfAgent,
	Locate,
	type LocateAnswer,
	lit,
	thingsMessages as messages,
	NO_KIND,
	NOT_ASKED,
	obj,
	oneOf,
	opt,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	type RolePlaceRow,
	RolePlaces,
	Rung,
	type SessionId,
	type Static,
	str,
	ThingId,
	ThingKindsView,
	type ThingListRow,
	ThingsList,
	union,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type Agent,
	CODEMODE_TOOL_NAME,
	chord,
	defineExtension,
	namespacesOf,
	section,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { kindWord, noPlace, WORKSPACE_FROM } from "./agent-make.ts";
import { archivedTool, archiveTool, restoreTool } from "./archive-tool.ts";
import { HarnessPlugins, SessionHarness, shownText } from "./contract.worker.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { groupTools } from "./group-tools.ts";
import { answered, type CodeModeTool, defineTool } from "./harness-part.ts";
import { hideTools } from "./hide-tools.ts";
import { inviteTools } from "./invite-tools.ts";
import { readOnce } from "./list-reads.ts";
import { moveTool, previewMoveTool } from "./move-tool.ts";
import { openTool } from "./open-tool.ts";
import { harnessPlugin } from "./plugin.ts";
import { removeTool } from "./remove-tool.ts";
import { renameTool } from "./rename-tool.ts";
import { requestTools } from "./request-tools.ts";
import { shareTools } from "./share-tools.ts";

/** The extension's namespace: the `Workspace` contract's agent form. */
export const WORKSPACE_TOOLS = agentKind(Workspace.name);

/** A place's id and name, as a row's `home` and each step of a `path` give it. */
const Place = obj({
	workspace: described(WorkspaceId, "The place's id."),
	name: described(str(), "The place's name."),
});

/** A thing as `things` answers it: each field says what it means to the model reading it (`api()`). */
export const ThingRow = obj({
	thing: described(ThingId, "The thing's id: what to pass when a tool takes one for it."),
	name: described(str(), "The thing's name."),
	kind: described(
		str(),
		"The thing's kind, as code-mode names write it (its name with `__` for each dot): what the `kind` filter takes.",
	),
	toolsIn: opt(
		described(
			str(),
			"The code-mode namespace of the tools you can call for this thing's kind, or for the interface it " +
				'implements (every kind implementing one interface shares the interface\'s): `api("<namespace>")` lists ' +
				"them, and their parameters say which take this thing's id. Absent: you can call no tool of its kind " +
				"or interface here.",
		),
	),
	from: described(
		oneOf("here", "above"),
		"`here`: it lives in the place you asked about. `above`: it lives in a place above that one and comes down " +
			"to it, so it applies there too.",
	),
	home: described(
		Place,
		"Where it lives: that place's id and name (on the path from the root to the place you asked about).",
	),
	may: described(
		arr(str()),
		"What you may do with it as seen from the place you asked about: your ticks on it there (`read`, `write`, " +
			"`use`, `configure`, ...), with every tick one of them gives; for a hidden row, what showing it again would " +
			"give. A tool checks your access again when it opens the thing, which can differ from this list.",
	),
	hidden: opt(
		described(lit(true), "Hidden there: it applies to nobody there. You see it only because you may show it again."),
	),
	inEffect: opt(
		described(
			bool(),
			"Only for a kind where only the nearest one applies: whether this one is the " +
				"one that applies there. Of such rows not hidden, the last is in effect; none is where every one is hidden.",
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
const PlacePath = described(arr(Place), "The places from the root down to it, itself last, each with its id and name.");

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
			"Its workspace kind, as code-mode names write it (its name with `__` for each dot): what the `kind` filter " +
				"takes, for a kind installed now.",
		),
		role: described(Rung, "Your effective role at this workspace."),
		path: PlacePath,
		madeAt: described(EpochMs, "When it was made (epoch ms)."),
		touchedAt: described(EpochMs, "Its last input or answer (epoch ms)."),
		attention: described(oneOf(...ATTENTION), "`working`: a run is going on."),
	}),
	obj({
		workspace: described(WorkspaceId, "The place's id."),
		name: described(str(), "The place's name."),
		inert: described(
			lit(true),
			"An ancestor of a listed workspace where you have no role: named only; `things` refuses it and you can't " +
				"make there.",
		),
		path: PlacePath,
	}),
]);

/** A workspace as `workspaces` answers it (see `PlaceRow`). */
export type PlaceRow = Static<typeof PlaceRow>;

/** The namespace of the places and things tools, as `switchedTools` gives them. */
export const PLACES_NAMESPACE = {
	name: WORKSPACE_TOOLS,
	description:
		"What you can reach: places and things here and above, workspaces; show one to people; rename, move, archive, " +
		"restore, remove, hide; roles, invites, groups; ask people questions, for Admin (an elevation) or for a thing.",
	instructions:
		"Ids come from reads: a place's `workspace` from `workspaces`, a thing's from `things`, a party (a person, a " +
		"group, a session's agents) from `candidates` or `roles`, a group from `groups` or `make_group`, an invite link " +
		"from `invite` or `invites`; each parameter's description names its source. Where a tool's `workspace` is " +
		"optional, it is your session when left out. Your role where a tool acts decides, checked at each call: you are " +
		"Editor of your own session; renaming and moving need Editor, hiding and Share (roles, Private, invite links, " +
		"groups) Admin. A refusal says what your role lacks there.",
};

/** The tools of `pi__things__workspace` for session `session`'s agents, in the order the switches list them. */
export function placesTools(session: SessionId): CodeModeTool[] {
	return [
		things(session),
		workspaces(),
		openTool(session),
		renameTool(session),
		removeTool(session),
		archiveTool(session),
		restoreTool(),
		archivedTool(),
		moveTool(),
		previewMoveTool(),
		...hideTools(session),
		...shareTools(session),
		...inviteTools(session),
		...groupTools(session),
		...requestTools(session),
	];
}

/**
 * Serves the extension on a session's worker: one object for the worker's life, holding the session's `Locate` (for
 * the `where` section, which reads what may be made from the open harness's objects).
 */
export function serveAgentTools(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, harnessPlugin.id("things"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const session = runtime.value.session;
		const where = self.open(
			async (context) => runtime.value.host.hold(Locate, { ...NOT_ASKED, workspace: session }, context),
			(located) => located.release(),
		);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: harnessPlugin.id("things"),
				// Until the session's path has come (a cold worker's first moments) the line the model read last stays (none
				// at a conversation's very first request): never a render error, never a section dropped and added again.
				sections: [
					section("where", ({ agent, shown }) =>
						where.value.state.value.kind === "live"
							? whereText(where.value.located.value, makeableHere(harness.value?.objects?.here, agent))
							: shownText(shown, "where"),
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
			"nearest last. Each row's fields say what they mean; `toolsIn` names the namespace of the tools you can " +
			"call for a thing's kind.",
		parameters: obj({
			workspace: opt(
				described(WorkspaceId, "The place to list (a `workspaces` row's `workspace`); your session when left out."),
			),
			kind: opt(
				described(
					str(),
					"Only things of this kind (a row's `kind`), or of every kind implementing this interface (its name as " +
						"code-mode names write it).",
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
			"Workspaces where you have a role, each with your role and its path from the root, a parent before its " +
			"children; without `kind`, also their ancestors where you have none (`inert`). Places where you have no " +
			"role are not listed. Each row's fields say what they mean.",
		parameters: obj({
			under: opt(
				described(WorkspaceId, "Only places at or below this one (a row's `workspace`); the root when left out."),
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
 * The code-mode namespaces in which `agent`'s scripts can call a tool (those `api()` shows tools of for that agent):
 * by the agent form each callable tool is named under, and, of those of a thing's own (its tools name it: an MCP
 * server's), by thing.
 */
export function toolNamespaces(agent: Agent): ToolNamespaces {
	const of = namespacesOf(agent.extensions);
	const kinds = new Map<string, string>();
	const things = new Map<ThingId, string>();
	for (const tool of agent.callable) {
		const namespace = of.get(tool.name);
		if (namespace === undefined) continue;
		kinds.set(tool.name.slice(0, tool.name.lastIndexOf("__")), namespace.name);
		// The harness installs the parts' tools as given: one naming its thing is a code-mode tool (`CodeModeTool`).
		const thing = (tool as CodeModeTool).thing;
		if (thing !== undefined) things.set(thing, namespace.name);
	}
	return { kinds, things };
}

/**
 * The namespaces scripts can call tools in (see `toolNamespaces`): by the agent form of the kind or interface the tools
 * are named under (its own namespace, or the one they are listed in: a tool switches kind's in its switched tools'),
 * and those of things' own by thing.
 */
export type ToolNamespaces = {
	readonly kinds: ReadonlyMap<string, string>;
	readonly things: ReadonlyMap<ThingId, string>;
};

/**
 * The rows of `things` at `at` of the kind or interface `kind` names (`undefined`: any), each with the namespace among
 * `namespaces` of the tools callable for its kind or interface.
 */
async function thingsAt(
	at: WorkspaceId,
	kind: string | undefined,
	namespaces: ToolNamespaces,
	ctx: Ctx<PiRoamPrincipal>,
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
 * The namespace among `namespaces` of the tools callable for `row`: the thing's own (its tools name it), else that of
 * the tools named under its kind, else under the interface it implements; `undefined` when none has tools.
 */
export function toolsIn(row: ThingListRow, namespaces: ToolNamespaces): string | undefined {
	const thing = namespaces.things.get(row.thing);
	if (thing !== undefined) return thing;
	const own = namespaces.kinds.get(agentKind(row.kind));
	if (own !== undefined) return own;
	return row.implements === "" ? undefined : namespaces.kinds.get(agentKind(row.implements));
}

/** What `marked` reads of a things list's rows besides their order. */
export type RowFacts = {
	/** Whether a row's kind is an override kind (the nearest applies). */
	readonly overrides: (row: ThingListRow) => boolean;
	/** A place on the path, named. */
	readonly home: (workspace: WorkspaceId) => ThingRow["home"];
	/** The namespace of the tools callable for a row's kind or interface (`undefined`: none). */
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
 * `kind`, with the inert ancestors of those places (`withInert`).
 */
async function placesBelow(
	under: WorkspaceId | undefined,
	kind: string | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<PlaceRow[]> {
	const root = under ?? PI_WORKSPACE;
	const named = kind === undefined ? "" : await workspaceKindNamed(kind, ctx);
	const list = await unlessNotGiven(
		ctx.get(RolePlaces, { under: root, kind: named, containers: false, makes: "", activity: true }),
	);
	if (list === undefined) throw noPlace(root);
	const rows = await readOnce(list.list, ctx);
	return byPath(kind === undefined ? withInert(rows, root) : placed(rows));
}

/** `RolePlaces`' rows as `workspaces` answers them: each kind in agent form. */
function placed(rows: readonly RolePlaceRow[]): PlaceRow[] {
	// The list is asked with `activity`: every row carries it.
	return rows.map(({ workspace, name, kind, role, path, activity }) => ({
		workspace,
		name,
		kind: agentKind(kind),
		role,
		path,
		...activity!,
	}));
}

/**
 * `RolePlaces`' rows (`placed`) and, once each, the ancestors of their places at or below `under` that are no row: ones
 * where the agents have no rung, which only lead to their places (inert). Each row's path is walked up from its parent
 * and stops at the first step listed already (a row, or an inert place added before: everything above it is covered)
 * or at `under`, so a subtree of rows reads one step per row. An inert row's path is the row's down to it.
 */
export function withInert(rows: readonly RolePlaceRow[], under: WorkspaceId): PlaceRow[] {
	const answered: PlaceRow[] = placed(rows);
	const listed = new Set<WorkspaceId>(rows.map(({ workspace }) => workspace));
	for (const { workspace, path } of rows) {
		if (workspace === under) continue;
		for (let i = path.length - 2; i >= 0; i--) {
			const { workspace: at, name } = path[i]!;
			if (listed.has(at)) break;
			listed.add(at);
			answered.push({ workspace: at, name, inert: true, path: path.slice(0, i + 1) });
			if (at === under) break;
		}
	}
	return answered;
}

/**
 * The workspace kind an agent form `form` names; the kinds view is read only for it (a lookup without `kind` needs
 * none).
 */
async function workspaceKindNamed(form: string, ctx: Ctx<PiRoamPrincipal>): Promise<KindName> {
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

/**
 * The make tools the model may use in the session: of the kinds `here`'s `makes` offers, each whose make tool
 * (`<agent form>__make`) the request offers the model directly, or that its scripts can call while the model is
 * offered code mode; sorted. A make listed in another kind's namespace isn't told (a set's, beside the tools it
 * switches: `api()` shows it there), so a set costs an Admin's requests nothing. None while there are no session objects (no holding applied) or the session's
 * `Workspace` isn't live.
 */
export function makeableHere(here: Reference<typeof Workspace> | undefined, agent: Agent): string[] {
	if (here === undefined || here.state.value.kind !== "live" || here.makes === undefined) return [];
	const offered = new Set(agent.tools.map(({ name }) => name));
	const told = agent.callable.filter(
		({ name, namespace }) => namespace === undefined || name.startsWith(`${namespace.name}__`),
	);
	const scripts = offered.has(CODEMODE_TOOL_NAME) ? new Set(told.map(({ name }) => name)) : undefined;
	return here.makes.value
		.map((kind) => agentTool(kind, "make"))
		.filter((tool) => offered.has(tool) || scripts?.has(tool) === true)
		.sort();
}

/**
 * The `where` section: the session and the workspace right above it by kind (its kind's last name part) and id, or "in
 * no workspace" right below the root; then the make tools the model may use there (`makeable`), when there are some.
 * None while its `Locate` denies. No names: a rename (a session's first, automatic one too) would change the leading
 * prompt, a full cache miss on models that take no system message mid-conversation; the ids never change.
 */
export function whereText(located: LocateAnswer, makeable: readonly string[]): string | undefined {
	if (located.kind !== "ready") return undefined;
	const { path } = located;
	const session = path.at(-1)!;
	const parent = path.at(-2);
	const here = `You are in ${kindWord(session.kind)} ${session.workspace}`;
	const at =
		parent === undefined || path.length === 2
			? `${here}, in no workspace: right below the root, which people see as Global.`
			: `${here}, in ${kindWord(parent.kind)} ${parent.workspace}.`;
	return makeable.length === 0 ? at : `${at} You may make things here with ${makeable.join(", ")}.`;
}
