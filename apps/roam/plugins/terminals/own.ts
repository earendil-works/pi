// The terminals plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	arr,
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
	ordered,
	Server,
	SessionId,
	type Static,
	str,
	TypedPath,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineAccess, MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "./contract.ts";
import { terminalsPlugin } from "./plugin.ts";

/**
 * What a person may do with a terminal they see: Use, both ways (keys, sizes, colours); Read, watch it. The server's
 * viewer and the page's view each carry one.
 */
export type TerminalAccess = Exclude<MachineAccess, "none">;

/** A terminal's size in cells: its fields, which `Terminals.resize` takes too. */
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
 * A held terminal's screen as it changes (never stored): the title its program set (`""`: none; an ended one keeps its
 * last), whether the machine can be reached (`reachable: false` while the server reattaches after a restart or a lost
 * connection, and once ended), and when its program last printed (`outputAt`, at most once a second; `NO_TIME` before
 * any live output: replayed output from before a restart is none), so a page can mark terminals with output the person
 * hasn't seen. Its size is the attach socket's.
 */
export const TerminalScreen = obj({
	terminal: TerminalId,
	title: str(),
	reachable: bool(),
	outputAt: EpochMs,
});

/** A held terminal's screen (see `TerminalScreen`). */
export type TerminalScreen = Static<typeof TerminalScreen>;

/** The screens' order, as the host keeps them: by terminal id. */
export const TerminalScreenOrder = ordered(TerminalScreen, { key: ["terminal"] });

/**
 * Where a person opens a terminal elsewhere than a conversation works: a machine, and a folder on it (the machine's
 * home folder when left out).
 */
export const TerminalPlace = obj({ machine: MachineId, folder: opt(TypedPath) });

/** Where a person opens a terminal (see `TerminalPlace`). */
export type TerminalPlace = Static<typeof TerminalPlace>;

/** Whether a page is light or dark: what its theme tells programs. */
export const ColorScheme = oneOf("light", "dark");

/** A terminal's name as it is opened with one: short, one line. */
export const TerminalName = str({ min: 1, max: 60, pattern: "^[^\\n\\r]+$" });

/**
 * What closing a terminal did: closed, or not yet because a job runs in front of its shell (`program`), or may (`""`:
 * the machine can't tell, as on Windows).
 */
export const Closed = union([obj({ kind: lit("closed") }), obj({ kind: lit("busy"), program: str() })]);

/** What closing a terminal did (see `Closed`). */
export type Closed = Static<typeof Closed>;

/**
 * Who sizes a terminal: the driving page, by its drive's number, or a Fit (a person's, or a page about to send its
 * person's input; see `Terminals.resize`).
 */
export const ResizeBy = union([obj({ kind: lit("drive"), drive: int({ min: 1 }) }), obj({ kind: lit("fit") })]);

/** Who sizes a terminal (see `ResizeBy`). */
export type ResizeBy = Static<typeof ResizeBy>;

/** A page's colours as the server takes them: its text's and its canvas's, each 0xRRGGBB. */
const PAGE_COLORS = {
	foreground: int({ min: 0, max: 0xffffff }),
	background: int({ min: 0, max: 0xffffff }),
};

/**
 * A session's terminals for a person or an agent present in the session (the page's pane). `terminals` lists them,
 * oldest first; `screens` every held terminal's screen (an ended one's until its row goes), each changed row told on
 * its own. Opening, closing, renaming, sizing and colouring check the machine rule on the terminal's machine in the
 * session for the caller (`checkMachine`: Use for a person, Work for the agents); attaching needs only Read
 * (`machineAccess`), and a person with Read alone watches: their socket carries no keys. `open` takes its place
 * (`at`), never the server's choice.
 */
export const Terminals = terminalsPlugin.remote("terminals", {
	// 3: a terminal's location and `open`'s `at` in either system's spelling (`FolderPath` answered, `LocationInput`
	// asked). 4: `resize` and `theme` methods (they were the attach socket's messages).
	version: 4,
	params: { session: SessionId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: {
		terminals: listOf(TerminalRow),
		screens: listOf(TerminalScreen),
	},
	methods: {
		/**
		 * A new terminal, a login shell at `at` (a machine and folder the session may use: where the pane says New opens,
		 * "New terminal on…", "Start again here"), at `size` until a page resizes it; `scheme` (dark when left out)
		 * tells programs that read only their environment (`COLORFGBG`) whether the page is light or dark.
		 */
		open: method(
			obj({
				at: TerminalPlace,
				name: opt(TerminalName),
				size: TerminalSize,
				scheme: opt(ColorScheme),
			}),
			obj({ terminal: TerminalId }),
		),
		/**
		 * Where a browser attaches to `terminal` (the attach socket, `attachPath`): signed in as the calling sign-in
		 * for one use within 60 s, for that terminal only (a socket carries no bearer token).
		 */
		attach: method(obj({ terminal: TerminalId }), obj({ url: str() })),
		/** Closes `terminal`, killing its program; unless `force`, a job in front of its shell answers `busy` first. */
		close: method(obj({ terminal: TerminalId, force: opt(bool()) }), Closed),
		/** Renames `terminal` (`""`: no name). */
		rename: method(obj({ terminal: TerminalId, name: union([TerminalName, lit("")]) })),
		/**
		 * Sizes `terminal`'s program's terminal, every attached page hearing the size: for the driving page (`drive`, the
		 * number its socket was told: nothing once someone else typed since) or a Fit (`fit`, always: a person's, or a page's
		 * before its person's input).
		 */
		resize: method(obj({ terminal: TerminalId, ...TERMINAL_SIZE, by: ResizeBy })),
		/**
		 * Gives `terminal` a page's colours: the server makes the terminal's palette from them (`terminalPalette`, as the
		 * page does), which answers the program's colour queries; its light or dark reaches programs that follow it.
		 */
		theme: method(obj({ terminal: TerminalId, ...PAGE_COLORS })),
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
 * (`foreground`, while one runs; `foregroundUnknown` where the machine can't tell), its exit code once ended. Its
 * fields, which the tools' answers share.
 */
const WINDOW = {
	window: int({ min: 1 }),
	terminal: TerminalId,
	running: bool(),
	foreground: opt(str()),
	foregroundUnknown: opt(lit(true)),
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
	// 2: a folder or path in either system's spelling (`FolderPath`: a Windows one too). 3: `foregroundUnknown`, a
	// machine that can't tell what is in front of a shell (Windows).
	version: 3,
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
		/**
		 * A new terminal at `location`, `command` typed into its shell once its prompt is out; then a read from its
		 * start.
		 */
		open: method(
			obj({
				key: CallKey,
				location: LocationInput,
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
		 * The output from `from` (the agents' read cursor when left out: since their last read), after an optional
		 * wait; the read cursor moves to the end of what it answered.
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

/** A kept terminal's id on its machine (pi-env's): what `MachineTerminals.kill` names. */
export const KeptId = str({ min: 1, max: 200 });

/**
 * Whose a kept terminal is: a session's, while a row of this Pi holds it (`live`: the session is a workspace now; its
 * name is the reader's to look up, `useTargetNames`, as they may see it), or nobody's (`lost`: no row holds it: its
 * session was archived or removed while the machine was away, or its row was lost).
 */
export const KeptOwnerRow = union([
	obj({ kind: lit("session"), session: SessionId, live: bool() }),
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

/** The kept terminals' order: oldest first, by id on a tie. */
export const MachineTerminalOrder = ordered(MachineTerminalRow, { key: ["kept"], order: ["startedAt", "kept"] });

/**
 * This Pi's kept terminals on one machine, as a person reaches it from `workspace` (its Settings): for a person with
 * Use on the machine there (the machine rule, live), so terminals that outlived their session (`lost`) can be found and
 * ended. `terminals` is the machine's own list, whole, oldest first, read anew while it is followed (a failed read
 * fails it with the machine's words, never shows an empty list); `kill` ends one (a session's terminal as its close
 * does: its row removed too), refused while the program may still run.
 */
export const MachineTerminals = terminalsPlugin.remote("machine-terminals", {
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 3,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	// An admitted person's admission carries no data.
	admission: obj({}),
	state: { terminals: listOf(MachineTerminalRow) },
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

/**
 * The attach socket's address of `terminal` in `session`: both in the path, so a single-use sign-in is for it alone.
 */
export function attachPath(session: SessionId, terminal: TerminalId): string {
	return `${ATTACH_PATH}/${encodeURIComponent(session)}/${encodeURIComponent(terminal)}`;
}
