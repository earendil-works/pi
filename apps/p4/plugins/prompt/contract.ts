// The prompt plugin's kinds: what reaches the agent's prompt besides the harness's own. The instructions kind
// (`pi.prompt.instructions`, target §18): a text written for the agents of a workspace. It adds up, any number per
// place: every instructions thing from Pi down to a session reaches that session's agent (each place's by name, the
// nearest place last), but those hidden at a place on the way (Hide: a set of rules at a project, a session below
// keeping only some).
// Read (people and agents, Viewer) gives the text: people see it, the agents get it in their prompt; Edit changes it
// (`set`). Edit and making one are a person's at Editor, the agents' only at Admin (it changes what agents do: a setup
// agent writes them, a session's own agents, Editors of their session, don't). The AGENTS.md files kind
// (`pi.prompt.agents-files`): while the agents hold one, `AGENTS.md` files reach their prompt, by its three switches;
// the plugin seeds one in Pi, and a nearer one replaces it for its subtree (`override`). The skills kind
// (`pi.prompt.skills`): while the agents hold one, the skills found on the machine their conversation works on are
// listed in their prompt, by its two switches (user skills, project skills); seeded in Pi and overridden as AGENTS.md
// files are. The prompt templates kind (`pi.prompt.templates`): the prompt templates found on the machine a session
// works on, which people pick with `/` at the start of a message and the worker fills in at the send (never in the
// agents' prompt), by its two switches (user templates, project templates); seeded in Pi and overridden as the skills
// are. Data only (`@earendil-works/p4/v1/prompt`): every facet imports it.

import { admin, bool, editor, type IdOf, method, obj, opt, type Static, str, viewer } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** An instructions text: no limit of its own, so people may write as much as they want the agents to read. */
export const InstructionsText = str();

/** Instructions: Read gives the text, Edit gives it with `set`. */
export const InstructionsKind = promptPlugin.thing("instructions", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	state: { text: InstructionsText },
	methods: {
		/** Replaces the text. */
		set: method(obj({ text: InstructionsText })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["text"], atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody changes a text they can't see.
		edit: { label: messages.message("tickEdit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	/** The text to start with: `""` when left out. */
	input: obj({ text: opt(InstructionsText) }),
});

/** An instructions thing's id. */
export type InstructionsId = IdOf<typeof InstructionsKind>;
export const InstructionsId = str<InstructionsId>();

/** An AGENTS.md files thing's switches, each saying whether its files reach the agents' prompt. */
const SWITCHES = {
	/** The global file on the server's machine. */
	serverGlobal: bool(),
	/** The global file on the machine the session works on, when that is another machine than the server's. */
	machineGlobal: bool(),
	/** The files from `/` down to the working folder. */
	workingFolder: bool(),
};

/** An AGENTS.md files thing's switches, as one value (the store's, a make step's). */
export const AgentsFilesSwitches = obj(SWITCHES);

/** An AGENTS.md files thing's switches. */
export type AgentsFilesSwitches = Static<typeof AgentsFilesSwitches>;

/** Some of an AGENTS.md files thing's switches: those left out stay as they are (or start on, at a make). */
export const SomeSwitches = obj({
	serverGlobal: opt(bool()),
	machineGlobal: opt(bool()),
	workingFolder: opt(bool()),
});

/**
 * AGENTS.md files: while the agents hold one with Read, `AGENTS.md` files reach their prompt, read at each request: the
 * global file on the server's machine, the global file on the session's machine, and those from `/` down to the working
 * folder, each by its switch (all on unless set). Read gives the switches (people see them, the agents get the files);
 * Edit changes them (`set`), a person's at Editor, the agents' only at Admin (it changes what agents get). The plugin
 * seeds one in Pi; a nearer one, made as Edit says, replaces it for its subtree (`override`: Override here).
 */
export const AgentsFilesKind = promptPlugin.thing("agents-files", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: SWITCHES,
	methods: {
		/** Sets the switches given; the others stay. */
		set: method(SomeSwitches),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["serverGlobal", "machineGlobal", "workingFolder"],
			atLeast: viewer,
		},
		// An editing tick gives the reading one: nobody changes switches they can't see.
		edit: { label: messages.message("tickEdit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	/** The switches to start with: each left out is on. */
	input: SomeSwitches,
	seed: { name: "AGENTS.md files", input: {} },
});

/** An AGENTS.md files thing's id. */
export type AgentsFilesId = IdOf<typeof AgentsFilesKind>;
export const AgentsFilesId = str<AgentsFilesId>();

/** A skills thing's switches, each saying whether its skills reach the agents' prompt. */
const SKILLS_SWITCHES = {
	/** The user's skills on the session's machine: `~/.pi/p4/skills` and `~/.agents/skills`. */
	user: bool(),
	/** The project's skills: the working folder's `.pi/skills`, `.agents/skills` from it up to the git root. */
	project: bool(),
};

/** A skills thing's switches, as one value (the store's, a make step's). */
export const SkillsSwitches = obj(SKILLS_SWITCHES);

/** A skills thing's switches. */
export type SkillsSwitches = Static<typeof SkillsSwitches>;

/** Some of a skills thing's switches: those left out stay as they are (or start on, at a make). */
export const SomeSkillsSwitches = obj({ user: opt(bool()), project: opt(bool()) });

/**
 * Skills: while the agents hold one with Read, the skills its switches turn on are listed in their prompt (see the
 * file's head). Read gives the switches; Edit sets some (`set`), a person's at Editor, the agents' only at Admin. Seeded
 * in Pi; a nearer one, made as Edit says, replaces it for its subtree (`override`).
 */
export const SkillsKind = promptPlugin.thing("skills", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: SKILLS_SWITCHES,
	methods: {
		/** Sets the switches given; the others stay. */
		set: method(SomeSkillsSwitches),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["user", "project"], atLeast: viewer },
		// An editing tick gives the reading one: nobody changes switches they can't see.
		edit: { label: messages.message("tickEdit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	/** The switches to start with: each left out is on. */
	input: SomeSkillsSwitches,
	seed: { name: "Skills", input: {} },
});

/** A skills thing's id. */
export type SkillsId = IdOf<typeof SkillsKind>;
export const SkillsId = str<SkillsId>();

/** A prompt templates thing's switches, each saying whether its templates are offered. */
const TEMPLATES_SWITCHES = {
	/** The user's templates on the session's machine: `~/.pi/p4/prompts`. */
	user: bool(),
	/** The project's templates: the working folder's `.pi/prompts`. */
	project: bool(),
};

/** A prompt templates thing's switches, as one value (the store's, a make step's). */
export const TemplatesSwitches = obj(TEMPLATES_SWITCHES);

/** A prompt templates thing's switches. */
export type TemplatesSwitches = Static<typeof TemplatesSwitches>;

/** Some of a prompt templates thing's switches: those left out stay as they are (or start on, at a make). */
export const SomeTemplatesSwitches = obj({ user: opt(bool()), project: opt(bool()) });

/**
 * Prompt templates: the templates its switches turn on are offered where the agents work (see the file's head). Read
 * gives the switches; Edit sets some (`set`), a person's at Editor, the agents' only at Admin. Seeded in Pi; a nearer
 * one, made as Edit says, replaces it for its subtree (`override`).
 */
export const TemplatesKind = promptPlugin.thing("templates", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: TEMPLATES_SWITCHES,
	methods: {
		/** Sets the switches given; the others stay. */
		set: method(SomeTemplatesSwitches),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["user", "project"], atLeast: viewer },
		// An editing tick gives the reading one: nobody changes switches they can't see.
		edit: { label: messages.message("tickEdit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	/** The switches to start with: each left out is on. */
	input: SomeTemplatesSwitches,
	seed: { name: "Prompt templates", input: {} },
});

/** A prompt templates thing's id. */
export type TemplatesId = IdOf<typeof TemplatesKind>;
export const TemplatesId = str<TemplatesId>();
