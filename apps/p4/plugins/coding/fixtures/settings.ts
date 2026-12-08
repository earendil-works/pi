// The coding settings sheet's fixtures (target §20, apps.md "Built so the look can change"): named states of the sheet
// model's inputs, each a function answering fresh `SettingsInputs` (its calls recorded), for the model's tests
// (`test/settings-model.test.ts`) and for rendering the sheet over one state at both widths with no running Pi
// (`test/settings-sheet.test.ts`, through the `coding-fixtures` test plugin). The world: Pi › pi (a project) › Fix
// deploy (a session); Pi has the seeded Defaults and coding tools and an Anthropic sign-in; pi has its own Defaults, a
// notebook and project rules (one per place); the sections are the built-ins' (Model and folder, Tools, Model
// providers, Machines) plus Instructions (a one-per-place kind) and a plugin's custom Ports, at the root only.

import {
	CodingToolsKind,
	InstructionsKind,
	type KindName,
	type KindView,
	MachineV1,
	type ManagedRow,
	ModelProviderV1,
	NotesKind,
	SessionDefaultsKind,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ComponentType } from "react";
import type { CodingSettingsSection, SettingsLevel } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { SettingsActs, SettingsInputs, SettingsMay } from "../settings-model.ts";

/** The fixtures' ids. */
export const SET = {
	pi: "pi-root" as WorkspaceId,
	project: "ws-pi" as WorkspaceId,
	session: "ws-fix-deploy" as WorkspaceId,
	piDefaults: "th-pi-defaults" as ThingId,
	defaults: "th-defaults" as ThingId,
	piTools: "th-pi-tools" as ThingId,
	tools: "th-tools" as ThingId,
	anthropic: "th-anthropic" as ThingId,
	openai: "th-openai" as ThingId,
	oldLogin: "th-old-login" as ThingId,
	plan: "th-plan" as ThingId,
	piRules: "th-pi-rules" as ThingId,
	rules: "th-rules" as ThingId,
	board: "th-board" as ThingId,
} as const;

/** The kinds the fixtures name. */
export const SETTING_KINDS = {
	defaults: SessionDefaultsKind.name,
	tools: CodingToolsKind.name,
	anthropic: "p4.providers.anthropic" as KindName,
	openai: "p4.providers.openai" as KindName,
	providers: ModelProviderV1.name,
	machines: MachineV1.name,
	instructions: InstructionsKind.name,
	notes: NotesKind.name,
	board: "acme.boards.board" as KindName,
} as const;

/** A stand-in component. */
const Stub: ComponentType<object> = () => null;

/** The sections: the built-ins', Instructions, and a plugin's Ports at the root only. */
export const SECTIONS: readonly CodingSettingsSection[] = [
	section("p4.sessions.defaults", 10, ["root", "place", "session"], { kind: "thing", name: SETTING_KINDS.defaults }),
	section("p4.tools.tools", 20, ["root", "place", "session"], { kind: "thing", name: SETTING_KINDS.tools }),
	section("p4.providers.providers", 30, ["root", "place"], { kind: "interface", name: SETTING_KINDS.providers }),
	section("p4.environments.machines", 40, ["root", "place"], { kind: "interface", name: SETTING_KINDS.machines }),
	section("p4.prompt.instructions", 50, ["root", "place", "session"], {
		kind: "thing",
		name: SETTING_KINDS.instructions,
	}),
	{
		id: "acme.ports.ports",
		title: messages.message("open"),
		order: 70,
		levels: ["root"],
		type: "custom",
		Section: Stub,
		Summary: Stub,
	},
];

/** A standard section over `kind`. */
function section(
	id: string,
	order: number,
	levels: readonly SettingsLevel[],
	kind: { readonly kind: "thing" | "interface"; readonly name: KindName },
): CodingSettingsSection {
	return { id, title: messages.message("open"), order, levels, type: "kind", kind };
}

/** The kinds' data: which are `override` or one per place, what each implements. */
export const KIND_VIEWS: Readonly<Record<string, KindView>> = {
	[SETTING_KINDS.defaults]: kindView(SETTING_KINDS.defaults, { override: true }),
	[SETTING_KINDS.tools]: kindView(SETTING_KINDS.tools, { override: true }),
	[SETTING_KINDS.anthropic]: kindView(SETTING_KINDS.anthropic, { implements: SETTING_KINDS.providers }),
	[SETTING_KINDS.openai]: kindView(SETTING_KINDS.openai, { implements: SETTING_KINDS.providers }),
	[SETTING_KINDS.instructions]: kindView(SETTING_KINDS.instructions, { onePerPlace: true }),
	[SETTING_KINDS.notes]: kindView(SETTING_KINDS.notes, {}),
	[SETTING_KINDS.board]: kindView(SETTING_KINDS.board, {}),
};

/** A kind's view as the kinds view gives it, its fields the sheet reads set. */
function kindView(
	name: KindName,
	over: { readonly override?: boolean; readonly onePerPlace?: boolean; readonly implements?: KindName },
): KindView {
	return {
		name,
		implements: over.implements ?? ("" as KindName),
		override: over.override ?? false,
		onePerPlace: over.onePerPlace ?? false,
	} as unknown as KindView;
}

/** An Editor's actions there. */
export const EDITOR: SettingsMay = { rename: true, move: true, hide: true };

/** A Participant's: none. */
export const PARTICIPANT: SettingsMay = { rename: false, move: false, hide: false };

/** What an Editor of pi may make there (Defaults and coding tools only while none lives here). */
const EDITOR_MAKES: readonly KindName[] = [
	SETTING_KINDS.notes,
	SETTING_KINDS.tools,
	SETTING_KINDS.anthropic,
	SETTING_KINDS.openai,
	SETTING_KINDS.instructions,
];

/** A recorded call of the sheet's. */
export type SettingsCall = { readonly act: keyof SettingsActs; readonly args: readonly unknown[] };

/** A state: its inputs and the calls its acts recorded. */
export type SettingsFixture = { readonly inputs: SettingsInputs; readonly calls: SettingsCall[] };

/** Every named state (see the file's head). */
export const settingsFixtures = {
	/** Pi, the rail's root: its own seeded Defaults and coding tools, a sign-in, rules. */
	root: () =>
		fixture({
			level: SET.pi,
			at: "root",
			rows: [
				row(SET.piDefaults, SETTING_KINDS.defaults, "Defaults", null, { fixed: true }),
				row(SET.piTools, SETTING_KINDS.tools, "Coding tools", null, { fixed: true }),
				row(SET.anthropic, SETTING_KINDS.anthropic, "Anthropic", null),
				row(SET.piRules, SETTING_KINDS.instructions, "Base rules", null),
			],
		}),
	/** pi: its own Defaults, Pi's coding tools from above, a sign-in from above, one here, one hidden here. */
	place: () =>
		fixture({
			level: SET.project,
			at: "place",
			rows: [
				row(SET.piDefaults, SETTING_KINDS.defaults, "Defaults", SET.pi),
				row(SET.piTools, SETTING_KINDS.tools, "Coding tools", SET.pi),
				row(SET.anthropic, SETTING_KINDS.anthropic, "Anthropic", SET.pi),
				row(SET.oldLogin, SETTING_KINDS.openai, "Old login", SET.pi, { hidden: true }),
				row(SET.piRules, SETTING_KINDS.instructions, "Base rules", SET.pi),
				row(SET.board, SETTING_KINDS.board, "Q1 board", SET.pi),
				row(SET.defaults, SETTING_KINDS.defaults, "Defaults", null, { fixed: true }),
				row(SET.openai, SETTING_KINDS.openai, "OpenAI", null),
				row(SET.rules, SETTING_KINDS.instructions, "Project rules", null),
				row(SET.plan, SETTING_KINDS.notes, "Release plan", null),
			],
		}),
	/** A session: Defaults and coding tools from above, nothing of its own. */
	session: () =>
		fixture({
			level: SET.session,
			at: "session",
			rows: [
				row(SET.piDefaults, SETTING_KINDS.defaults, "Defaults", SET.pi),
				row(SET.defaults, SETTING_KINDS.defaults, "Defaults", SET.project, { fixed: true }),
				row(SET.piTools, SETTING_KINDS.tools, "Coding tools", SET.pi),
				row(SET.anthropic, SETTING_KINDS.anthropic, "Anthropic", SET.pi),
				row(SET.piRules, SETTING_KINDS.instructions, "Base rules", SET.pi),
				row(SET.rules, SETTING_KINDS.instructions, "Project rules", SET.project),
			],
			makes: [...EDITOR_MAKES, SETTING_KINDS.defaults],
		}),
	/** A quiet place: Pi's override things hidden here, none in effect. */
	quiet: () =>
		fixture({
			level: SET.project,
			at: "place",
			showsThings: false,
			rows: [
				row(SET.piDefaults, SETTING_KINDS.defaults, "Defaults", SET.pi, { hidden: true }),
				row(SET.piTools, SETTING_KINDS.tools, "Coding tools", SET.pi, { hidden: true }),
			],
			makes: [...EDITOR_MAKES, SETTING_KINDS.defaults],
		}),
	/** pi's own coding tools here, Pi's above: Use the one above again. */
	toolsHere: () =>
		fixture({
			level: SET.project,
			at: "place",
			rows: [
				row(SET.piTools, SETTING_KINDS.tools, "Coding tools", SET.pi),
				row(SET.tools, SETTING_KINDS.tools, "Coding tools", null),
			],
			makes: [SETTING_KINDS.notes],
		}),
	/** A Participant of pi: everything read only, nothing hidden. */
	participant: () =>
		fixture({
			level: SET.project,
			at: "place",
			may: PARTICIPANT,
			makes: [],
			rows: [
				row(SET.piDefaults, SETTING_KINDS.defaults, "Defaults", SET.pi),
				row(SET.piTools, SETTING_KINDS.tools, "Coding tools", SET.pi),
				row(SET.anthropic, SETTING_KINDS.anthropic, "Anthropic", SET.pi),
				row(SET.plan, SETTING_KINDS.notes, "Release plan", null),
			],
		}),
	/** The listing not in yet. */
	loading: () => fixture({ level: SET.project, at: "place", rows: undefined }),
	/** The level gone for the reader. */
	denied: () => fixture({ level: SET.project, at: "place", rows: "denied" }),
	/** A section the address names that isn't here. */
	unknownSection: () => fixture({ level: SET.project, at: "place", rows: [], shown: "acme.gone.section" }),
} satisfies Record<string, () => SettingsFixture>;

/** A management row of the level's listing: living here (`from` null) or from above. */
function row(
	thing: ThingId,
	kind: KindName,
	name: string,
	from: WorkspaceId | null,
	over: Partial<ManagedRow> = {},
): ManagedRow {
	const view = KIND_VIEWS[kind];
	return {
		thing,
		kind,
		implements: (view?.implements ?? "") as KindName,
		name,
		view: null,
		from,
		level: from === null ? 2 : from === SET.pi ? 0 : 1,
		hidden: false,
		available: true,
		letIn: true,
		fixed: false,
		shares: false,
		ticks: [],
		...over,
	};
}

/** The parts of a state a fixture names. */
type State = {
	readonly level: WorkspaceId;
	readonly at: SettingsLevel;
	readonly rows: readonly ManagedRow[] | undefined | "denied";
	readonly makes?: readonly KindName[];
	readonly may?: SettingsMay;
	readonly showsThings?: boolean;
	readonly shown?: string;
};

/** A state's inputs, its acts recording their calls. */
function fixture(state: State): SettingsFixture {
	const calls: SettingsCall[] = [];
	const record =
		(act: keyof SettingsActs) =>
		(...args: readonly unknown[]): Promise<undefined> => {
			calls.push({ act, args });
			return Promise.resolve(undefined);
		};
	const act: SettingsActs = {
		open: record("open"),
		close: record("close"),
		hide: record("hide"),
		remove: record("remove"),
		rename: record("rename"),
		setShowsThings: record("setShowsThings"),
		openThing: record("openThing"),
	};
	// Nearest last, as the listing comes: by each row's level.
	const rows =
		state.rows === undefined || state.rows === "denied"
			? state.rows
			: [...state.rows].sort((a, b) => a.level - b.level);
	const inputs: SettingsInputs = {
		level: state.level,
		at: state.at,
		name: state.level,
		sections: SECTIONS,
		rows: rows === undefined ? { kind: "loading" } : rows === "denied" ? { kind: "denied" } : { kind: "ready", rows },
		makes: state.makes ?? EDITOR_MAKES,
		may: state.may ?? EDITOR,
		kinds: KIND_VIEWS,
		showsThings: state.showsThings ?? true,
		person: "person-anna" as never,
		owner: true,
		iconOf: () => Stub,
		thingName: (_kind, name) => name,
		shown: state.shown,
		act,
	};
	return { inputs, calls };
}
