// The prompt plugin's kinds' tools for a session's agents (target §6): instructions (make, read, write), given through
// the instructions tools thing in effect, each while its switch is on (`switchedTools`), and the three switch kinds, AGENTS.md files, skills and prompt templates (make, config, configure: names.md's settings verbs). Making and changing any of them is the
// agents' only at Admin (the kinds' own rule: it changes what agents get), so a setup agent writes them and a session's
// own agents read them. The switch kinds are one per place (`override`): a make there is Override here, starting from
// the one in effect, the switches given replacing its; `configure` changes only the switches it is given, in the store's
// commit, so a script's configures at once all hold, and answers nothing (the kinds' `set` answers no committed state, and a
// value pieced together in the tool could show switches that never were). The three's tools are the agents' where the
// nearest thing held lets them change it (`managedTools`, `worker.ts`'s parts). Instructions' `write` replaces the whole text (the kind's one method:
// the last save wins). Each tool opens its thing for its call.

import {
	agentKind,
	agentTool,
	bool,
	type Ctx,
	type FacetSelf,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MANAGE, type ManageOff } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	managedTools,
	type SessionObjects,
	switchedTools,
	switchesTools,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	AgentsFilesId,
	AgentsFilesKind,
	AgentsFilesSwitches,
	INSTRUCTIONS_SWITCHES,
	InstructionsId,
	InstructionsKind,
	InstructionsText,
	InstructionsToolsKind,
	SkillsId,
	SkillsKind,
	SkillsSwitches,
	SomeSkillsSwitches,
	SomeSwitches,
	SomeTemplatesSwitches,
	TemplatesId,
	TemplatesKind,
	TemplatesSwitches,
} from "./contract.ts";

/** Gives the session's agents the prompt kinds' tools (`self`: the prompt plugin's facet's). */
export function agentTools(self: FacetSelf): void {
	switchedTools(
		self,
		InstructionsToolsKind,
		({ here }) => [readInstructions(), writeInstructions(), makeInstructions(here)],
		INSTRUCTIONS,
	);
	switchesTools(self, InstructionsToolsKind, {
		namespace: INSTRUCTIONS,
		makes: "instructions",
		names: INSTRUCTIONS_SWITCHES,
		seed: "Instructions tools",
	});
	thingTools(self, AgentsFilesKind, {
		description: "AGENTS.md files: which AGENTS.md files reach the prompt of the agents at and below their place.",
		tools: ({ here }) =>
			managedTools(here, AgentsFilesKind, [makeAgentsFiles(here), readAgentsFiles(), setAgentsFiles()]),
	});
	thingTools(self, SkillsKind, {
		description: "Skills: whether the user's and the project's skills reach the agents at and below their place.",
		tools: ({ here }) => managedTools(here, SkillsKind, [makeSkills(here), readSkills(), setSkills()]),
	});
	thingTools(self, TemplatesKind, {
		description: "Prompt templates: whether the user's and the project's prompt templates are offered at and below.",
		tools: ({ here }) => managedTools(here, TemplatesKind, [makeTemplates(here), readTemplates(), setTemplates()]),
	});
}

/** The instructions' tools' namespace: the instructions kind's agent form. */
const INSTRUCTIONS = {
	name: agentKind(InstructionsKind.name),
	description: "Instructions: text that reaches the prompt of the agents at and below their place.",
};

/** A thing's id parameter's source, as the tools' descriptions say it. */
const from = (field: string) => `\`${field}\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** What a switch kind's make does, as its description says it, for `what`. */
const MAKE_SWITCHES = (what: string) =>
	`Makes ${what} in your session, or in a place (${WORKSPACE_FROM}; needs Admin there: your session's own agents ` +
	"are Editor of it, so give a `workspace` where you are Admin; one place holds one: if one lives there, configure " +
	"its switches instead), starting from the switches in effect there; `switches` given replace those, `manage` whether agents in there can " +
	"change it. " +
	MAKER_NOTE;

/** What a switch kind's `configure` does, as its description says it. */
const SET_SWITCHES =
	"Sets the switches given in `switches` in one commit, then `manage` (whether agents in its place can change it) in " +
	"another when given; the others stay as they are. Answers `{}`: `config` gives them all.";

/** Whether agents in its place can change the thing `read` (Read) is of; none in effect: they can. */
function managed(read: { readonly disabled: { readonly value: readonly string[] } } | undefined): boolean {
	return read?.disabled.value.includes(MANAGE) !== true;
}

/** What a switch kind's Edit gives its `configure`: `S` its switches, some of them. */
type SwitchesEdit<S> = {
	set(switches: S, ctx: Ctx<PiRoamPrincipal>): Promise<unknown>;
	switchTool(
		args: { readonly tool: typeof MANAGE; readonly on: boolean },
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<unknown>;
};

/** Writes what a `configure` was given: the switches in one commit, then `manage` in one of its own. */
async function written<S>(
	edit: SwitchesEdit<NoInfer<S>>,
	switches: S | undefined,
	manage: boolean | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (switches !== undefined) await edit.set(switches, ctx);
	if (manage !== undefined) await edit.switchTool({ tool: MANAGE, on: manage }, ctx);
}

/** The switches off a make hands over for `manage`. */
function offOf(manage: boolean): ManageOff {
	return manage ? [] : [MANAGE];
}

/** `make`: instructions at a place, with a first text. */
function makeInstructions(here: SessionObjects["here"]) {
	return defineTool({
		name: agentTool(InstructionsKind.name, "make"),
		description:
			`Makes instructions in your session, or in a place (${WORKSPACE_FROM}; needs Admin there: your session's own ` +
			"agents are Editor of it, so give a `workspace` where you are Admin), whose `text` " +
			`reaches the prompt of the agents at and below it. Answers \`{ instructions }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }), text: InstructionsText }),
		structuredOutputSchema: obj({ instructions: InstructionsId }),
		execute: async ({ workspace, name, text }, _api, context) =>
			answered({
				instructions: await chord(
					(ctx) => makeAsAgents(here, workspace, InstructionsKind, { name, input: { text } }, ctx),
					context,
				),
			}),
	});
}

/** `read`: an instructions thing's text. */
function readInstructions() {
	return defineTool({
		name: agentTool(InstructionsKind.name, "read"),
		description: `Reads the text of instructions (${from("instructions")}).`,
		parameters: obj({ instructions: InstructionsId }),
		structuredOutputSchema: obj({ text: InstructionsText }),
		replay: "safe",
		execute: async ({ instructions }, _api, context) =>
			answered({
				text: await chord(
					async (ctx) => (await getThingWith(InstructionsKind, instructions, "read", ctx)).text.value,
					context,
				),
			}),
	});
}

/** `write`: an instructions thing's whole text replaced. */
function writeInstructions() {
	return defineTool({
		name: agentTool(InstructionsKind.name, "write"),
		description:
			`Replaces the whole text of instructions you may edit (${from("instructions")}; Admin). ` +
			"Read it first to keep what should stay. Answers `{}`.",
		parameters: obj({ instructions: InstructionsId, text: InstructionsText }),
		structuredOutputSchema: obj({}),
		execute: async ({ instructions, text }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(InstructionsKind, instructions, "edit", ctx)).set({ text }, ctx),
				context,
			);
			return answered({});
		},
	});
}

/** `make`: AGENTS.md files at a place, from those in effect there. */
function makeAgentsFiles(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`${MAKE_SWITCHES("AGENTS.md files")} Switches: \`serverGlobal\` (the global file on Pi's server's machine), ` +
			"`machineGlobal` (the global file on the session's machine), `workingFolder` (the files from / down to the " +
			"working folder). Answers `{ agentsFiles }`.",
		parameters: obj({ workspace: opt(WorkspaceId), switches: opt(SomeSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({ agentsFiles: AgentsFilesId }),
		execute: async ({ workspace, switches, manage }, _api, context) =>
			answered({
				agentsFiles: await chord(async (ctx) => {
					const read = withTicks(await inEffectAt(here, workspace, AgentsFilesKind, ctx), "read");
					// None in effect: the switches left out start on (the kind's input).
					const from =
						read === undefined
							? {}
							: {
									serverGlobal: read.serverGlobal.value,
									machineGlobal: read.machineGlobal.value,
									workingFolder: read.workingFolder.value,
								};
					const input = { ...from, ...switches, disabled: offOf(manage ?? managed(read)) };
					return makeAsAgents(here, workspace, AgentsFilesKind, { name: "AGENTS.md files", input }, ctx);
				}, context),
			}),
	});
}

/** `config`: an AGENTS.md files thing's switches. */
function readAgentsFiles() {
	return defineTool({
		name: "config",
		description: `Reads the switches of AGENTS.md files (${from("agentsFiles")}).`,
		parameters: obj({ agentsFiles: AgentsFilesId }),
		structuredOutputSchema: obj({ switches: AgentsFilesSwitches, manage: bool() }),
		replay: "safe",
		execute: async ({ agentsFiles }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(AgentsFilesKind, agentsFiles, "read", ctx);
					const switches = {
						serverGlobal: read.serverGlobal.value,
						machineGlobal: read.machineGlobal.value,
						workingFolder: read.workingFolder.value,
					};
					return { switches, manage: managed(read) };
				}, context),
			),
	});
}

/** `configure`: some of an AGENTS.md files thing's switches. */
function setAgentsFiles() {
	return defineTool({
		name: "configure",
		description: `${SET_SWITCHES} On AGENTS.md files you may edit (${from("agentsFiles")}).`,
		parameters: obj({ agentsFiles: AgentsFilesId, switches: opt(SomeSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({}),
		execute: async ({ agentsFiles, switches, manage }, _api, context) => {
			await chord(async (ctx) => {
				await written(await getThingWith(AgentsFilesKind, agentsFiles, "edit", ctx), switches, manage, ctx);
			}, context);
			return answered({});
		},
	});
}

/** What a skills or templates thing's switches mean, as the tools' descriptions say it, for `what` and its folders. */
const USER_PROJECT = (what: string, user: string, project: string) =>
	`Switches: \`user\` (the user's ${what} on the session's machine, ${user}), \`project\` (the project's, ${project}).`;

/** What a skills or prompt templates thing's Read gives of its switches. */
type UserProjectRead = { readonly user: { readonly value: boolean }; readonly project: { readonly value: boolean } };

/** A skills or prompt templates thing's switches as its Read (`config`) has them now. */
function userProject(read: UserProjectRead) {
	return { user: read.user.value, project: read.project.value };
}

/** The skills switches, as the tools' descriptions say them. */
const SKILLS_NOTE = USER_PROJECT(
	"skills",
	"~/.config/pi/skills and ~/.agents/skills",
	"the working folder's .pi/skills and .agents/skills up to the git root",
);

/** `make`: skills at a place, from those in effect there. */
function makeSkills(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description: `${MAKE_SWITCHES("skills")} ${SKILLS_NOTE} Answers \`{ skills }\`.`,
		parameters: obj({ workspace: opt(WorkspaceId), switches: opt(SomeSkillsSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({ skills: SkillsId }),
		execute: async ({ workspace, switches, manage }, _api, context) =>
			answered({
				skills: await chord(async (ctx) => {
					const read = withTicks(await inEffectAt(here, workspace, SkillsKind, ctx), "read");
					// None in effect: the switches left out start on (the kind's input).
					const input = {
						...(read === undefined ? {} : userProject(read)),
						...switches,
						disabled: offOf(manage ?? managed(read)),
					};
					return makeAsAgents(here, workspace, SkillsKind, { name: "Skills", input }, ctx);
				}, context),
			}),
	});
}

/** `config`: a skills thing's switches. */
function readSkills() {
	return defineTool({
		name: "config",
		description: `Reads the switches of skills (${from("skills")}).`,
		parameters: obj({ skills: SkillsId }),
		structuredOutputSchema: obj({ switches: SkillsSwitches, manage: bool() }),
		replay: "safe",
		execute: async ({ skills }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(SkillsKind, skills, "read", ctx);
					return { switches: userProject(read), manage: managed(read) };
				}, context),
			),
	});
}

/** `configure`: some of a skills thing's switches. */
function setSkills() {
	return defineTool({
		name: "configure",
		description: `${SET_SWITCHES} On skills you may edit (${from("skills")}). ${SKILLS_NOTE}`,
		parameters: obj({ skills: SkillsId, switches: opt(SomeSkillsSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({}),
		execute: async ({ skills, switches, manage }, _api, context) => {
			await chord(async (ctx) => {
				await written(await getThingWith(SkillsKind, skills, "edit", ctx), switches, manage, ctx);
			}, context);
			return answered({});
		},
	});
}

/** The templates switches, as the tools' descriptions say them. */
const TEMPLATES_NOTE = USER_PROJECT("prompt templates", "~/.config/pi/prompts", "the working folder's .pi/prompts");

/** `make`: prompt templates at a place, from those in effect there. */
function makeTemplates(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description: `${MAKE_SWITCHES("prompt templates")} ${TEMPLATES_NOTE} Answers \`{ templates }\`.`,
		parameters: obj({ workspace: opt(WorkspaceId), switches: opt(SomeTemplatesSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({ templates: TemplatesId }),
		execute: async ({ workspace, switches, manage }, _api, context) =>
			answered({
				templates: await chord(async (ctx) => {
					const read = withTicks(await inEffectAt(here, workspace, TemplatesKind, ctx), "read");
					// None in effect: the switches left out start on (the kind's input).
					const input = {
						...(read === undefined ? {} : userProject(read)),
						...switches,
						disabled: offOf(manage ?? managed(read)),
					};
					return makeAsAgents(here, workspace, TemplatesKind, { name: "Prompt templates", input }, ctx);
				}, context),
			}),
	});
}

/** `config`: a prompt templates thing's switches. */
function readTemplates() {
	return defineTool({
		name: "config",
		description: `Reads the switches of prompt templates (${from("templates")}).`,
		parameters: obj({ templates: TemplatesId }),
		structuredOutputSchema: obj({ switches: TemplatesSwitches, manage: bool() }),
		replay: "safe",
		execute: async ({ templates }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(TemplatesKind, templates, "read", ctx);
					return { switches: userProject(read), manage: managed(read) };
				}, context),
			),
	});
}

/** `configure`: some of a prompt templates thing's switches. */
function setTemplates() {
	return defineTool({
		name: "configure",
		description: `${SET_SWITCHES} On prompt templates you may edit (${from("templates")}). ${TEMPLATES_NOTE}`,
		parameters: obj({ templates: TemplatesId, switches: opt(SomeTemplatesSwitches), manage: opt(bool()) }),
		structuredOutputSchema: obj({}),
		execute: async ({ templates, switches, manage }, _api, context) => {
			await chord(async (ctx) => {
				await written(await getThingWith(TemplatesKind, templates, "edit", ctx), switches, manage, ctx);
			}, context);
			return answered({});
		},
	});
}
