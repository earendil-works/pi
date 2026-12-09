// The things plugin's extension on a session's worker (target §6): installed in every conversation, its namespace
// `p4__things__workspace` (the `Workspace` contract's agent form), what lets the agents look around before they act.
// `things` lists what lives at a place (the session by default) and comes down to it, as the agents see it, with the
// override marks; `workspaces` the places they have a role in, each with that role and its path; `open` shows a thing
// to the person who started the turn (`open-tool.ts`); `rename` renames the session, a place or a thing there
// (`rename-tool.ts`); `remove` deletes a thing or a workspace (`remove-tool.ts`); the section `where` says in one line
// where the session is. Each tool reads its lists once, as the agents, in its call scope (`chord`):
// nothing stays followed after the call (`replay: "safe"`). `things` names each row's home from the path `Locate`
// reads after the list: a move between the two reads (a home no longer on the path) fails the call with "try again",
// never an answer pairing old rows with a new path. The `where` section reads a `Locate` of the session the
// extension's object holds for the worker's life: a rename or a move of the session or its parent changes it, nothing
// else does (the prompt cache stays warm); until it is live (a cold worker) it keeps the text the model read last.

import {
	agentKind,
	agentTool,
	arr,
	bool,
	type Ctx,
	contribute,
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
	type RolePlaceRow,
	RolePlaces,
	Rung,
	type Static,
	str,
	ThingId,
	type ThingListRow,
	ThingsList,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	chord,
	defineExtension,
	HarnessPlugins,
	section,
	shownText,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { kindWord, noPlace, WORKSPACE_FROM } from "./agent-make.ts";
import { NO_KIND, sessionWorkspace } from "./contract.ts";
import { answered, defineTool } from "./contract.worker.ts";
import { unlessNotGiven } from "./get-thing.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { type LocateAnswer, NOT_ASKED } from "./locate.ts";
import { messages } from "./messages.ts";
import { openTool } from "./open-tool.ts";
import { thingsPlugin } from "./plugin.ts";
import { removeTool } from "./remove-tool.ts";
import { renameTool } from "./rename-tool.ts";
import { Workspace } from "./workspace.ts";

/** The extension's namespace: the `Workspace` contract's agent form. */
export const WORKSPACE_TOOLS = agentKind(Workspace.name);

/** A thing as `things` answers it (see the tool's description). */
export const ThingRow = obj({
	thing: ThingId,
	name: str(),
	/** The kind's agent form: its tools' namespace. */
	kind: str(),
	from: oneOf("here", "above"),
	/** Where it lives, with that place's name (on the agents' own path). */
	home: obj({ workspace: WorkspaceId, name: str() }),
	/** The agents' ticks on it there, each with every tick it gives. */
	may: arr(str()),
	/** Hidden there (only agents holding Hide there see such rows). */
	hidden: opt(lit(true)),
	/** Override kinds only: whether this one applies there. */
	inEffect: opt(bool()),
	/** Override kinds only, on the one in effect: the one it overrides there. */
	overrides: opt(ThingId),
});

/** A thing as `things` answers it (see `ThingRow`). */
export type ThingRow = Static<typeof ThingRow>;

/** A workspace as `workspaces` answers it: its kind's agent form, the agents' rung there, its path from Pi. */
export const PlaceRow = obj({
	workspace: WorkspaceId,
	name: str(),
	kind: str(),
	role: Rung,
	path: arr(obj({ workspace: WorkspaceId, name: str() })),
});

/** A workspace as `workspaces` answers it (see `PlaceRow`). */
export type PlaceRow = Static<typeof PlaceRow>;

/** Serves the extension on a session's worker: one object for the worker's life, holding the session's `Locate`. */
export function serveAgentTools(host: FacetHost<P4Principal>): void {
	contribute(host, thingsPlugin.id("agent"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const where = self.open(
			async (context) =>
				runtime.value.host.hold(
					Locate,
					{ ...NOT_ASKED, workspace: sessionWorkspace(runtime.value.session) },
					context,
				),
			(located) => located.release(),
		);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: thingsPlugin.id("agent"),
				namespace: {
					name: WORKSPACE_TOOLS,
					description:
						"What you can reach: things here and from above, and the workspaces you have a role in; " +
						"showing a thing to the person you work for; renaming the session, a place or a thing; removing a " +
						"place or a thing.",
				},
				tools: [
					things(sessionWorkspace(runtime.value.session)),
					workspaces(),
					openTool(sessionWorkspace(runtime.value.session)),
					renameTool(sessionWorkspace(runtime.value.session)),
					removeTool(sessionWorkspace(runtime.value.session)),
				],
				// Until the session's path has come (a cold worker's first moments) the line the model read last stays (none
				// at a conversation's very first request): never a render error, never a section dropped and added again.
				sections: [
					section("where", ({ shown }) =>
						where.value.state.value.kind === "live"
							? whereText(where.value.located.value)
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
			`Things here (your session, or ${WORKSPACE_FROM}) and ` +
			"coming down from above, nearest last. A row's `thing` is the id its kind's tools take; its `kind` is the " +
			"namespace of those tools: `api(kind)` shows them. `home` is where it lives; `may` lists what you may do " +
			"with it there. For a kind where only the nearest applies (session defaults, coding tools), `inEffect` " +
			"says whether a row applies there and `overrides` names the one it replaces (none applies where every " +
			"row of its kind is hidden); a `hidden` row is hidden there (you see it because you may show it). `kind` filters by a row's `kind`, or by an interface " +
			"(`p4__environments__machine`: every machine).",
		parameters: obj({ workspace: opt(WorkspaceId), kind: opt(str()) }),
		structuredOutputSchema: arr(ThingRow),
		replay: "safe",
		execute: async ({ workspace, kind }, _api, context) => {
			return answered(await chord(async (ctx) => thingsAt(workspace ?? session, kind, ctx), context));
		},
	});
}

/** `workspaces`: the places the agents have a role in, at or below `under`. */
function workspaces() {
	return defineTool({
		name: agentTool(Workspace.name, "workspaces"),
		description:
			"Workspaces where you have a role (at or below `under`, a row's `workspace`), each with your role and its " +
			"path from Pi, a parent before its children. A row's `workspace` is the id make tools take. `kind` filters " +
			"by a workspace kind (a row's `kind`).",
		parameters: obj({ under: opt(WorkspaceId), kind: opt(str()) }),
		structuredOutputSchema: arr(PlaceRow),
		replay: "safe",
		execute: async ({ under, kind }, _api, context) => {
			return answered(await chord(async (ctx) => placesBelow(under, kind, ctx), context));
		},
	});
}

/** The rows of `things` at `at` of the kind or interface `kind` names (`undefined`: any). */
async function thingsAt(at: WorkspaceId, kind: string | undefined, ctx: Ctx<P4Principal>): Promise<ThingRow[]> {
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
	const homeOf = (home: WorkspaceId) => {
		const name = names.get(home);
		// The list came before the path: a home missing from it moved in between.
		if (name === undefined) throw movedMeanwhile(at);
		return { workspace: home, name };
	};
	return marked(rows, (row) => kinds[row.kind]?.override === true, homeOf, at);
}

/** The refusal of a `things` call whose list and path disagree: a place moved between the two reads. */
function movedMeanwhile(at: WorkspaceId): Error {
	return forbidden(`a place on ${at}'s path moved while it was read: try again`, {
		message: messages.message("catchingUp"),
	});
}

/**
 * The rows of `things` from the rows of `at`'s things list (nearest last), each home named by `home`, with the override
 * marks: per override kind, among its rows not hidden the last applies (`inEffect`) and overrides the one before it;
 * every other one doesn't.
 */
export function marked(
	rows: readonly ThingListRow[],
	overrides: (row: ThingListRow) => boolean,
	home: (workspace: WorkspaceId) => ThingRow["home"],
	at: WorkspaceId,
): ThingRow[] {
	const inEffect = new Map<KindName, ThingId>();
	const before = new Map<ThingId, ThingId>();
	for (const row of rows) {
		if (!overrides(row) || row.hidden) continue;
		const last = inEffect.get(row.kind);
		if (last !== undefined) before.set(row.thing, last);
		inEffect.set(row.kind, row.thing);
	}
	return rows.map((row) => {
		const effect = overrides(row) ? inEffect.get(row.kind) === row.thing : undefined;
		const overridden = effect === true ? before.get(row.thing) : undefined;
		return {
			thing: row.thing,
			name: row.name,
			kind: agentKind(row.kind),
			from: row.from === null ? "here" : "above",
			home: home(row.from ?? at),
			may: row.ticks,
			...(row.hidden ? { hidden: true as const } : {}),
			...(effect === undefined ? {} : { inEffect: effect }),
			...(overridden === undefined ? {} : { overrides: overridden }),
		};
	});
}

/** The rows of `workspaces` at or below `under` (Pi when left out) of the workspace kind `kind` names, by path. */
async function placesBelow(
	under: WorkspaceId | undefined,
	kind: string | undefined,
	ctx: Ctx<P4Principal>,
): Promise<PlaceRow[]> {
	const kinds = kind === undefined ? "" : await workspaceKindNamed(kind, ctx);
	const list = await unlessNotGiven(ctx.get(RolePlaces, { under: under ?? PI_WORKSPACE, kinds, makes: "" }));
	if (list === undefined) throw noPlace(under ?? PI_WORKSPACE);
	return byPath(await readOnce(list.list, ctx)).map((row) => ({ ...row, kind: agentKind(row.kind) }));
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
 * `RolePlaces`' rows (by key, as the list has them) ordered by path: the ids from Pi joined, so a parent comes before
 * its children and siblings in a fixed order.
 */
export function byPath(rows: readonly RolePlaceRow[]): RolePlaceRow[] {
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
 * The `where` section's line: the session and the workspace right above it (its kind's last name part, `workspace`
 * for a plain one), or "right below Pi"; none while its `Locate` denies.
 */
export function whereText(located: LocateAnswer): string | undefined {
	if (located.kind !== "ready") return undefined;
	const { path } = located;
	const session = path.at(-1)!;
	const parent = path.at(-2);
	const here = `You are in ${kindWord(session.kind)} "${session.name}" (${session.workspace})`;
	if (parent === undefined || path.length === 2) return `${here}, right below Pi.`;
	return `${here}, in ${kindWord(parent.kind)} "${parent.name}" (${parent.workspace}).`;
}
