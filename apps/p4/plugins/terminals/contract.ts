// Terminals: a session's shells on the machines its conversations work on, kept by the machine (pi-env's kept
// terminals), so a program outlives the page, an apply, a restart of the server or the worker, and a dropped
// connection. People watch and type through the side pane (`Terminals { session }`, the attach socket); the session's
// agents drive the same terminals with their tools (`TerminalTools { session }`). Access is the machine rule on each
// terminal's machine in the session, as Files' (no Terminals kind): a person needs Use there, an agent Work. A
// machine's Settings list this Pi's kept terminals there (`MachineTerminals { workspace, machine }`), those that outlived
// their session included, so they can be ended. Data only: every facet of the plugin imports it.

import {
	arr,
	type Brand,
	bool,
	Caller,
	EpochMs,
	FolderPath,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import { terminalsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** A terminal's id, the plugin's own (one per opened terminal, never reused). */
export type TerminalId = Brand<string, "pi.terminals.terminal">;

/** A terminal's id, checked at the wire. */
export const TerminalId = str<TerminalId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/** A machine's id as the plugin's arguments and params take it, checked at the wire. */
export const TerminalsMachineId = str<MachineId>({ min: 1, max: 200 });

/** A terminal's size in cells: its fields, which the attach socket's `resize` checks too. */
export const TERMINAL_SIZE = { cols: int({ min: 1, max: 1000 }), rows: int({ min: 1, max: 1000 }) };

/** A terminal's size in cells. */
export const TerminalSize = obj(TERMINAL_SIZE);

/** A terminal's size (see `TerminalSize`). */
export type TerminalSize = Static<typeof TerminalSize>;

/** A terminal's program: running, or ended with its exit code (none when the machine could not tell). */
export const TerminalRun = union([
	obj({ kind: lit("running") }),
	obj({ kind: lit("ended"), at: EpochMs, exitCode: union([int(), nul()]) }),
]);

/** A terminal's program (see `TerminalRun`). */
export type TerminalRun = Static<typeof TerminalRun>;

/**
 * One terminal of a session as its list shows it: its number in the session (the lowest free from 1 when it opened,
 * what the agent's tools call a window), the name it was opened with (`""`: none), where it runs, who opened it, when,
 * and its program's run.
 */
export const TerminalRow = obj({
	terminal: TerminalId,
	number: int({ min: 1 }),
	name: str(),
	location: Location,
	opener: Caller,
	openedAt: EpochMs,
	run: TerminalRun,
});

/** One terminal of a session (see `TerminalRow`). */
export type TerminalRow = Static<typeof TerminalRow>;

/**
 * A running terminal's screen as it changes (never stored): the title its program set (`""`: none), its size, whether
 * the machine can be reached (`reachable: false` while the server reattaches after a restart or a lost connection), and
 * when its program last printed (`outputAt`, at most once a second; `NO_TIME` before any live output: replayed output
 * from before a restart is none), so a page can mark terminals with output the person hasn't seen.
 */
export const TerminalScreen = obj({
	terminal: TerminalId,
	title: str(),
	cols: int({ min: 1 }),
	rows: int({ min: 1 }),
	reachable: bool(),
	outputAt: EpochMs,
});

/** A running terminal's screen (see `TerminalScreen`). */
export type TerminalScreen = Static<typeof TerminalScreen>;

/**
 * Where a person opens a terminal elsewhere than a conversation works: a machine, and a folder on it (the machine's
 * home folder when left out).
 */
export const TerminalPlace = obj({ machine: TerminalsMachineId, folder: opt(FolderPath) });

/** Where a person opens a terminal (see `TerminalPlace`). */
export type TerminalPlace = Static<typeof TerminalPlace>;

/** Whether a page is light or dark: what its theme tells programs. */
export const ColorScheme = oneOf("light", "dark");

/** A terminal's name as it is opened with one: short, one line. */
export const TerminalName = str({ min: 1, max: 60, pattern: "^[^\\n\\r]+$" });

/** What closing a terminal did: closed, or not yet because a job runs in front of its shell (`program`, if known). */
export const Closed = union([obj({ kind: lit("closed") }), obj({ kind: lit("busy"), program: str() })]);

/** What closing a terminal did (see `Closed`). */
export type Closed = Static<typeof Closed>;

/**
 * A session's terminals for a person or an agent present in the session (the page's pane). `terminals` lists them,
 * oldest first; `screens` the running ones' screens while followed. Opening, attaching, closing and renaming check the
 * machine rule on the terminal's machine in the session for the caller (`checkMachine`): Use for a person.
 */
export const Terminals = terminalsPlugin.remote("terminals", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: {
		terminals: listOf(TerminalRow),
		screens: whileFollowed(arr(TerminalScreen)),
	},
	methods: {
		/**
		 * A new terminal, a login shell at `at` (a machine and folder the session may use: "New terminal on…", "Start
		 * again here"), else where `conversation` works (its own location, else the session's; the main conversation
		 * when left out), at `size` until a viewer resizes it; `scheme` (dark when left out) tells programs
		 * that read only their environment (`COLORFGBG`) whether the page is light or dark.
		 */
		open: method(
			obj({
				at: opt(TerminalPlace),
				conversation: opt(ConversationKey),
				name: opt(TerminalName),
				size: TerminalSize,
				scheme: opt(ColorScheme),
			}),
			obj({ terminal: TerminalId }),
		),
		/**
		 * Where a browser attaches to `terminal` (the attach socket, `attachPath`): signed in as the calling sign-in for
		 * one use within 60 s, for that terminal only (a socket carries no bearer token).
		 */
		attach: method(obj({ terminal: TerminalId }), obj({ url: str() })),
		/** Closes `terminal`, killing its program; unless `force`, a job in front of its shell answers `busy` first. */
		close: method(obj({ terminal: TerminalId, force: opt(bool()) }), Closed),
		/** Renames `terminal` (`""`: no name). */
		rename: method(obj({ terminal: TerminalId, name: union([TerminalName, lit("")]) })),
	},
});

/**
 * What the agents' tools wait for before a call answers: `quiet` (no output for `quietMs`), `exit` (the program
 * ends), `match` (the new output, as plain text, matches `pattern`), each at most `timeoutMs`; a timeout is no error.
 */
export const TerminalWait = union([
	obj({ until: lit("quiet"), quietMs: opt(int({ min: 50, max: 60_000 })), timeoutMs: int({ min: 0, max: 120_000 }) }),
	obj({ until: lit("exit"), timeoutMs: int({ min: 0, max: 120_000 }) }),
	obj({
		until: lit("match"),
		pattern: str({ min: 1, max: 1000 }),
		ignoreCase: bool(),
		timeoutMs: int({ min: 0, max: 120_000 }),
	}),
]);

/** What a tool waits for (see `TerminalWait`). */
export type TerminalWait = Static<typeof TerminalWait>;

/** Why a wait ended. */
export const Waited = oneOf("quiet", "exit", "match", "timeout", "closed");

/**
 * A terminal as the agents' tools answer it: its number, whether its program runs, the job in front of its shell
 * (`foreground`, while one runs), its exit code once ended. Its fields, which the tools' answers share.
 */
const WINDOW = {
	window: int({ min: 1 }),
	terminal: TerminalId,
	running: bool(),
	foreground: opt(str()),
	exitCode: opt(int()),
};

/** A terminal as the agents' tools answer it (see `WINDOW`). */
export const ToolWindow = obj(WINDOW);

/** A terminal as the tools answer it (see `ToolWindow`). */
export type ToolWindow = Static<typeof ToolWindow>;

/**
 * What a read answers: the output since the agents' last read of the terminal as plain text (escape sequences
 * removed, carriage-return overwrites applied; its last `TOOL_OUTPUT_CHARS`), or a full-screen program's screen
 * (`screen: true`); how much was left out before it (`skipped`), and why the wait ended (`waited`).
 */
export const ToolRead = obj({
	...WINDOW,
	output: str(),
	screen: bool(),
	skipped: int({ min: 0 }),
	waited: opt(Waited),
});

/** What a read answers (see `ToolRead`). */
export type ToolRead = Static<typeof ToolRead>;

/** An absolute offset in a terminal's output since its program started: where a read starts. */
export const OutputOffset = int({ min: 0 });

/** A key making a write of the agents' idempotent: their tool call's task id, so a replayed call is done once. */
export const CallKey = str({ min: 1, max: 200 });

/** A terminal as a tool names it: its number (`1`) or the name it was opened with. */
export const WindowName = union([int({ min: 1 }), TerminalName]);

/**
 * Which terminal a tool's call acts on: a window as the model names it (its number or name: a number is reused once
 * its terminal closed), or a terminal by its id (what a rerun after a worker's restart names, from its memo).
 */
export const WindowTarget = union([
	obj({ kind: lit("window"), window: WindowName }),
	obj({ kind: lit("terminal"), terminal: TerminalId }),
]);

/** Which terminal a tool's call acts on (see `WindowTarget`). */
export type WindowTarget = Static<typeof WindowTarget>;

/**
 * A session's terminals for its own agents (the session's worker), the same the people see. Each call checks the
 * machine rule for the agents on the terminal's machine (Work); a new terminal opens only where one of the session's
 * conversations works. Writes take a `key`: a call with a key the server has seen answers the first call's result.
 */
export const TerminalTools = terminalsPlugin.remote("terminal-tools", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The session's terminals, each with the job in front of its shell. */
		list: method(
			obj({}),
			obj({ windows: arr(obj({ ...WINDOW, name: str(), location: Location, opener: oneOf("person", "agent") })) }),
		),
		/** A new terminal at `location`, `command` typed into its shell once its prompt is out; then a read from its start. */
		open: method(
			obj({
				key: CallKey,
				location: Location,
				name: opt(TerminalName),
				command: opt(str({ max: 64 * 1024 })),
				wait: opt(TerminalWait),
			}),
			ToolRead,
		),
		/**
		 * Key presses (tmux key names) and text, in order; then a read from `from` (an output offset, `cursor`'s; the
		 * agents' read cursor when left out), so a rerun after a worker's restart reads from the same start.
		 */
		send: method(
			obj({
				key: CallKey,
				target: WindowTarget,
				keys: arr(str({ max: 64 * 1024 })),
				from: opt(OutputOffset),
				wait: opt(TerminalWait),
			}),
			ToolRead,
		),
		/**
		 * The output from `from` (the agents' read cursor when left out: since their last read), after an optional wait;
		 * the read cursor moves to the end of what it answered.
		 */
		read: method(obj({ target: WindowTarget, from: opt(OutputOffset), wait: opt(TerminalWait) }), ToolRead),
		/** Where the agents' next read of a terminal starts: its id and the output offset (the read cursor). */
		cursor: method(obj({ target: WindowTarget }), obj({ terminal: TerminalId, offset: OutputOffset })),
		/** The screen as plain text, with up to `scrollback` lines before it. */
		capture: method(
			obj({ target: WindowTarget, scrollback: int({ min: 0, max: 100_000 }) }),
			obj({ ...WINDOW, output: str() }),
		),
		/** Closes a terminal, killing its program. */
		close: method(
			obj({ key: CallKey, target: WindowTarget }),
			obj({ window: int({ min: 1 }), terminal: TerminalId }),
		),
	},
});

/** A machine's id as `MachineTerminals`' params take it. */
export const TerminalsMachine = TerminalsMachineId;

/** A kept terminal's id on its machine (pi-env's): what `MachineTerminals.kill` names. */
export const KeptId = str({ min: 1, max: 200 });

/**
 * Whose a kept terminal is: a session's, while a row of this Pi holds it (`live`: the session is a workspace now;
 * `name`: the session's name as the caller may see it, `""` when not), or nobody's (`lost`: no row holds it: its
 * session was archived or removed while the machine was away, or its row was lost).
 */
export const KeptOwnerRow = union([
	obj({ kind: lit("session"), session: SessionId, name: str(), live: bool() }),
	obj({ kind: lit("lost") }),
]);

/** Whose a kept terminal is (see `KeptOwnerRow`). */
export type KeptOwnerRow = Static<typeof KeptOwnerRow>;

/**
 * One of this Pi's kept terminals on a machine as its Settings lists it: its id there, whose it is, its number and name
 * (as its row has them, else as it was opened: `name` `""` for none), the folder it opened in, when it started, and its
 * exit code once ended (`null` while it runs).
 */
export const MachineTerminalRow = obj({
	kept: KeptId,
	owner: KeptOwnerRow,
	number: opt(int({ min: 1 })),
	name: str(),
	folder: opt(FolderPath),
	startedAt: EpochMs,
	exitCode: union([int(), nul()]),
});

/** A kept terminal as a machine's Settings lists it (see `MachineTerminalRow`). */
export type MachineTerminalRow = Static<typeof MachineTerminalRow>;

/**
 * This Pi's kept terminals on one machine, as a person reaches it from `workspace` (its Settings): for a person with
 * Use on the machine there (the machine rule, live), so terminals that outlived their session (`lost`) can be found and
 * ended. `terminals` is the machine's own list, read anew while followed, oldest first; `kill` ends one (a session's
 * terminal as its close does: its row removed too).
 */
export const MachineTerminals = terminalsPlugin.remote("machine-terminals", {
	version: 1,
	params: { workspace: WorkspaceId, machine: TerminalsMachine },
	hostAddress: () => Server(),
	// An admitted person's admission carries no data.
	admission: obj({}),
	state: { terminals: whileFollowed(arr(MachineTerminalRow)) },
	methods: {
		/**
		 * Kills kept terminal `kept` at once, also while a job runs in it (the page asks first; one already gone is no
		 * failure), and removes its row where one holds it.
		 */
		kill: method(obj({ kept: KeptId })),
	},
});

/** The plain text a read answers at most: its last characters. */
export const TOOL_OUTPUT_CHARS = 16 * 1024;

/** The attach socket's path: below it, the terminal's session and id. */
export const ATTACH_PATH = terminalsPlugin.route("attach");

/** The attach socket's address of `terminal` in `session`: both in the path, so a single-use sign-in is for it alone. */
export function attachPath(session: SessionId, terminal: TerminalId): string {
	return `${ATTACH_PATH}/${encodeURIComponent(session)}/${encodeURIComponent(terminal)}`;
}
