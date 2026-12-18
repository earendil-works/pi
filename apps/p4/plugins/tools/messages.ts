// The tools plugin's texts people see.

import { formatNumber } from "@earendil-works/p4/v1";
import { toolsPlugin } from "./plugin.ts";

/** The tools plugin's texts, by key. */
export const messages = toolsPlugin.messages({
	en: {
		kindTitle: "Coding tools",
		// What hiding the coding tools from above means at a place (`thingPage`'s `hiddenLine`).
		hiddenLine: "Disabled here: agents here and below get no coding tools.",
		tickRead: "See which tools are on and their limits",
		tickUse: "Use the tools switched on",
		tickEdit: "Switch tools and change their limits",
		toolsNote: "Agents read, write and edit files and run commands on the machine their session works on.",
		toolRead: "Read files",
		toolWrite: "Write files",
		toolEdit: "Edit files",
		toolBash: "Run commands",
		toolBashLine: "Can also change files.",
		// The most output read and bash return.
		maxLines: "Output lines",
		maxLinesLine: "The most lines a read or a command returns; a command keeps its last ones.",
		maxBytes: "Output size",
		maxBytesLine: "The most a read or a command returns; a command's whole output goes to a file.",
		lines: (count: number) => `${formatNumber(count)} lines`,
		kilobytes: (count: number) => `${formatNumber(count)} KB`,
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
		// A diff's line number, a link to that line of the file.
		openLine: (line: number) => `Open line ${formatNumber(line)}`,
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
