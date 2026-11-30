// How p3's tools show in the chat: their words on the wheel and in a run's summary. Ported from p2 Elanor's per-plugin
// `ToolActivities` contributions (coding-tools, terminals, subagents), with entries for p3's own tools added, as one
// static table: p3 plugins cannot contribute to this view, so the table lives here.

import {
	detailsOf,
	failureOf,
	fileName,
	firstLine,
	lastLine,
	plainText,
	type Step,
	sentence,
	stringOf,
	type ToolActivity,
	type ToolView,
} from "./model/index.ts";

/** Commands that search: they read as "Searched". */
const SEARCH = /^\s*(rg|grep|egrep|fgrep|find|fd|ag|ack)\b/;
const pathOf = (step: Step) => stringOf(step.tool.args.path);

const bash: ToolActivity = {
	describe(step) {
		const command = stringOf(step.tool.args.command);
		const search = SEARCH.test(command);
		return {
			label: {
				kind: search ? "search" : "command",
				verb: search ? "Searched" : "Ran",
				object: command,
				style: "code",
			},
			// A failure's first line says what went wrong; a success's last line is its result.
			description: failureOf(step) ?? lastLine(step.tool.output),
			mono: true,
		};
	},
	running(step) {
		const command = firstLine(stringOf(step.tool.args.command));
		const search = SEARCH.test(command);
		return {
			kind: search ? "search" : "command",
			verb: search ? "Searching" : "Running",
			object: command,
			style: "code",
		};
	},
	failure: (tool) => {
		const code = /exited with code (\d+)/.exec(tool.output)?.[1];
		return code ? `exit ${code}` : undefined;
	},
	summary: (count) => (count === 1 ? "ran a command" : `ran ${count} commands`),
	input: (tool) => ({ code: stringOf(tool.args.command), language: "bash" }),
};

const range = (step: Step) => {
	const { offset, limit } = step.tool.args;
	return typeof offset === "number"
		? { offset, end: offset + (typeof limit === "number" ? limit : 1) - 1 }
		: undefined;
};

const read: ToolActivity = {
	describe(step) {
		const lines = range(step);
		return {
			label: { kind: "read", verb: "Read", object: fileName(pathOf(step)), style: "file" },
			description:
				failureOf(step) ??
				(step.tool.images.length ? "Image" : lines ? `Lines ${lines.offset}–${lines.end}` : pathOf(step)),
		};
	},
	running: (step) => ({ kind: "read", verb: "Reading", object: fileName(pathOf(step)), style: "file" }),
	summary: (count) => (count === 1 ? "read a file" : `read ${count} files`),
	// The file's path is the step's description; what was read is its output.
	input: () => null,
};

/** write and edit count together in a run's summary: the same function. */
const edited = (count: number) => (count === 1 ? "edited a file" : `edited ${count} files`);

/** write and edit: the same look, their own verbs. */
const change = (verb: string, running: string): ToolActivity => ({
	describe: (step) => ({
		label: { kind: "edit", verb, object: fileName(pathOf(step)), style: "file" },
		description: failureOf(step) ?? pathOf(step),
	}),
	running: (step) => ({ kind: "edit", verb: running, object: fileName(pathOf(step)), style: "file" }),
	summary: edited,
	// What was written: the new content, or the edits as old and new text.
	input: (tool) => {
		const content = stringOf(tool.args.content);
		if (content) return { code: content };
		const { path: _path, ...rest } = tool.args;
		return Object.keys(rest).length ? { code: JSON.stringify(rest, null, 2), language: "json" } : null;
	},
});

/** The tmux command with its arguments, as a command line (p2 Elanor's terminals plugin). */
const commandLine = (tool: ToolView) =>
	[
		stringOf(tool.args.command),
		...(Array.isArray(tool.args.args)
			? tool.args.args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg)))
			: []),
	]
		.filter(Boolean)
		.join(" ");

const terminal: ToolActivity = {
	describe: (step) => ({
		label: { kind: "command", verb: "Terminal", object: commandLine(step.tool), style: "code" },
		description: failureOf(step) ?? lastLine(step.tool.output),
		mono: true,
	}),
	running: (step) => ({ kind: "command", verb: "Terminal", object: firstLine(commandLine(step.tool)), style: "code" }),
	summary: (count) => (count === 1 ? "used the terminal" : `used the terminal ${count} times`),
};

/** What each subagent action did, as the step's label says it, before the subagent's name (p2 Elanor's subagents plugin). */
const VERBS: Record<string, string> = {
	spawn: "Started subagent",
	send: "Messaged",
	answer: "Read the answer of",
	status: "Checked on",
	archive: "Archived",
	restore: "Restored",
	configure: "Configured",
	stop: "Stopped",
};
const nameOf = (tool: ToolView) => stringOf(tool.args.name) || stringOf(detailsOf(tool).name);

const subagent: ToolActivity = {
	describe: (step) => ({
		label: {
			kind: "agent",
			verb: VERBS[stringOf(step.tool.args.action)] ?? "Subagent",
			object: nameOf(step.tool),
			style: "file",
		},
		description: failureOf(step) ?? (plainText(sentence(stringOf(step.tool.args.message))) || undefined),
	}),
	running: (step) => ({ kind: "agent", verb: "Asking", object: stringOf(step.tool.args.name), style: "file" }),
	summary: (count) => (count === 1 ? "used a subagent" : `used subagents ${count} times`),
};

/** A tool that names a thing or place: one plain verb, the first string argument as the object. */
const simple = (
	verb: string,
	running: string,
	kind: "read" | "edit" | "command" | "search" = "command",
): ToolActivity => ({
	describe: (step) => ({
		label: { kind, verb, object: firstArg(step.tool), style: "file" },
		description: failureOf(step) ?? lastLine(step.tool.output),
	}),
	running: (step) => ({ kind, verb: running, object: firstArg(step.tool), style: "file" }),
});

const firstArg = (tool: ToolView): string => {
	for (const key of ["name", "path", "title", "folder", "machine"]) {
		const value = stringOf(tool.args[key]);
		if (value) return value;
	}
	return "";
};

/** The tools' words by tool name: p3's coding tools, terminal, subagents and the content tools. */
export const toolActivities: ReadonlyMap<string, ToolActivity> = new Map(
	Object.entries({
		bash,
		read,
		write: change("Wrote", "Writing"),
		edit: change("Edited", "Editing"),
		terminal,
		subagent,
		location_move: simple("Moved to", "Moving to"),
		notes_list: simple("Listed notes", "Listing notes", "read"),
		notes_read: simple("Read notes", "Reading notes", "read"),
		notes_write: simple("Wrote notes", "Writing notes", "edit"),
		canvas_list: simple("Listed canvases", "Listing canvases", "read"),
		canvas_read: simple("Read canvas", "Reading canvas", "read"),
		canvas_draw: simple("Drew on canvas", "Drawing", "edit"),
		checklist_list: simple("Listed checklists", "Listing checklists", "read"),
		checklist_read: simple("Read checklist", "Reading checklist", "read"),
		checklist_add: simple("Added to checklist", "Adding to checklist", "edit"),
		checklist_tick: simple("Ticked off", "Ticking off", "edit"),
		skills_read: simple("Read skill", "Reading skill", "read"),
	}),
);
