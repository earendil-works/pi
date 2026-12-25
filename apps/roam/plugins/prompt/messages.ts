// The prompt plugin's texts people see.

import { promptPlugin } from "./plugin.ts";

/** The prompt plugin's texts, by key. */
export const messages = promptPlugin.messages({
	en: {
		kindTitle: "Instructions",
		// What hiding the AGENTS.md files from above means at a place (`thingPage`'s `hiddenLine`).
		agentsFilesHidden: "Disabled here: no AGENTS.md files are read here and below.",
		tickRead: "Read",
		tickEdit: "Edit",
		text: "What should agents do here?",
		autosave: "Changes save automatically.",

		retry: "Retry",
		empty: "No instructions yet.",
		saving: "Saving…",
		saved: "Saved",
		agentsFilesTitle: "AGENTS.md files",
		agentsFilesNote:
			"Pi adds files to the prompt in order: ~/.config/pi once per machine, then parent folders down to the working folder.",
		agentsFilesReading: "Reading…",
		agentsFilesNone: "No AGENTS.md files apply here.",
		agentsFilesFailed: "The AGENTS.md files couldn't be read.",
		agentsFilesOther: "A nearer AGENTS.md files setting applies here.",
		agentsFilesDenied: "The AGENTS.md files on this machine can't be shown.",
		agentsFilesNowhere: "This session works on no machine.",
		agentsFilesSession: "Files for this session",
		agentsFilesNew: "Files for new sessions",
		// The home folder's file (~/.config/pi), on each machine: not "global", which names the top place.
		serverGlobal: "Home folder on this Pi's machine",
		machineGlobal: "Home folder on the session's machine",
		workingFolder: "Working folder and parents",
		skillsTitle: "Skills",
		// What hiding the skills from above means at a place (`thingPage`'s `hiddenLine`).
		skillsHidden: "Disabled here: no skills are offered here and below.",
		skillsNote: "The agent can use skills on the session's machine. If names match, project skills take priority.",
		user: "Home folder skills",
		project: "Project skills",
		skillsReading: "Reading…",
		skillsNone: "No skills apply here.",
		skillsFailed: "The skills couldn't be read.",
		skillsOther: "A nearer skills setting applies here.",
		skillsDenied: "The skills on this machine can't be shown.",
		skillsNowhere: "This session works on no machine.",
		skillsSession: "Skills for this session",
		skillsNew: "Skills for new sessions",
		skillsSkipped: "Skipped skills",
		skillMentionOnly: "Only when mentioned with @.",
		skillNameUnusable: "Its name is too long to mention with @.",
		noDescription: "No description.",
		nameTaken: (by: string) => `Its name is taken by ${by}.`,
		skillMention: "skill",
		templatesTitle: "Prompt templates",
		// What hiding the prompt templates from above means at a place (`thingPage`'s `hiddenLine`).
		templatesHidden: "Disabled here: no prompt templates are offered here and below.",
		templatesNote:
			"Type / at the start of a message to pick a template from the session's machine. If names match, project templates take priority.",
		templatesUser: "Home folder templates",
		templatesProject: "Project templates",
		templatesReading: "Reading…",
		templatesNone: "No prompt templates apply here.",
		templatesFailed: "The prompt templates couldn't be read.",
		templatesOther: "A nearer prompt templates setting applies here.",
		templatesDenied: "The prompt templates on this machine can't be shown.",
		templatesNowhere: "This session works on no machine.",
		templatesSession: "Templates for this session",
		templatesNew: "Templates for new sessions",
		templatesSkipped: "Skipped templates",
		templateNameUnusable: "Its name can't be typed after / (it holds a space, or is empty).",
		templateNameCommand: (name: string) => `/${name} is the composer's own command.`,
		argumentHint: (hint: string) => `Arguments: ${hint}`,
		// The Instructions tools' Settings (`switchesPage`): the note, what hiding them means, a row per switch.
		instructionsToolsTitle: "Instructions tools",
		instructionsToolsNote:
			"Instructions are texts every agent here and below gets to read. Agents can read and change them.",
		instructionsToolsHidden: "Disabled here: agents here and below get no instructions tools.",
		instructionsToolRead: "Read instructions",
		instructionsToolWrite: "Rewrite instructions",
		instructionsToolAdmin: "Only where they are Admin.",
		instructionsToolMake: "Make instructions",
	},
});
