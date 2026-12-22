// The tools plugin's texts people see.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { toolsPlugin } from "./plugin.ts";

/** The tools plugin's texts, by key. */
export const messages = toolsPlugin.messages({
	en: {
		kindTitle: "Coding tools",
		// What hiding the coding tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no coding tools.",
		tickRead: "See which tools are on and their limits",
		tickUse: "Use the tools switched on",
		tickEdit: "Turn tools on or off and change their limits",
		toolsNote: "Agents read, write and edit files and run commands on the machine their session works on.",
		toolRead: "Read files",
		toolWrite: "Write files",
		toolEdit: "Edit files",
		toolBash: "Run commands",
		toolBashLine: "Can also change files.",
		// The most output read and bash return.
		outputLimits: "Output limits",
		maxLines: "Lines",
		maxBytes: "Size",
		limitsNote:
			"File reads and commands return up to these limits. Commands show the last lines and save the full output to a file.",
		lines: (count: number) => `${formatNumber(count)} lines`,
		kilobytes: (count: number) => `${formatNumber(count)} KB`,
		// The coding tools' cards: a call's line while it runs and after, with the command it runs (a search command for
		// the search ones) or the name of the file it acts on, placed where the language puts it.
		cardRunning: (command: string) => `Running ${command}`,
		cardRan: (command: string) => `Ran ${command}`,
		cardSearching: (command: string) => `Searching ${command}`,
		cardSearched: (command: string) => `Searched ${command}`,
		cardReading: (file: string) => `Reading ${file}`,
		cardRead: (file: string) => `Read ${file}`,
		cardWriting: (file: string) => `Writing ${file}`,
		cardWrote: (file: string) => `Wrote ${file}`,
		cardEditing: (file: string) => `Editing ${file}`,
		cardEdited: (file: string) => `Edited ${file}`,
		// A file tool's call that names no file.
		cardReadingNothing: "Reading a file",
		cardReadNothing: "Read a file",
		cardWritingNothing: "Writing a file",
		cardWroteNothing: "Wrote a file",
		cardEditingNothing: "Editing a file",
		cardEditedNothing: "Edited a file",
		// A run's summary, one part per tool: `place` is the part's place among the run's parts ("Ran 2 commands" first,
		// "…, ran 2 commands" later).
		ranCommands: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Ran" : "ran"} ${count === 1 ? "a command" : `${formatNumber(count)} commands`}`,
		readFiles: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Read" : "read"} ${count === 1 ? "a file" : `${formatNumber(count)} files`}`,
		wroteFiles: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Wrote" : "wrote"} ${count === 1 ? "a file" : `${formatNumber(count)} files`}`,
		editedFiles: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Edited" : "edited"} ${count === 1 ? "a file" : `${formatNumber(count)} files`}`,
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
		// A diff's line number, a link to that line of the file.
		openLine: (line: number) => `Open line ${formatNumber(line)}`,
		showAllLines: (count: number) => (count === 1 ? "Show all" : `Show all ${count} lines`),
		showFirstLines: (count: number) => `Show the first ${count} lines`,
		showLastLines: (count: number) => `Show the last ${count} lines`,
		fullOutput: (path: string) => `The whole output is in ${path}`,
		// A file tool that failed, with the path it named.
		noSuchFile: (path: string) => `${path} doesn't exist.`,
		noPermission: (path: string) => `Access to ${path} was denied.`,
		isFolder: (path: string) => `${path} is a folder, not a file.`,
	},
});
