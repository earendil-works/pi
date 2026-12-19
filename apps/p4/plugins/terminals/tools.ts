// The agents' terminal tools, behind code mode in the namespace `pi__terminals__tools`.
// Each call holds `TerminalTools { session }` as the session's worker, so the server checks the machine rule (Work) at
// the call. Every write passes the call's task id as `key`: a call a restart cut off runs again and the server answers
// its first result instead of doing it twice. The waits are the server's.

import {
	arr,
	type Context,
	type Ctx,
	described,
	int,
	invalid,
	type JsonObject,
	obj,
	opt,
	type Reference,
	resolvedPath,
	type SessionId,
	str,
} from "@earendil-works/p4/v1";
import type { Location, LocationInput } from "@earendil-works/p4/v1/harness";
import {
	type ConversationId,
	chord,
	type TaskId,
	type ToolExecutionApi,
	type ToolOutcome,
} from "@earendil-works/p4/v1/worker";
import type { CodeModeTool } from "@earendil-works/p4/v1/worker/harness";
import { defineTool, Shows } from "@earendil-works/p4/v1/worker/harness";
import { usedTerminal } from "./call-line.ts";
import type { TerminalId } from "./contract.ts";
import { TerminalName, TerminalTools, type ToolRead, WindowName } from "./own.ts";
import { terminalsPlugin } from "./plugin.ts";
import { CaptureAnswer, CloseAnswer, ListAnswer, ReadAnswer } from "./tool-answers.ts";
import { CAPTURE_TOOL, CLOSE_TOOL, LIST_TOOL, OPEN_TOOL, READ_TOOL, SEND_TOOL } from "./tool-names.ts";
import { captureText, closeText, listText, readText } from "./tool-text.ts";
import { toolWait, WAIT_FIELDS } from "./tool-wait.ts";

/** Where a conversation works now (`OpenHarness.location`); none when it works nowhere. */
export type LocationOf = (conversation: ConversationId, context: Context) => Promise<Location | undefined>;

/** The six tools for session `session`'s agents; `locationOf` places a new terminal. */
export function terminalTools(session: SessionId, locationOf: LocationOf): readonly CodeModeTool[] {
	return [
		openTool(session, locationOf),
		sendTool(session),
		readTool(session),
		captureTool(session),
		listTool(session),
		closeTool(session),
	];
}

/**
 * A call's subject, for a script's list of its calls: the terminal it used, from its outcome (none for a call that
 * failed or was stopped), so the card links to it after the script settled.
 */
function terminalSubject(_args: object, outcome: ToolOutcome | undefined): JsonObject {
	return usedTerminal(outcome?.details) ?? {};
}

/** What open, send and read answer, said once for their descriptions. */
const READ_ANSWER =
	"Answers { window, terminal, output, running, foreground?, foregroundUnknown?, exitCode?, screen, skipped, waited? }: " +
	"output is the plain text since this session's agents last read the window (any of them: subagents share the " +
	"cursor), at most its last 16K characters (skipped counts those left out), or a full-screen program's screen " +
	"(screen: true).";

/** A tool's `window` parameter. */
const WINDOW = described(WindowName, "The window's number (1, 2, ...) or the name it was opened with.");

/**
 * `pi__terminals__tools__open`: a new terminal where the calling conversation works, `command` typed into its shell, shown beside the
 * conversation on the pages viewing the session (the Terminals pane, without taking the focus).
 */
function openTool(session: SessionId, locationOf: LocationOf) {
	return defineTool({
		name: OPEN_TOOL,
		subject: terminalSubject,
		description:
			"Open a new terminal window: a shell (the machine's shell for terminals, the one a person's new terminal opens) " +
			`in your working directory (or \`cwd\`, relative to it), with \`command\` typed into it and Enter. ` +
			`${READ_ANSWER} Waits for quiet by default ` +
			"(timeout 10 s). Refused past 8 of the agents' terminals running in this session: close one first.",
		parameters: obj({
			name: opt(described(TerminalName, "A short name for the window; `window` takes it later.")),
			cwd: opt(
				described(
					str({ min: 1, max: 4096 }),
					"The folder to start in: relative to your working directory, or full; never from `~`.",
				),
			),
			command: opt(
				described(str({ min: 1, max: 64 * 1024 }), "A command line typed into the shell once it is ready."),
			),
			...WAIT_FIELDS,
		}),
		structuredOutputSchema: ReadAnswer,
		// The server opens once per key: a rerun after a restart answers the first open.
		replay: "safe",
		execute: async ({ cwd, wait, match, ignoreCase, timeout, ...opened }, api, context) => {
			const waitFor = toolWait({ wait, match, ignoreCase, timeout }, { until: "quiet", timeoutS: 10 });
			const location = startAt(await locationOf(api.conversationId, context), cwd);
			const read = await chord(
				async (ctx) =>
					(await ctx.get(TerminalTools, { session })).open(
						{
							key: callKey(api.taskId),
							location,
							...opened,
							...(waitFor === undefined ? {} : { wait: waitFor }),
						},
						ctx,
					),
				context,
			);
			// The people viewing the session see the terminal open beside the conversation, as a thing `open` shows.
			await chord(
				async (ctx) =>
					(await ctx.get(Shows, {})).showPart({ part: terminalsPlugin.id("pane"), value: read.terminal }, ctx),
				context,
			);
			return readAnswer(read);
		},
	});
}

/** `pi__terminals__tools__send`: keys and text typed into a window, then what followed. */
function sendTool(session: SessionId) {
	return defineTool({
		name: SEND_TOOL,
		subject: terminalSubject,
		description:
			"Type into a window. `keys` are tmux key names (Enter, C-c, C-d, Escape, Tab, BSpace, Up, Down, M-x, F1) " +
			`sent as keys, any other element as text. Example: ["ls -la", "Enter"]. ${READ_ANSWER} Waits for quiet by ` +
			"default (timeout 5 s).",
		parameters: obj({
			window: WINDOW,
			keys: described(
				arr(str({ max: 64 * 1024 }), { min: 1 }),
				"Key names and texts, typed in order: an element naming a key is that key, any other its text.",
			),
			...WAIT_FIELDS,
		}),
		structuredOutputSchema: ReadAnswer,
		// The server types once per key: a rerun after a restart answers the first call.
		replay: "safe",
		execute: async ({ window, keys, ...wait }, api, context) => {
			const waitFor = toolWait(wait, { until: "quiet", timeoutS: 5 });
			const read = await chord(async (ctx) => {
				const tools = await ctx.get(TerminalTools, { session });
				// Kept before the keys go: a rerun reads what followed them from the same start.
				const { terminal, offset } = await readStart(tools, window, api, ctx);
				return tools.send(
					{
						key: callKey(api.taskId),
						target: { kind: "terminal", terminal },
						keys,
						from: offset,
						...(waitFor === undefined ? {} : { wait: waitFor }),
					},
					ctx,
				);
			}, context);
			return readAnswer(read);
		},
	});
}

/** `pi__terminals__tools__read`: a window's output since the agents' last read, after an optional wait. */
function readTool(session: SessionId) {
	return defineTool({
		name: READ_TOOL,
		subject: terminalSubject,
		description: `A window's output since this session's agents last read it, after an optional wait (none by default; timeout 10 s). ${READ_ANSWER}`,
		parameters: obj({ window: WINDOW, ...WAIT_FIELDS }),
		structuredOutputSchema: ReadAnswer,
		// A read, from a start kept before it: a rerun after a restart answers the same output.
		replay: "safe",
		execute: async ({ window, ...wait }, api, context) => {
			const waitFor = toolWait(wait, { until: "none", timeoutS: 10 });
			const read = await chord(async (ctx) => {
				const tools = await ctx.get(TerminalTools, { session });
				// The read moves the agents' cursor: a rerun after a restart reads from where the first began.
				const { terminal, offset } = await readStart(tools, window, api, ctx);
				return tools.read(
					{
						target: { kind: "terminal", terminal },
						from: offset,
						...(waitFor === undefined ? {} : { wait: waitFor }),
					},
					ctx,
				);
			}, context);
			return readAnswer(read);
		},
	});
}

/** `pi__terminals__tools__capture`: a window's screen, with scrollback lines before it. */
function captureTool(session: SessionId) {
	return defineTool({
		name: CAPTURE_TOOL,
		subject: terminalSubject,
		description:
			"The window's screen as plain text, with up to `scrollback` lines before it. Answers { window, terminal, " +
			"output, running, foreground?, foregroundUnknown?, exitCode? }.",
		parameters: obj({
			window: WINDOW,
			scrollback: opt(
				described(int({ min: 0, max: 100_000 }), "Lines from before the screen to put first (0 by default)."),
			),
		}),
		structuredOutputSchema: CaptureAnswer,
		replay: "safe", // a read
		execute: async ({ window, scrollback }, _api, context) => {
			const capture = await chord(
				async (ctx) =>
					(await ctx.get(TerminalTools, { session })).capture(
						{ target: { kind: "window", window }, scrollback: scrollback ?? 0 },
						ctx,
					),
				context,
			);
			return {
				output: [{ type: "text" as const, text: captureText(capture) }],
				structuredOutput: capture,
				details: { terminal: capture.terminal, window: capture.window },
			};
		},
	});
}

/** `pi__terminals__tools__list`: the session's windows, the agents' and the people's. */
function listTool(session: SessionId) {
	return defineTool({
		name: LIST_TOOL,
		description:
			"The session's windows, yours and the people's: { windows: [{ window, terminal, name, location, opener, " +
			"running, foreground?, foregroundUnknown?, exitCode? }] }.",
		parameters: obj({}),
		structuredOutputSchema: ListAnswer,
		replay: "safe", // a read
		execute: async (_args, _api, context) => {
			const listed = await chord(async (ctx) => (await ctx.get(TerminalTools, { session })).list({}, ctx), context);
			return { output: [{ type: "text" as const, text: listText(listed.windows) }], structuredOutput: listed };
		},
	});
}

/** `pi__terminals__tools__close`: closes a window, killing what runs in it. */
function closeTool(session: SessionId) {
	return defineTool({
		name: CLOSE_TOOL,
		description: "Close a window, killing what runs in it. Answers { window, terminal }.",
		parameters: obj({ window: WINDOW }),
		structuredOutputSchema: CloseAnswer,
		// The server closes once per key: a rerun after a restart answers the first close.
		replay: "safe",
		execute: async ({ window }, api, context) => {
			const closed = await chord(
				async (ctx) =>
					(await ctx.get(TerminalTools, { session })).close(
						{ key: callKey(api.taskId), target: { kind: "window", window } },
						ctx,
					),
				context,
			);
			return {
				output: [{ type: "text" as const, text: closeText(closed.window) }],
				structuredOutput: closed,
				details: closed,
			};
		},
	});
}

/** A write's key: the call's tool task id, the same for a rerun of the call after a restart, unique in the session. */
function callKey(task: TaskId): string {
	return String(task);
}

/** The memo a read or a send keeps before its first effect: where its read starts. */
const READ_START = "pi.terminals.read-start";

/** Where a read starts: the terminal and its output offset (`TerminalTools.cursor`'s answer). */
type ReadStart = { readonly terminal: TerminalId; readonly offset: number };

/**
 * Where this call's read starts: the one kept by its first run, else the agents' read cursor of `window` now, kept
 * before the call's first effect, so a rerun after a restart reads from the same start on the same terminal (by its
 * id: a window's number is reused once its terminal closed).
 */
async function readStart(
	tools: Reference<typeof TerminalTools>,
	window: number | string,
	api: ToolExecutionApi,
	ctx: Ctx,
): Promise<ReadStart> {
	const kept = await api.memo<ReadStart>(READ_START, ctx);
	if (kept !== undefined) return kept;
	return api.memo(READ_START, await tools.cursor({ target: { kind: "window", window } }, ctx), ctx);
}

/** A read's answer: its text for the model, the value for scripts, and the window for the card's link. */
function readAnswer(read: ToolRead) {
	return {
		output: [{ type: "text" as const, text: readText(read) }],
		structuredOutput: read,
		details: { terminal: read.terminal, window: read.window },
	};
}

/**
 * Where a new terminal starts: the calling conversation's location, in `cwd` (relative to its folder, or full; by the
 * rules of the system the result is spelled for, `full-paths.ts`), its `.` and `..` resolved; refused where the
 * conversation works nowhere, and for a path from a home folder (`~`), which only the machine knows.
 */
function startAt(location: Location | undefined, cwd: string | undefined): LocationInput {
	if (location === undefined)
		throw invalid("args", "terminals: this conversation works on no machine, so a terminal has nowhere to open");
	if (cwd === undefined) return location;
	if (cwd.startsWith("~"))
		throw invalid("args", "terminals: `cwd` from a home folder (~) is not known here: give it relative or full");
	// A full path made from the location's folder and the model's text; the server places it on the machine at the open.
	return { machine: location.machine, folder: resolvedPath(location.folder, cwd)! };
}
