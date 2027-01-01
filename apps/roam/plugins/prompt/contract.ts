// The prompt plugin's kinds (`@earendil-works/pi-roam/v1/prompt`): what reaches the agent's prompt besides the harness's.
// Instructions (target §18): Edit and making one are a person's at Editor, the agents' only at Admin, since it changes
// what agents do: a setup agent writes them, a session's own agents (Editors of their session) don't.

import { admin, bool, editor, type IdOf, method, obj, opt, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { MANAGED, ManageOff, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { promptPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** An instructions text: no limit of its own, so people may write as much as they want the agents to read. */
export const InstructionsText = str();

/** Instructions: Read gives the text, Edit gives it with `set`. */
export const InstructionsKind = promptPlugin.thing("instructions", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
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

/** An AGENTS.md files thing's switches, each saying whether its files reach the agents' prompt (Pi's from the files too). */
export const SWITCHES = {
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
 * Version 1: plugins written for 1.12.0 get it as `AgentsFilesKind` (`moved.json`).
 */
export const AgentsFilesKindV1 = promptPlugin.thing("agents-files", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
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

/** AGENTS.md files (`AgentsFilesKindV1`), version 2: with the switch whether agents in its place can change it (`MANAGED`). */
export const AgentsFilesKind = AgentsFilesKindV1.evolve(
	(e) =>
		e
			.addMembers(MANAGED)
			.changeTick("read", { gives: ["serverGlobal", "machineGlobal", "workingFolder", "disabled"] })
			.changeTick("edit", { gives: ["read", "set", "switchTool"] }),
	{
		input: obj({
			serverGlobal: opt(bool()),
			machineGlobal: opt(bool()),
			workingFolder: opt(bool()),
			disabled: opt(ManageOff),
		}),
	},
);

/** An AGENTS.md files thing's id. */
export type AgentsFilesId = IdOf<typeof AgentsFilesKind>;
export const AgentsFilesId = str<AgentsFilesId>();

/** A skills thing's switches, each saying whether its skills reach the agents' prompt (Pi's from the files too). */
export const SKILLS_SWITCHES = {
	/** The user's skills on the session's machine: `~/.config/pi/skills` and `~/.agents/skills`. */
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
 * Version 1: plugins written for 1.12.0 get it as `SkillsKind` (`moved.json`).
 */
export const SkillsKindV1 = promptPlugin.thing("skills", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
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

/** Skills (`SkillsKindV1`), version 2: with the switch whether agents in its place can change it (`MANAGED`). */
export const SkillsKind = SkillsKindV1.evolve(
	(e) =>
		e
			.addMembers(MANAGED)
			.changeTick("read", { gives: ["user", "project", "disabled"] })
			.changeTick("edit", { gives: ["read", "set", "switchTool"] }),
	{ input: obj({ user: opt(bool()), project: opt(bool()), disabled: opt(ManageOff) }) },
);

/** A skills thing's id. */
export type SkillsId = IdOf<typeof SkillsKind>;
export const SkillsId = str<SkillsId>();

/** A prompt templates thing's switches, each saying whether its templates are offered (Pi's from the files too). */
export const TEMPLATES_SWITCHES = {
	/** The user's templates on the session's machine: `~/.config/pi/prompts`. */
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
 * Version 1: plugins written for 1.12.0 get it as `TemplatesKind` (`moved.json`).
 */
export const TemplatesKindV1 = promptPlugin.thing("templates", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	placeAtLeast: { people: editor, agents: admin },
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

/** Prompt templates (`TemplatesKindV1`), version 2: with the switch whether agents in its place can change it (`MANAGED`). */
export const TemplatesKind = TemplatesKindV1.evolve(
	(e) =>
		e
			.addMembers(MANAGED)
			.changeTick("read", { gives: ["user", "project", "disabled"] })
			.changeTick("edit", { gives: ["read", "set", "switchTool"] }),
	{ input: obj({ user: opt(bool()), project: opt(bool()), disabled: opt(ManageOff) }) },
);

/** A prompt templates thing's id. */
export type TemplatesId = IdOf<typeof TemplatesKind>;
export const TemplatesId = str<TemplatesId>();

/** The instructions tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const INSTRUCTIONS_SWITCHES = ["read", "write", "make"] as const;

/**
 * The instructions tools (`pi.prompt.instructions-tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents those
 * switched on (`toolSwitches`). What the agents may do with instructions stays the instructions': their Read and Edit.
 */
export const InstructionsToolsKind = promptPlugin.thing(
	"instructions-tools",
	toolSwitches(INSTRUCTIONS_SWITCHES, "Instructions tools"),
);

/** An instructions tools thing's id. */
export type InstructionsToolsId = IdOf<typeof InstructionsToolsKind>;
