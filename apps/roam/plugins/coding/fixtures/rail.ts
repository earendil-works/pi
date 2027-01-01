// The coding rail's fixtures (target §20, apps.md "Built so the look can change"): named states of the rail model's
// inputs, each a function answering fresh `RailInputs` (its calls recorded in `calls`) with a level source answering
// the state's levels, listings and grouping instead of holding them, for the model's tests (`test/rail-model.test.ts`)
// and for rendering a view over one state at both widths with no running Pi (`test/rail-view.test.ts`, through the
// `coding-fixtures` test plugin). A redesign checks its views against every state here. The world: Pi › Loose ends (a
// session); Pi › pi (a project, present) › Fix deploy and Rate limit (sessions); Pi › webshop (a project, folded); Pi ›
// Experiments (a board plugin's room that opens in its app); a guest's inert way in; a fresh Pi with one session; Loose
// ends and Fix deploy pinned. Things group as the page groups them (`kindGrouping`): the two model provider kinds under
// the interface's heading "Model provider", coding tools and session defaults `override` kinds (first), every kind's
// title its name.

import type {
	ChildRow,
	KindName,
	KindView,
	ManagedRow,
	PluginName,
	ThingId,
	ViewId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { SessionDefaultsKind, SessionMention, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import {
	type Destination,
	type InterfaceHeading,
	type KindGrouping,
	kindGrouping,
	type RegisteredApp,
	type RegisteredApps,
	type Target,
	type WholeHold,
} from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import type { CodingRailRow, CodingRailSection, RailAction, RailRow } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { Pinned } from "../pins.ts";
import type { PinnedRow, PinSource } from "../rail-data.tsx";
import {
	type HeldLevel,
	type LevelAnswer,
	type LevelFacts,
	type LevelMay,
	type LevelSource,
	type RailActs,
	type RailInputs,
	type RailSwitches,
	railMenusOf,
} from "../rail-model.ts";

/** A level of a fixture: what an open level draws and the workspace's own facts (its row's, its menu's). */
export type FixtureLevel = HeldLevel & LevelFacts;

/** A fixture's ids: the places and things its states name. */
export const RAIL = {
	pi: "pi-root" as WorkspaceId,
	project: "ws-pi" as WorkspaceId,
	webshop: "ws-webshop" as WorkspaceId,
	experiments: "ws-experiments" as WorkspaceId,
	fixDeploy: "ws-fix-deploy" as WorkspaceId,
	api: "ws-api" as WorkspaceId,
	rateLimit: "ws-rate-limit" as WorkspaceId,
	loose: "ws-loose" as WorkspaceId,
	defaults: "th-defaults" as ThingId,
	piDefaults: "th-pi-defaults" as ThingId,
	tools: "th-tools" as ThingId,
	plan: "th-plan" as ThingId,
	anthropic: "th-anthropic" as ThingId,
	openai: "th-openai" as ThingId,
	hiddenDocument: "th-hidden" as ThingId,
	agent: "th-agent" as ThingId,
	notes: "th-notes" as ThingId,
} as const;

/** The kinds the fixtures name. */
export const KINDS = {
	project: "pi.coding.project" as KindName,
	session: SessionWorkspace.name,
	defaults: SessionDefaultsKind.name,
	tools: CodingToolsKind.name,
	document: DocumentKind.name,
	provider: "pi.providers.anthropic" as KindName,
	openai: "pi.providers.openai" as KindName,
	board: "acme.boards.board" as KindName,
	room: "acme.boards.room" as KindName,
	agent: "pi.sessions.agent" as KindName,
} as const;

/** The apps the fixtures name: the coding app and a board app. */
export const APPS = { coding: "pi.coding.app" as ViewId, board: "acme.boards.app" as ViewId } as const;

/** An app as the registry keeps it, drawing nothing. */
const registeredApp = (app: ViewId): RegisteredApp => ({
	id: app,
	title: messages.message("app"),
	icon: () => null,
	component: () => null,
	route: undefined,
	settingsPiece: undefined,
	listed: true,
	chrome: undefined,
});

const CODING_APP = registeredApp(APPS.coding);

/** The fixtures' registered apps: the coding app and the board app, in that order. */
const FIXTURE_APPS: RegisteredApps = {
	byId: new Map([CODING_APP, registeredApp(APPS.board)].map((value) => [value.id, { value, plugin: value.id }])),
	first: CODING_APP,
};

/**
 * A recorded call of the rail's (`RailActs`, and a level's granted calls by the rail's name for them), by name and its
 * first argument (`leave`'s both, as `{ session, next }`).
 */
export type Call = {
	readonly act: keyof RailActs | "open" | "rename" | "hide" | "archive" | "remove" | "pin";
	readonly arg: unknown;
};

/** A state: its inputs, the calls its acts recorded, and its levels as its source answers them. */
export type RailFixture = {
	readonly inputs: RailInputs & { readonly source: LevelSource & PinSource };
	readonly calls: Call[];
	readonly levels: ReadonlyMap<WorkspaceId, FixtureLevel>;
};

/** Every named state (see the file's head). */
export const railFixtures = {
	/** A fresh Pi with one session (Mario's first look, 2026-12-08). */
	freshPi: () => fixture({ levels: [level(RAIL.pi, [RAIL.pi], { children: [session(RAIL.loose, "Session", 1)] })] }),
	/** Pi with nothing below it yet. */
	empty: () => fixture({ levels: [level(RAIL.pi, [RAIL.pi], { children: [] })] }),
	/** The root not in yet. */
	loading: () => fixture({ levels: [] }),
	/** A level the reader may not open any more: expanded, its hold refused. */
	denied: () =>
		fixture({
			levels: [level(RAIL.pi, [RAIL.pi], { children: [place(RAIL.webshop, "webshop")] })],
			expanded: [RAIL.webshop],
			refused: { [RAIL.webshop]: { kind: "unavailable", why: undefined } },
		}),
	/** A level whose hold failed: expanded, its words said. */
	levelFailed: () =>
		fixture({
			levels: [level(RAIL.pi, [RAIL.pi], { children: [place(RAIL.webshop, "webshop")] })],
			expanded: [RAIL.webshop],
			refused: { [RAIL.webshop]: { kind: "failed", error: "The server couldn't read webshop." } },
		}),
	/** Pi's session Loose ends, Pi › pi expanded with two sessions, webshop folded, Experiments opening in Board. */
	tree: () => fixture({ levels: treeLevels(), expanded: [RAIL.project] }),
	/** The tree with Loose ends and Fix deploy pinned by the reader (their own mark on its row). */
	pinned: () =>
		fixture({
			levels: treeLevels(),
			pinned: [RAIL.loose, RAIL.fixDeploy],
			expanded: [RAIL.project],
		}),
	/** The tree with webshop expanded and nothing in it. */
	emptyPlace: () =>
		fixture({
			levels: treeLevels().map((each) => (each.path.at(-1) === RAIL.webshop ? { ...each, children: [] } : each)),
			expanded: [RAIL.project, RAIL.webshop],
		}),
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
	/** Things on: pi's own and from above, a fixed one, a hidden one (the reader holds Hide). */
	things: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			shared: [KINDS.document],
			things: {
				[RAIL.project]: ready([
					thing(RAIL.defaults, KINDS.defaults, "Defaults", null, { fixed: true }),
					thing(RAIL.plan, KINDS.document, "Release plan", null, { shares: true }),
					thing(RAIL.tools, KINDS.tools, "Coding tools", RAIL.pi),
					thing(RAIL.anthropic, KINDS.provider, "Anthropic", RAIL.pi),
					thing(RAIL.openai, KINDS.openai, "OpenAI", RAIL.pi),
					thing(RAIL.hiddenDocument, KINDS.document, "Old drafts", RAIL.pi, { hidden: true }),
				]),
				// A session's listing: its agent (a fixed part), a document made there, what comes down from above.
				[RAIL.fixDeploy]: ready([
					thing(RAIL.agent, KINDS.agent, "Agents", null, { fixed: true }),
					thing(RAIL.notes, KINDS.document, "Deploy notes", null),
					thing(RAIL.plan, KINDS.document, "Release plan", RAIL.project),
					thing(RAIL.tools, KINDS.tools, "Coding tools", RAIL.pi),
				]),
			},
		}),
	/** Content shown, the project's release plan a document (a kind with a view): it shows at the top of the project. */
	content: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "content" },
			viewed: [KINDS.document],
			things: {
				[RAIL.project]: ready([
					thing(RAIL.defaults, KINDS.defaults, "Defaults", null, { fixed: true }),
					thing(RAIL.plan, KINDS.document, "Release plan", null, { shares: true }),
					thing(RAIL.tools, KINDS.tools, "Coding tools", RAIL.pi),
				]),
			},
		}),
	/**
	 * Things on, an `override` kind at three levels: Pi's session defaults, the project's overriding them, its folder
	 * api inheriting both (each listing nearest last); the project's document named as Pi's coding tools.
	 */
	overridden: () =>
		fixture({
			levels: [
				...treeLevels().map((each) =>
					each.path.at(-1) === RAIL.project ? { ...each, children: [place(RAIL.api, "api")] } : each,
				),
				level(RAIL.api, [RAIL.pi, RAIL.project, RAIL.api], { children: [] }),
			],
			expanded: [RAIL.project, RAIL.api],
			switches: { things: "all" },
			things: {
				[RAIL.project]: ready([
					thing(RAIL.piDefaults, KINDS.defaults, "Defaults", RAIL.pi),
					thing(RAIL.tools, KINDS.tools, "Coding tools", RAIL.pi),
					thing(RAIL.defaults, KINDS.defaults, "Defaults", null),
					thing(RAIL.plan, KINDS.document, "coding Tools", null),
				]),
				[RAIL.api]: ready([
					thing(RAIL.piDefaults, KINDS.defaults, "Defaults", RAIL.pi),
					thing(RAIL.tools, KINDS.tools, "Coding tools", RAIL.pi),
					thing(RAIL.defaults, KINDS.defaults, "Defaults", RAIL.project),
				]),
			},
		}),
	/**
	 * Things on, names alike at pi: the two providers under their one heading both "Work", a note living there and a
	 * disabled one both "Notes" (documents).
	 */
	sameNames: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			things: {
				[RAIL.project]: ready([
					thing(RAIL.anthropic, KINDS.provider, "Work", RAIL.pi),
					thing(RAIL.openai, KINDS.openai, "Work", RAIL.pi),
					thing(RAIL.plan, KINDS.document, "Notes", null),
					thing(RAIL.hiddenDocument, KINDS.document, "Notes", RAIL.pi, { hidden: true }),
				]),
			},
		}),
	/** Things on, a row the reader only manages (Move here, not let in). */
	managedRow: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			things: {
				[RAIL.project]: ready([
					thing(RAIL.plan, KINDS.document, "Release plan", null, { letIn: false, shares: true }),
				]),
			},
		}),
	/** Things on, a row the reader is let in on but may not share (Move here, no Admin on it). */
	unsharedRow: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			shared: [KINDS.document],
			things: { [RAIL.project]: ready([thing(RAIL.plan, KINDS.document, "Release plan", null)]) },
		}),
	/**
	 * Things on, a thing living here and one from above whose kinds ask a rung the reader lacks here (`places: false`:
	 * every tick held, Admin on the one living here).
	 */
	unplacedRows: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			things: {
				[RAIL.project]: ready([
					thing(RAIL.plan, KINDS.document, "Release plan", null, { shares: true, places: false }),
					thing(RAIL.anthropic, KINDS.provider, "Anthropic", RAIL.pi, { places: false }),
				]),
			},
		}),
	/** Things on, a thing kept from a config file (Move here: none offered on it). */
	keptRow: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			things: {
				[RAIL.project]: ready([
					thing(RAIL.plan, KINDS.document, "Release plan", null, {
						kept: { keeper: "pi.mcp" as PluginName, layer: "pi", file: "mcp.json" },
					}),
				]),
			},
		}),
	/** Things on, the level's listing still loading. */
	thingsLoading: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			switches: { things: "all" },
			things: { [RAIL.project]: { kind: "loading" } },
		}),
	/** A plugin's section before Places, its own row look for boards, an action on sessions. */
	pluginSection: () =>
		fixture({
			levels: treeLevels(),
			expanded: [RAIL.project],
			sections: [...BUILT_IN_SECTIONS, PROJECTS],
			rows: [...BUILT_IN_ROWS, BOARD_ROWS],
			actions: [SEND_TO_BOARD],
		}),
	/** The coding plugin's entries left out: nothing drawn but the top. */
	noSections: () => fixture({ levels: treeLevels(), sections: [] }),
} satisfies Record<string, () => RailFixture>;

/** A stand-in component (the fixtures carry no real view). */
const Stub: ComponentType<object> = () => null;

/** The model providers' interface, as the fixtures' grouping names it. */
export const PROVIDER_INTERFACE = "pi.providers.model-provider" as KindName;

/** A kind's data as the page reads it: only what grouping reads is the fixture's (`override`, `implements`). */
function kindView(name: KindName, over: Partial<KindView> = {}): KindView {
	return {
		name,
		plugin: name.split(".").slice(0, -1).join(".") as PluginName,
		version: 1,
		ticks: [],
		make: null,
		roles: [],
		override: false,
		appliesOnlyBelow: false,
		implements: "" as KindName,
		served: [],
		...over,
	};
}

/** The fixtures' kinds' data: session defaults and coding tools override, the providers implement one interface. */
const FIXTURE_KINDS: Readonly<Record<string, KindView>> = Object.fromEntries(
	[
		kindView(KINDS.defaults, { override: true }),
		kindView(KINDS.tools, { override: true }),
		kindView(KINDS.document),
		kindView(KINDS.provider, { implements: PROVIDER_INTERFACE }),
		kindView(KINDS.openai, { implements: PROVIDER_INTERFACE }),
	].map((view) => [view.name, view]),
);

/** The providers' interface heading, its owner's. */
const PROVIDER_HEADING: InterfaceHeading = {
	interface: { name: PROVIDER_INTERFACE, version: 1, fingerprint: "" },
	title: messages.message("app"),
	icon: Stub,
};

/** How the fixtures' things group: each kind its own, the providers under the heading (its title its message's key). */
export const FIXTURE_GROUPING: KindGrouping = kindGrouping({
	kinds: FIXTURE_KINDS,
	headingOf: (kind) => (FIXTURE_KINDS[kind]?.implements === PROVIDER_INTERFACE ? PROVIDER_HEADING : undefined),
	kindTitle: (kind) => kind,
	kindIcon: () => Stub,
	text: (message) => message.key,
});

/** The coding plugin's own sections, as its web facet contributes them (their components stand-ins). */
export const BUILT_IN_SECTIONS: readonly CodingRailSection[] = [
	{ slot: "body", part: "pi.coding.pinned-section", order: 10, component: Stub },
	{ slot: "body", part: "pi.coding.places", order: 50, component: Stub },
	{ slot: "body", part: "pi.coding.archive-section", order: 90, component: Stub },
];

/** A plugin's section, Projects and sessions, before Places, under its own title. */
export const PROJECTS: CodingRailSection = {
	slot: "body",
	part: "acme.pins.projects",
	title: messages.message("rail"),
	order: 20,
	component: Stub,
};

/** The mention types on the fixtures' page: workspaces, sessions and documents (no other thing kind is mentionable). */
const MENTION_TYPES: ReadonlyMap<string, unknown> = new Map(
	[WorkspaceMention.name, SessionMention.name, DocumentKind.name].map((name) => [name, undefined]),
);

/** The coding plugin's session rows' look (stand-ins). */
const BUILT_IN_ROWS: readonly CodingRailRow[] = [{ kind: KINDS.session, mark: Stub, line: Stub }];

/** A plugin's look for boards, with an action of its own. */
export const BOARD_ROWS: CodingRailRow = {
	kind: KINDS.board,
	icon: Stub,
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
function treeLevels(): FixtureLevel[] {
	return [
		level(RAIL.pi, [RAIL.pi], {
			opensWith: { kind: "app", app: APPS.coding },
			children: [
				place(RAIL.project, "pi"),
				session(RAIL.loose, "Loose ends", 30),
				place(RAIL.webshop, "webshop"),
				{ ...place(RAIL.experiments, "Experiments"), kind: KINDS.room },
			],
		}),
		level(RAIL.project, [RAIL.pi, RAIL.project], {
			children: [session(RAIL.fixDeploy, "Fix deploy", 20), session(RAIL.rateLimit, "Rate limit", 10)],
		}),
		level(RAIL.webshop, [RAIL.pi, RAIL.webshop], { children: undefined }),
		level(RAIL.experiments, [RAIL.pi, RAIL.experiments], {
			kind: KINDS.room,
			opensWith: { kind: "app", app: APPS.board },
			children: [session("ws-board-work" as WorkspaceId, "Board work", 3)],
		}),
	];
}

/** A level's calls, each answering at once (a fixture records them: `fixture`). */
const CALLS = {
	rename: { setName: async () => null, renameThing: async () => null },
	move: { archiveWorkspace: async () => null, removeWorkspace: async () => null, removeThing: async () => null },
	hide: { hideThing: async () => null },
} as const;

/** What a level lets the reader do, by tick: each granted one's stand-in calls. */
export function mayOf(ticks: {
	readonly rename: boolean;
	readonly move: boolean;
	readonly hide: boolean;
	readonly share: boolean;
}): LevelMay {
	return {
		rename: ticks.rename ? CALLS.rename : undefined,
		move: ticks.move ? CALLS.move : undefined,
		hide: ticks.hide ? CALLS.hide : undefined,
		share: ticks.share,
	};
}

/** Every tick a held level gives (an Editor's and Share holder's). */
const ALL: LevelMay = mayOf({ rename: true, move: true, hide: true, share: true });

/** A held level at `path` (its last id `workspace`), present with every tick, `makes` a document and a session. */
export function level(
	workspace: WorkspaceId,
	path: readonly WorkspaceId[],
	over: Partial<FixtureLevel> = {},
): FixtureLevel {
	return {
		path,
		kind: workspace === RAIL.pi ? ("pi.things.pi" as KindName) : KINDS.project,
		name: workspace,
		opensWith: null,
		present: true,
		makes: [KINDS.document, KINDS.session],
		may: ALL,
		children: [],
		...over,
	};
}

/** A present place's child row. */
function place(workspace: WorkspaceId, name: string): ChildRow {
	return { workspace, kind: KINDS.project, name, leaf: false, presence: present(0) };
}

/** A present session's child row, last active at `touchedAt`. */
function session(workspace: WorkspaceId, name: string, touchedAt: number): ChildRow {
	return { workspace, kind: KINDS.session, name, leaf: true, presence: present(touchedAt) };
}

/** An inert child row (on the reader's way: a place holding workspaces). */
function inertRow(workspace: WorkspaceId, kind: KindName, name: string): ChildRow {
	return { workspace, kind, name, leaf: false, presence: { kind: "inert" } };
}

/** A present child's facts. */
function present(touchedAt: number): ChildRow["presence"] {
	return {
		kind: "present",
		touchedAt: touchedAt as never,
		attention: "none",
		summary: null,
		access: { private: false, count: 0, elevated: 0 },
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
		kept: null,
		blocked: null,
		shares: false,
		ticks: [],
		places: true,
		...over,
	};
}

/** A ready listing. */
function ready(rows: readonly ManagedRow[]): WholeHold<ManagedRow> {
	return { kind: "ready", rows };
}

/** The parts of a state a fixture names. */
type State = {
	readonly levels: readonly FixtureLevel[];
	/** Levels whose holds are refused or failed (a level neither given nor here is on its way). */
	readonly refused?: Readonly<Record<string, Exclude<LevelAnswer<never>, { readonly kind: "ready" | "loading" }>>>;
	readonly expanded?: readonly WorkspaceId[];
	readonly pinned?: readonly WorkspaceId[];
	readonly switches?: RailSwitches;
	readonly things?: Readonly<Record<string, WholeHold<ManagedRow>>>;
	/** The thing kinds with a view of their own (`RailInputs.hasViews`); none when left out. */
	readonly viewed?: readonly KindName[];
	/** The thing kinds shared on their own (`RailInputs.sharedAlone`); none when left out. */
	readonly shared?: readonly KindName[];
	readonly sections?: readonly CodingRailSection[];
	readonly rows?: readonly CodingRailRow[];
	readonly actions?: readonly RailAction[];
};

/** A state's inputs, its acts and its levels' calls recording their calls. */
function fixture(state: State): RailFixture {
	const calls: Call[] = [];
	const record =
		(act: Call["act"]) =>
		(arg: unknown): Promise<undefined> => {
			calls.push({ act, arg });
			return Promise.resolve(undefined);
		};
	const recorded = (may: LevelMay): LevelMay => ({
		rename: may.rename === undefined ? undefined : { setName: record("rename"), renameThing: record("rename") },
		move:
			may.move === undefined
				? undefined
				: {
						archiveWorkspace: record("archive"),
						removeWorkspace: record("remove"),
						removeThing: record("remove"),
					},
		hide: may.hide === undefined ? undefined : { hideThing: record("hide") },
		share: may.share,
	});
	// Derive the Selection and the child's mark together. The session menu reads its own facts and pin call.
	const levels = new Map<WorkspaceId, FixtureLevel>();
	const pins: PinnedRow[] = [];
	const menuPins = new Map<WorkspaceId, ReturnType<PinSource["usePin"]>>();
	const pin = async (session: WorkspaceId, pinned: boolean) => {
		calls.push({ act: "pin", arg: { session, pinned } });
	};
	const pinnedIds = state.pinned;
	for (const held of state.levels) {
		const parent = held.path.at(-1)!;
		const children =
			pinnedIds === undefined
				? held.children
				: held.children?.map((child) => {
						const { workspace, name, kind, presence } = child;
						if (kind !== KINDS.session || presence.kind !== "present") return child;
						const path = [...held.path, workspace];
						levels.set(workspace, level(workspace, path, { name, kind, makes: [], may: recorded(ALL) }));
						menuPins.set(workspace, { kind: "ready", value: { path, pin } });
						if (!pinnedIds.includes(workspace)) return child;
						const marks = { [Pinned.name]: true };
						const { touchedAt, attention, summary } = presence;
						pins.push({ row: workspace, name, kind, parent, touchedAt, attention, summary, marks });
						return { ...child, presence: { ...presence, marks } };
					});
		levels.set(parent, { ...held, may: recorded(held.may), children });
	}
	const things = state.things ?? {};
	const expanded = new Set(state.expanded ?? []);
	const act: RailActs = {
		setSwitches: record("setSwitches"),
		toggle: record("toggle"),
		leave: (session, place) => {
			calls.push({ act: "leave", arg: { session, place } });
		},
	};
	// The state's levels as the views would hold them: answered at once (one answer per level), nothing held.
	const answers = new Map<WorkspaceId, LevelAnswer<FixtureLevel>>([
		...[...levels].map(([id, value]) => [id, { kind: "ready", value }] as const),
		...Object.entries(state.refused ?? {}).map(([id, answer]) => [id as WorkspaceId, answer] as const),
	]);
	const answerOf = (workspace: WorkspaceId | undefined) =>
		(workspace === undefined ? undefined : answers.get(workspace)) ?? ON_ITS_WAY;
	// A level's name alone, as an inherited thing's origin reads it.
	const names = new Map<WorkspaceId, LevelAnswer<string>>(
		[...answers].map(([id, answer]) => [
			id,
			answer.kind === "ready" ? { kind: "ready", value: answer.value.name } : answer,
		]),
	);
	const pinned = {
		kind: "ready",
		rows: pins.sort((a, b) => b.touchedAt - a.touchedAt),
		moreAfter: false,
		more: async () => null,
	} as const;
	const source: LevelSource & PinSource = {
		usePinned: () => pinned,
		usePin: (row) => (row ? (menuPins.get(row.workspace) ?? ON_ITS_WAY) : ON_ITS_WAY),
		useLevel: answerOf,
		useRowLevel: answerOf,
		usePathLevel: answerOf,
		useFacts: answerOf,
		useName: (workspace) => names.get(workspace) ?? ON_ITS_WAY,
		useThings: (workspace) => things[workspace] ?? LISTING,
		useGrouping: () => FIXTURE_GROUPING,
	};
	const base = {
		root: RAIL.pi,
		// Pi opens with the coding app: the address names it with `?app=`.
		rows: new Map((state.rows ?? BUILT_IN_ROWS).map((row) => [row.kind, row])),
		actions: state.actions ?? [],
		apps: FIXTURE_APPS,
		sharedAlone: (kind) => state.shared?.includes(kind) === true,
		appTitle: (title) => title.key,
		links: { href: fixtureHref, open: record("open"), replace: record("open") },
		source,
		act,
		// A Pi with no public base: a drag carries the page's own address.
		address: (href: string) => new URL(href, location.href).href,
	} satisfies Partial<RailInputs>;
	const inputs: RailFixture["inputs"] = {
		...base,
		rootPath: [RAIL.pi],
		// As composed: by order.
		sections: [...(state.sections ?? BUILT_IN_SECTIONS)].sort((a, b) => a.order - b.order),
		iconOf: () => Stub,
		mentionTypes: MENTION_TYPES,
		thingName: (_kind, name) => name,
		kindTitle: (kind) => kind,
		hasViews: (kind) => state.viewed?.includes(kind) === true,
		switches: state.switches ?? { things: "none" },
		// The state as named: nothing selected, the named levels open as the address opened them.
		state: {
			useSelected: () => false,
			useOpening: (workspace) => (expanded.has(workspace) ? "path" : "folded"),
		},
		menus: railMenusOf(base),
	};
	return { inputs, calls, levels };
}

/** A listing not in yet. */
const LISTING: WholeHold<ManagedRow> = { kind: "loading" };

/** A level not in yet. */
const ON_ITS_WAY = { kind: "loading" } as const;

/**
 * A link's `href` as the fixtures write it: the target's arrival address from the coding app (`/at/…?from=`), its
 * Settings face's with `/settings`, another app's with `?app=`.
 */
export function fixtureHref(target: Target, to?: Destination): string {
	const thing = target.kind === "thing" ? `/t/${target.thing}` : "";
	const settings = to?.kind === "settings" ? "/settings" : "";
	const piece = to?.kind === "piece" ? `/${to.piece.join("/")}` : "";
	const app = to?.kind === "app" ? `?app=${to.app}` : `?from=${APPS.coding}`;
	return `/at/w/${target.workspace}${thing}${settings}${piece}${app}`;
}
