// The tools plugin's texts people see (decision 65): the coding tools' title, their ticks' labels (as Share's preview
// and the management listing show them), their Settings part's switches and the coding tools' cards' words (their
// verbs, their runs' summaries, a read's lines, a command's exit code, a file tool's failure). Imported by the kind and
// the web facet.

import { toolsPlugin } from "./plugin.ts";

/** The tools plugin's texts, by key. */
export const messages = toolsPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "Coding tools",
		kindTitle: "Coding tools",
		// What hiding the coding tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no coding tools.",
		tickRead: "See which tools are on",
		tickUse: "Use the tools switched on",
		tickEdit: "Switch tools on and off",
		toolsNote: "Which tools the agents here may use.",
		toolRead: "Read files",
		toolWrite: "Write files",
		toolEdit: "Edit files",
		toolBash: "Run commands",
		toolBashLine: "Can also change files.",
		toolsSection: "Tools",
		toolsLine: "The tools the agents of the sessions here work with.",
		// The coding tools' cards: a call's verb while it runs and after.
		cardRunning: "Running",
		cardRan: "Ran",
		cardSearching: "Searching",
		cardSearched: "Searched",
		cardReading: "Reading",
		cardRead: "Read",
		cardWriting: "Writing",
		cardWrote: "Wrote",
		cardEditing: "Editing",
		cardEdited: "Edited",
		// A run's summary, one part per tool.
		ranCommands: (count: number) => (count === 1 ? "Ran a command" : `Ran ${count} commands`),
		readFiles: (count: number) => (count === 1 ? "Read a file" : `Read ${count} files`),
		wroteFiles: (count: number) => (count === 1 ? "Wrote a file" : `Wrote ${count} files`),
		editedFiles: (count: number) => (count === 1 ? "Edited a file" : `Edited ${count} files`),
		// A read's step: the lines it read (1-based, as the tool counts them).
		readLines: (from: number, to: number) => `Lines ${from}–${to}`,
		readFrom: (from: number) => `From line ${from}`,
		// A command that failed: its exit code.
		exitCode: (code: number) => `exit ${code}`,
		// A command that ended otherwise: its word at the end of its step's title.
		timedOut: "timed out",
		cardAborted: "aborted",
		// A step's code blocks: their labels, their copy button, their toggle, a spilled output's file.
		terminal: "Terminal",
		changes: "Changes",
		content: "Content",
		error: "Error",
		copy: "Copy",
		showAllLines: (count: number) => (count === 1 ? "Show all" : `Show all ${count} lines`),
		showFirstLines: (count: number) => `Show the first ${count} lines`,
		showLastLines: (count: number) => `Show the last ${count} lines`,
		fullOutput: (path: string) => `The whole output is in ${path}`,
		// A file tool that failed, with the path it named.
		noSuchFile: (path: string) => `No such file: ${path}`,
		noPermission: (path: string) => `No permission: ${path}`,
		isFolder: (path: string) => `A folder, not a file: ${path}`,
	},
});
