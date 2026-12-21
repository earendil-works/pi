// The composer with the prompt plugin's completions on page stand-ins, for its composer cases
// (`template-completion.stand-ins.test.tsx`, `skill-mention-web.stand-ins.test.tsx`): the mentions world (`test/mentions-stand-ins.ts`:
// Anna in the session "Deploy fix" in Team) with the prompt plugin's page facet, This device at Pi (`m1`) beside Pi's
// prompt templates and skills, Team's Session defaults starting new sessions in `WORK`, the session's agent thing
// working in `WORK` (its main conversation `1`). The composer is the session's, writing in its main conversation, or
// the start screen's in Team. The case serves the lists the completions hold (`TemplatesList`, `SkillsList`, answering
// by the location asked: `WORK`, else This device's home), and turns the kinds' switches (`switches`).

import { allow, type Context, constant, ordered } from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	FIRST_DEFAULTS,
	type SendPart,
	SessionDefaultsKind,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, standIn, standInRows, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { Composer } from "@earendil-works/pi-roam/v1/web/transcript";
import { mentionsStandIns, SESSION, SESSION_PLACE, TEAM } from "../../../test/mentions-stand-ins.ts";
import { SkillsKind, TemplatesKind } from "../contract.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { type FoundSkills, SkillOrder, SkillsList, SkippedOrder } from "../skills-list.ts";
import { type FoundTemplates, TemplateOrder, TemplatesList } from "../templates-list.ts";
import { listsByFolder } from "./list-stand-ins.ts";

/** This device, and the folder the session works in (and new sessions in Team start in). */
export const DEVICE = ids.thing("m1", ThisDevice);
export const MACHINE = DEVICE as unknown as MachineId;
export const WORK = "/w/webshop";

const MAIN = ids.conversation("1");
const TEMPLATES = ids.thing("templates", TemplatesKind);
const SKILLS = ids.thing("skills", SkillsKind);

/** The session's one conversation, idle. */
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

/** A switch a case turns: a kind's `user` or `project`, at its source. */
type Switch = ReturnType<typeof standInValue<boolean>>;

/** A send the case answers: its parts. */
export type Sent = { readonly parts: readonly SendPart[] };

/** What a case's world finds and shows: the lists by location, and whether Pi's templates are hidden (none in effect). */
export type PromptWorld = {
	readonly templates?: (folder: string) => FoundTemplates;
	readonly skills?: (folder: string) => FoundSkills;
	readonly templatesHidden?: boolean;
};

/** A case's page, its sends and the kinds' switches. */
export type PromptComposer = {
	readonly page: PageStandIns;
	readonly sent: Sent[];
	readonly switches: {
		readonly templates: { readonly user: Switch; readonly project: Switch };
		readonly skills: { readonly user: Switch; readonly project: Switch };
	};
};

/** Nothing found anywhere. */
const NOTHING_TEMPLATES = (): FoundTemplates => ({ kind: "found", templates: [] });
const NOTHING_SKILLS = (): FoundSkills => ({ kind: "found", skills: [], skipped: [] });

/** A list's look found. */
const FOUND = constant("found" as const);

/** Opens the composer `at` at `viewport` over `world`; `opened` gets the page at once (the case's teardown). */
export async function promptComposer(
	viewport: Viewport,
	world: PromptWorld,
	at: "session" | "start",
	context: Context,
	opened: (page: PageStandIns) => void,
): Promise<PromptComposer> {
	const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), ROWS);
	const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);
	const location = { machine: MACHINE, folder: WORK } as never;
	const switches = {
		templates: { user: standInValue(true), project: standInValue(true) },
		skills: { user: standInValue(true), project: standInValue(true) },
	};
	const admit = { admit: () => constant(allow({ kind: ThisDevice.name, within: "machine" })) };
	const templatesAt = world.templates ?? NOTHING_TEMPLATES;
	const skillsAt = world.skills ?? NOTHING_SKILLS;
	// The lists served at the two locations asked: `WORK` and This device's home.
	const folders = [WORK, HOME_FOLDER];
	const templates = listsByFolder("templates", TemplateOrder, folders, (folder) => templatesAt(folder).templates);
	const skills = listsByFolder("skills", SkillOrder, folders, (folder) => skillsAt(folder).skills);
	const skipped = listsByFolder("skipped", SkippedOrder, folders, (folder) => skillsAt(folder).skipped);
	const teamDefaults = ids.thing("team-defaults", SessionDefaultsKind);
	const page = await mentionsStandIns(
		viewport,
		context,
		{},
		{
			builtIns: ["prompt"],
			probes: false,
			piThings: [
				{ thing: DEVICE, kind: ThisDevice.name, implements: MachineV1.name, name: "This device", ticks: ["use"] },
				{
					thing: TEMPLATES,
					kind: TemplatesKind.name,
					name: "Prompt templates",
					ticks: ["read"],
					hidden: world.templatesHidden ?? false,
				},
				{ thing: SKILLS, kind: SkillsKind.name, name: "Skills", ticks: ["read"] },
			],
			teamThings: [
				{ thing: teamDefaults, kind: SessionDefaultsKind.name, name: "Session defaults", ticks: ["read"] },
			],
			sessionThings: [
				{ thing: ids.thing("agent", AgentKind), kind: AgentKind.name, name: "Agents", ticks: ["read"] },
			],
			serve: [
				conversations,
				settings,
				standIn(TemplatesKind, ({ self, answer }) => ({
					user: () => switches.templates.user.watch(self),
					project: () => switches.templates.project.watch(self),
					set: (args, ctx) => answer("set", args, ctx),
				})),
				standIn(SkillsKind, ({ self, answer }) => ({
					user: () => switches.skills.user.watch(self),
					project: () => switches.skills.project.watch(self),
					set: (args, ctx) => answer("set", args, ctx),
				})),
				...templates.served,
				...skills.served,
				...skipped.served,
				{
					serve: (host) => {
						host.serve(
							TemplatesList,
							({ folder }, _principal, _admitted, self) => ({
								status: FOUND,
								templates: templates.at(folder).list(self, "templates").value,
							}),
							admit,
						);
						host.serve(
							SkillsList,
							({ folder }, _principal, _admitted, self) => ({
								status: FOUND,
								skills: skills.at(folder).list(self, "skills").value,
								skipped: skipped.at(folder).list(self, "skipped").value,
							}),
							admit,
						);
					},
				},
				standIn(SessionDefaultsKind, ({ answer }) => ({
					defaults: () => constant({ ...FIRST_DEFAULTS, location: { kind: "folder", location } }),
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
		},
	);
	opened(page);
	const sent: Sent[] = [];
	const send = (parts: readonly SendPart[]) => {
		sent.push({ parts });
		return Promise.resolve(null);
	};
	page.render(
		at === "session" ? (
			<Composer
				draft={`${SESSION}/1`}
				send={send}
				where={{ workspace: SESSION_PLACE, session: SESSION, conversation: MAIN }}
			/>
		) : (
			<Composer draft={`start/${TEAM}`} send={send} where={{ workspace: TEAM }} />
		),
	);
	await page.screen.findByRole("textbox", { name: "Message" });
	return { page, sent, switches };
}

/** Where a list answers: `WORK`'s or This device's home's; any other location asked is the case's error. */
export function byLocation<T>(work: T, home: T): (folder: string) => T {
	return (folder) => {
		if (folder === WORK) return work;
		if (folder === HOME_FOLDER) return home;
		throw new Error(`prompt composer: nothing listed at "${folder}"`);
	};
}
