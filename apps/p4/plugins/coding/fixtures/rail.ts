// The coding rail's fixtures (target §20, apps.md "Built so the look can change"): named states of the rail model's
// inputs, each a function answering fresh `RailInputs` (its calls recorded in `calls`), for the model's tests
// (`test/rail-model.test.ts`) and for rendering a view over one state at both widths with no running Pi
// (`test/rail-view.test.ts`, through the `coding-fixtures` test plugin). A redesign checks its views against every
// state here. The world: Pi › pi (a project, present) › Fix deploy and Rate limit (sessions); Pi › webshop (a project,
// folded); Pi › Experiments (a plain workspace that opens in a board app); a guest's inert way in.

import {
	AgentKind,
	type ChildRow,
	CodingToolsKind,
	type KindName,
	type ManagedRow,
	NotesKind,
	Plain,
	type SelectionRow,
	SessionDefaultsKind,
	SessionWorkspace,
	type ThingId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { RegisteredApp, RegisteredApps } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { CodingRailRow, CodingRailSection, RailAction, RailRow } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { HeldLevel, LevelMay, RailActs, RailInputs, RailSwitches } from "../rail-model.ts";

/** A fixture's ids: the places and things its states name. */
export const RAIL = {
	pi: "pi-root" as WorkspaceId,
	project: "ws-pi" as WorkspaceId,
	webshop: "ws-webshop" as WorkspaceId,
	experiments: "ws-experiments" as WorkspaceId,
	fixDeploy: "ws-fix-deploy" as WorkspaceId,
	rateLimit: "ws-rate-limit" as WorkspaceId,
	defaults: "th-defaults" as ThingId,
	tools: "th-tools" as ThingId,
	plan: "th-plan" as ThingId,
	anthropic: "th-anthropic" as ThingId,
	hiddenNotes: "th-hidden" as ThingId,
	agent: "th-agent" as ThingId,
} as const;

/** The kinds the fixtures name. */
export const KINDS = {
	plain: Plain.name,
	project: "p4.coding.project" as KindName,
	session: SessionWorkspace.name,
	defaults: SessionDefaultsKind.name,
	tools: CodingToolsKind.name,
	notes: NotesKind.name,
	provider: "p4.providers.anthropic" as KindName,
	agent: AgentKind.name,
	board: "acme.boards.board" as KindName,
} as const;

/** The apps the fixtures name: the coding app and a board app. */
export const APPS = { coding: "p4.coding.app" as ViewId, board: "acme.boards.app" as ViewId } as const;

/** An app as the registry keeps it, drawing nothing. */
const registeredApp = (app: ViewId): RegisteredApp => ({
	app,
	title: messages.message("app"),
	Icon: () => null,
	View: () => null,
	route: undefined,
	listed: true,
});

const CODING_APP = registeredApp(APPS.coding);

/** The fixtures' registered apps: the coding app and the board app, in that order. */
const FIXTURE_APPS: RegisteredApps = {
	byId: new Map([CODING_APP, registeredApp(APPS.board)].map((value) => [value.app, { value, plugin: value.app }])),
	first: CODING_APP,
};

/** A recorded call of the rail's (`RailActs`), by name and its first argument. */
export type Call = { readonly act: keyof RailActs; readonly arg: unknown };

/** A state: its inputs and the calls its acts recorded. */
export type RailFixture = { readonly inputs: RailInputs; readonly calls: Call[] };

/** Every named state (see the file's head). */
export const railFixtures = {
	/** Pi with nothing below it yet. */
	empty: () => fixture({ levels: [level(RAIL.pi, [RAIL.pi], { children: [] })] }),
	/** The root's children not in yet. */
	loading: () =>
		fixture({ levels: [level(RAIL.pi, [RAIL.pi], { children: undefined, may: undefined, makes: undefined })] }),
	/** A level the reader may not open any more: present nowhere, no children. */
	denied: () =>
		fixture({
			levels: [
				level(RAIL.pi, [RAIL.pi], { children: [place(RAIL.webshop, "webshop")] }),
				level(RAIL.webshop, [RAIL.pi, RAIL.webshop], { present: false, children: undefined, may: undefined }),
			],
			expanded: [RAIL.webshop],
		}),
	/** Pi › pi expanded with two sessions, webshop folded, Experiments opening in Board. */
	tree: () => fixture({ levels: treeLevels(), expanded: [RAIL.project] }),
	/** Many rows at one level. */
	manyRows: () =>
		fixture({
			levels: [
				level(RAIL.pi, [RAIL.pi], {
					children: Array.from({ length: 40 }, (_, at) =>
						session(`ws-s${at}` as WorkspaceId, `Session ${at}`, 1000 + at),
					),
				}),
			],
		}),
	/** Names longer than the rail. */
	longNames: () =>
		fixture({
			levels: [
				level(RAIL.pi, [RAIL.pi], {
					children: [
						place(RAIL.project, "A project whose name is far longer than any rail is wide, and then some"),
						session(RAIL.fixDeploy, "A session named at length about everything it should have done today", 5),
					],
				}),
			],
		}),
	/** A guest of one session: Pi and pi inert on the way, the session hers. */
	inert: () =>
		fixture({
			levels: [
				level(RAIL.pi, [RAIL.pi], {
					present: false,
					makes: [],
					children: [inertRow(RAIL.project, KINDS.project, "pi")],
				}),
				level(RAIL.project, [RAIL.pi, RAIL.project], {
					present: false,
					makes: [],
					children: [session(RAIL.fixDeploy, "Fix deploy", 5)],
				}),
			],
		}),
	/** Things on: pi's own and from above, a fixed one, a hidden one (the reader holds Hide), a session expanded. */
	things: () =>
		fixture({
			levels: [
				...treeLevels(),
				level(RAIL.fixDeploy, [RAIL.pi, RAIL.project, RAIL.fixDeploy], {
					kind: KINDS.session,
					children: undefined,
					things: ready([thing(RAIL.agent, KINDS.agent, "Agent", null, { fixed: true })]),
				}),
			],
			expanded: [RAIL.project, RAIL.fixDeploy],
			switches: { showTree: true, showThings: true },
			things: {
				[RAIL.project]: ready([
					thing(RAIL.defaults, KINDS.defaults, "Defaults", null, { fixed: true }),
					thing(RAIL.plan, KINDS.notes, "Release plan", null),
					thing(RAIL.tools, KINDS.tools, "Coding tools", RAIL.pi),
					thing(RAIL.anthropic, KINDS.provider, "Anthropic", RAIL.pi),
					thing(RAIL.hiddenNotes, KINDS.notes, "Old notes", RAIL.pi, { hidden: true }),
				]),
			},
		}),
	/** Things on, a row the reader only manages (Move here, not let in). */
	managedRow: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { showTree: true, showThings: true },
			things: { [RAIL.project]: ready([thing(RAIL.plan, KINDS.notes, "Release plan", null, { letIn: false })]) },
		}),
	/** Things on, the level's listing still loading. */
	thingsLoading: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { showTree: true, showThings: true },
			things: { [RAIL.project]: { kind: "loading" } },
		}),
	/** A plugin's section between Active and Places, its own row look for boards, an action on sessions. */
	pluginSection: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			sections: [...BUILT_IN_SECTIONS, PINNED],
			rows: [...BUILT_IN_ROWS, BOARD_ROWS],
			actions: [SEND_TO_BOARD],
		}),
	/** The tree hidden, a plugin's section alone in the rail. */
	treeHidden: () =>
		fixture({
			levels: treeLevels(),
			sections: [...BUILT_IN_SECTIONS, PINNED],
			switches: { showTree: false, showThings: true },
		}),
	/** The tree hidden and no other section: the rail's empty state. */
	treeHiddenAlone: () => fixture({ levels: treeLevels(), switches: { showTree: false, showThings: false } }),
	/** The coding plugin's entries left out: nothing drawn but the top. */
	noSections: () => fixture({ levels: treeLevels(), sections: [] }),
} satisfies Record<string, () => RailFixture>;

/** A stand-in component (the fixtures carry no real view). */
const Stub: ComponentType<object> = () => null;

/** The coding plugin's own sections, as its web facet contributes them (their components stand-ins). */
export const BUILT_IN_SECTIONS: readonly CodingRailSection[] = [
	{ id: "p4.coding.active", order: 10, Section: Stub },
	{ id: "p4.coding.places", title: messages.message("places"), order: 50, Section: Stub },
];

/** A plugin's section, Pinned, between Active and Places. */
export const PINNED: CodingRailSection = {
	id: "acme.pins.pinned",
	title: messages.message("active"),
	order: 20,
	Section: Stub,
};

/** The coding plugin's session rows' look (stand-ins). */
const BUILT_IN_ROWS: readonly CodingRailRow[] = [{ kind: KINDS.session, Icon: Stub, Line: Stub }];

/** A plugin's look for boards, with an action of its own. */
export const BOARD_ROWS: CodingRailRow = {
	kind: KINDS.board,
	Icon: Stub,
	actions: [{ id: "acme.boards.clear", title: messages.message("open"), order: 60, run: async () => {} }],
};

/** A plugin's action on every session row. */
export const SEND_TO_BOARD: RailAction = {
	id: "acme.boards.send",
	title: messages.message("open"),
	order: 55,
	appliesTo: (row: RailRow) => row.kind === "workspace" && row.workspaceKind === KINDS.session,
	run: async () => {},
};

/** The rail's levels in the tree: Pi, pi expanded with its sessions, webshop folded, Experiments in Board. */
function treeLevels(): HeldLevel[] {
	return [
		level(RAIL.pi, [RAIL.pi], {
			opensWith: { kind: "app", app: APPS.coding },
			children: [
				place(RAIL.project, "pi"),
				place(RAIL.webshop, "webshop"),
				{ ...place(RAIL.experiments, "Experiments"), kind: KINDS.plain },
			],
		}),
		level(RAIL.project, [RAIL.pi, RAIL.project], {
			children: [session(RAIL.fixDeploy, "Fix deploy", 20), session(RAIL.rateLimit, "Rate limit", 10)],
		}),
		level(RAIL.webshop, [RAIL.pi, RAIL.webshop], { children: undefined }),
		level(RAIL.experiments, [RAIL.pi, RAIL.experiments], {
			kind: KINDS.plain,
			opensWith: { kind: "app", app: APPS.board },
			children: [session("ws-board-work" as WorkspaceId, "Board work", 3)],
		}),
	];
}

/** Every tick a held level gives (an Editor's and Share holder's). */
const ALL: LevelMay = { rename: true, move: true, hide: true, share: true };

/** A held level at `path` (its last id `workspace`), present with every tick, `makes` a notebook and a session. */
export function level(workspace: WorkspaceId, path: readonly WorkspaceId[], over: Partial<HeldLevel> = {}): HeldLevel {
	return {
		path,
		kind: workspace === RAIL.pi ? ("p4.things.pi" as KindName) : KINDS.project,
		name: workspace,
		opensWith: null,
		present: true,
		makes: [KINDS.notes, KINDS.session],
		may: ALL,
		children: [],
		things: undefined,
		...over,
	};
}

/** A present place's child row. */
function place(workspace: WorkspaceId, name: string): ChildRow {
	return { workspace, kind: KINDS.project, name, presence: present(0) };
}

/** A present session's child row, last active at `touchedAt`. */
function session(workspace: WorkspaceId, name: string, touchedAt: number): ChildRow {
	return { workspace, kind: KINDS.session, name, presence: present(touchedAt) };
}

/** An inert child row (on the reader's way). */
function inertRow(workspace: WorkspaceId, kind: KindName, name: string): ChildRow {
	return { workspace, kind, name, presence: { kind: "inert" } };
}

/** A present child's facts. */
function present(touchedAt: number): ChildRow["presence"] {
	return {
		kind: "present",
		touchedAt: touchedAt as never,
		attention: "none",
		summary: null,
		marks: {},
	};
}

/** A thing listed at a level: living there (`from` null) or from above. */
function thing(
	id: ThingId,
	kind: KindName,
	name: string,
	from: WorkspaceId | null,
	over: Partial<ManagedRow> = {},
): ManagedRow {
	return {
		thing: id,
		kind,
		implements: "" as KindName,
		name,
		view: null,
		from,
		level: from === null ? 1 : 0,
		hidden: false,
		available: true,
		letIn: true,
		fixed: false,
		shares: false,
		ticks: [],
		...over,
	};
}

/** A ready listing. */
function ready(rows: readonly ManagedRow[]) {
	return { kind: "ready", rows } as const;
}

/** The parts of a state a fixture names. */
type State = {
	readonly levels: readonly HeldLevel[];
	readonly expanded?: readonly WorkspaceId[];
	readonly switches?: RailSwitches;
	readonly things?: Readonly<Record<string, HeldLevel["things"]>>;
	readonly sections?: readonly CodingRailSection[];
	readonly rows?: readonly CodingRailRow[];
	readonly actions?: readonly RailAction[];
	readonly active?: readonly SelectionRow[];
};

/** A state's inputs, its acts recording their calls. */
function fixture(state: State): RailFixture {
	const calls: Call[] = [];
	const record =
		(act: keyof RailActs) =>
		(arg: unknown): Promise<undefined> => {
			calls.push({ act, arg });
			return Promise.resolve(undefined);
		};
	const levels = new Map(
		state.levels.map((held) => {
			const workspace = held.path.at(-1)!;
			const listed = state.things?.[workspace];
			return [workspace, listed === undefined ? held : { ...held, things: listed }] as const;
		}),
	);
	const expanded = new Set(state.expanded ?? []);
	const act: RailActs = {
		setSwitches: record("setSwitches"),
		toggle: record("toggle"),
		openMenu: record("openMenu"),
		navigate: record("navigate"),
		copyLink: record("copyLink"),
		rename: record("rename"),
		hide: record("hide"),
		archive: record("archive"),
		remove: record("remove"),
	};
	const inputs: RailInputs = {
		root: RAIL.pi,
		// Pi opens with the coding app: the address names it with `?app=`.
		choice: { kind: "app", app: APPS.coding },
		// As composed: by order.
		sections: [...(state.sections ?? BUILT_IN_SECTIONS)].sort((a, b) => a.order - b.order),
		rows: new Map((state.rows ?? BUILT_IN_ROWS).map((row) => [row.kind, row])),
		actions: state.actions ?? [],
		iconOf: () => Stub,
		apps: FIXTURE_APPS,
		isOverride: (kind) => kind === KINDS.defaults || kind === KINDS.tools,
		thingName: (_kind, name) => name,
		switches: state.switches ?? { showTree: true, showThings: false },
		levels,
		expanded: (workspace) => expanded.has(workspace),
		selected: undefined,
		active: { kind: "ready", rows: state.active ?? [], moreAfter: false, more: async () => null },
		menuLevels: new Map(),
		linkHref: (path) => path,
		act,
	};
	return { inputs, calls };
}
