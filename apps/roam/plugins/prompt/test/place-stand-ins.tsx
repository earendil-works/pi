// A place world on page stand-ins for the prompt plugin's Settings parts that list what a location gives (the AGENTS.md
// files', the skills' and the prompt templates'; `place-location.tsx`): Pi with This device (`m1`), its Session
// defaults (no location: a scratch folder on This device, whose files are its home's) and the part's thing of the
// case's kind; the project "webshop" below it, its Session defaults starting new sessions in `WORK`; the session "Fix" below that, its agent thing working in
// `WORK` (its main conversation `1`, idle). The case serves its kind's object and the list the part holds (answering by
// the location asked, so the scope a place queries shows), and draws the part as a place's Settings face draws a thing
// from above: read only below the place it lives in.

import { type Context, constant, ordered, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	FIRST_DEFAULTS,
	SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInThing,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";

/** The world's places, its machine and the folder the session works in. */
export const PI = ids.workspace("pi");
export const PROJECT = ids.workspace("webshop");
export const SESSION = ids.workspace("fix");
export const DEVICE = ids.thing("m1", ThisDevice);
export const MACHINE = DEVICE as unknown as MachineId;
export const WORK = "/w/webshop";

/** The places a part is shown at, Pi first: by depth, as a place's Settings are opened along the session's path. */
export const PLACES: readonly WorkspaceId[] = [PI, PROJECT, SESSION];

const MAIN = ids.conversation("1");

/** The session's one conversation, idle, of no location of its own. */
const ROWS: readonly ConversationInfo[] = [
	{
		conversation: MAIN,
		name: "agent-1",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
];

/**
 * The world at `viewport` with the part's thing `thing` (Anna's ticks on it `ticks`) at Pi, a nearer thing of its kind
 * at the project when `nearer` gives one, and `serve` (the kind's object and its list).
 */
export function placeStandIns(
	options: {
		readonly thing: StandInThing;
		readonly nearer?: StandInThing;
		readonly serve: readonly StandIn[];
		readonly viewport?: Viewport;
	},
	context: Context,
): Promise<PageStandIns> {
	const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), ROWS);
	const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);
	const piDefaults = ids.thing("pi-defaults", SessionDefaultsKind);
	const projectDefaults = ids.thing("webshop-defaults", SessionDefaultsKind);
	const location = { machine: MACHINE, folder: WORK } as never;
	return pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{
						thing: DEVICE,
						kind: ThisDevice.name,
						implements: MachineV1.name,
						name: "This device",
						ticks: ["use"],
					},
					{ thing: piDefaults, kind: SessionDefaultsKind.name, name: "Session defaults", ticks: ["read"] },
					options.thing,
				],
				children: [
					{
						workspace: PROJECT,
						kind: Project.name,
						name: "webshop",
						things: [
							{
								thing: projectDefaults,
								kind: SessionDefaultsKind.name,
								name: "Session defaults",
								ticks: ["read"],
							},
							...(options.nearer === undefined ? [] : [options.nearer]),
						],
						children: [
							{
								workspace: SESSION,
								kind: SessionWorkspace.name,
								name: "Fix",
								things: [
									{
										thing: ids.thing("agent", AgentKind),
										kind: AgentKind.name,
										name: "Agents",
										ticks: ["read"],
									},
								],
							},
						],
					},
				],
			},
			serve: [
				...options.serve,
				conversations,
				settings,
				standIn(SessionDefaultsKind, ({ thing, answer }) => ({
					defaults: () =>
						constant(
							thing === projectDefaults
								? { ...FIRST_DEFAULTS, location: { kind: "folder", location } }
								: FIRST_DEFAULTS,
						),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
				standIn(AgentKind, ({ self, answer }) => ({
					conversations: conversations.list(self, "conversations").value,
					subagents: constant({ rows: [], moreAfter: false }),
					archivedSubagents: constant({ rows: [], moreAfter: false }),
					settings: settings.list(self, "settings").value,
					model: constant(null),
					location: constant(location),
					main: constant(MAIN),
					setModel: (args, ctx) => answer("setModel", args, ctx),
					moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
					setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
					setMain: (args, ctx) => answer("setMain", args, ctx),
					addAgent: (args, ctx) => answer("addAgent", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
				})),
			],
			viewport: options.viewport,
		},
		context,
	);
}

/** Whether the part at `place` draws its thing read only: below Pi, where the thing lives, a place's Settings do. */
export const readOnlyAt = (place: WorkspaceId) => place !== PI;

/** A thing of the case's kind at Pi, Anna's ticks `ticks`. */
export const thingAtPi = (thing: ThingId, kind: string, ticks: readonly string[]): StandInThing => ({
	thing,
	kind: kind as StandInThing["kind"],
	name: "Pi's",
	ticks,
});
