// `TerminalTools { session }` on the server: the session's terminals for its own agents, the same the people see.
// Every call checks the machine rule (Work) on the terminal's machine, read anew; a new terminal opens only on a
// machine one of the session's conversations works on, and at most `MAX_AGENT_TERMINALS` of the agents' run at once.
//
// A write is keyed by the tool call's task id and done once (`TerminalHost.once`, under the host's own context: a
// worker's restart cutting its caller off doesn't cut it); a rerun with the key waits for it or finds it done, then
// reads again, its wait included.
//
// Keys are tmux names encoded in the terminal's modes; a lone Escape followed by more keys goes alone, a moment before
// the rest, so the program doesn't read the two as an Alt key.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Caller,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	type P4Principal,
	type SessionId,
	type Watchable,
} from "@earendil-works/p4/v1";
import { MachineProfiles } from "@earendil-works/p4/v1/environments";
import { givesTo, Things } from "@earendil-works/p4/v1/server";
import { liveHost, RunningTerminalsRegistry, type TerminalHost } from "./host.ts";
import { tmuxKey } from "./keys.ts";
import { sessionLocations, worksOn } from "./locations.ts";
import { messages } from "./messages.ts";
import { shellReady, waitFor } from "./output-wait.ts";
import {
	TerminalTools,
	type TerminalWait,
	TOOL_OUTPUT_CHARS,
	type ToolRead,
	type ToolWindow,
	type WindowTarget,
} from "./own.ts";
import { plainText } from "./plain-text.ts";
import type { RunningTerminal } from "./running.ts";
import { captureScreen } from "./screen-capture.ts";
import type { CallResult } from "./store.ts";
import { checkUse } from "./terminals-object.ts";

/** Terminals the agents may have running in one session at once. */
const MAX_AGENT_TERMINALS = 8;

/** The Escape key's byte. */
const ESC = 0x1b;

/** The pause after a lone Escape before the keys that follow it. */
const ESCAPE_PAUSE_MS = 100;

/** Serves `TerminalTools` on `host`: for the session's own worker while the session is live. */
export function serveTerminalTools(host: FacetHost<P4Principal>): void {
	host.serve(
		TerminalTools,
		({ session }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const running = self.registry(RunningTerminalsRegistry);
			const agents: Caller = { kind: "agent", session };
			/** The session's terminal `target` names, the machine rule checked for the agents. */
			const usable = async (target: WindowTarget, ctx: Ctx): Promise<RunningTerminal> => {
				const found = targetOf(liveHost(running.value), session, target);
				await checkUse(things, session, found.row.location.machine, agents, ctx);
				return found;
			};
			/**
			 * The read after a keyed open or send, after `wait`: the terminal's output from `from` when the call names
			 * one, else from the start of an open's terminal or of what the first send's keys made.
			 */
			const readAfter = async (
				done: CallResult,
				from: number | undefined,
				wait: TerminalWait | undefined,
				ctx: Ctx,
			): Promise<ToolRead> => {
				const host = liveHost(running.value);
				const found = host.find(session, done.terminal);
				if (found === undefined) throw noWindow(done.terminal);
				return read(host, found, from ?? (done.kind === "sent" ? done.from : 0), wait, ctx);
			};
			return {
				list: async () => {
					const host = liveHost(running.value);
					return {
						windows: await Promise.all(
							host.ofSession(session).map(async (each) => ({
								...(await windowRow(host, each)),
								name: each.row.name,
								location: each.row.location,
								opener: each.row.opener.kind === "agent" ? ("agent" as const) : ("person" as const),
							})),
						),
					};
				},
				open: async ({ key, location, name, command, wait }, ctx) => {
					const host = liveHost(running.value);
					if (!worksOn(await sessionLocations(session, ctx), location.machine)) throw notWorkedOn();
					await checkUse(things, session, location.machine, agents, ctx);
					const done = await host.once(session, key, async () => {
						const theirs = host
							.ofSession(session)
							.filter((each) => each.row.opener.kind === "agent" && !each.ended);
						if (theirs.length >= MAX_AGENT_TERMINALS) throw tooMany();
						// The agents' terminals open the machine's shell for terminals, as a person's New does
						// (`MachineProfiles.terminal`): a terminal is the person's kind of shell, commands the agents' own. A
						// choice of the agents' own (an argument naming one of the machine's profiles, and a tool listing
						// them, as a tool takes a timeout) may come later.
						const shells = await ctx.get(MachineProfiles, { workspace: session, machine: location.machine });
						const profile = await shells.terminal({}, ctx);
						const opening = {
							session,
							location,
							name: name ?? "",
							opener: agents,
							...TOOL_SIZE,
							scheme: DARK,
							profile: profile?.id,
						};
						const opened = await host.open(opening);
						if (command !== undefined) {
							await shellReady(opened);
							opened.write(new TextEncoder().encode(`${command}\r`));
						}
						return { kind: "opened", terminal: opened.row.terminal };
					});
					return readAfter(done, undefined, wait, ctx);
				},
				send: async ({ key, target: named, keys, from, wait }, ctx) => {
					const host = liveHost(running.value);
					const target = await usable(named, ctx);
					const done = await host.once(session, key, async () => {
						if (target.ended) throw windowEnded();
						const sentAt = target.row.readAt;
						await typeKeys(target, keys);
						return { kind: "sent", terminal: target.row.terminal, from: sentAt };
					});
					return readAfter(done, from, wait, ctx);
				},
				read: async ({ target: named, from, wait }, ctx) => {
					const target = await usable(named, ctx);
					return read(liveHost(running.value), target, from ?? target.row.readAt, wait, ctx);
				},
				cursor: async ({ target: named }, ctx) => {
					const target = await usable(named, ctx);
					return { terminal: target.row.terminal, offset: target.row.readAt };
				},
				capture: async ({ target: named, scrollback }, ctx) => {
					const target = await usable(named, ctx);
					const output = target.closed ? "" : captureScreen(target.vt, scrollback);
					return { ...(await windowRow(liveHost(running.value), target)), output };
				},
				close: async ({ key, target: named }, ctx) => {
					const host = liveHost(running.value);
					// The window is found inside the call: a rerun finds it done, the window gone.
					const done = await host.once(session, key, async () => {
						const target = await usable(named, ctx);
						await host.close(target);
						return { kind: "closed", window: target.row.number, terminal: target.row.terminal };
					});
					// A close stores a close.
					const closed = done as Extract<CallResult, { kind: "closed" }>;
					return { window: closed.window, terminal: closed.terminal };
				},
			};
		},
		{ admit: admitOwnWorker },
	);
}

/** The agents' terminals' light or dark: they have no page. */
const DARK = "dark" as const;

/** The size the agents' terminals open at, until a page shows one. */
const TOOL_SIZE = { cols: 120, rows: 40 };

/** Session `session`'s terminal `target` names: by id, or a window by its number, else the name it was opened with. */
function targetOf(host: TerminalHost, session: SessionId, target: WindowTarget): RunningTerminal {
	switch (target.kind) {
		case "terminal": {
			const found = host.find(session, target.terminal);
			if (found === undefined) throw noWindow(target.terminal);
			return found;
		}
		case "window": {
			const { window } = target;
			const own = host.ofSession(session);
			const found =
				typeof window === "number"
					? own.find((each) => each.row.number === window)
					: own.find((each) => each.row.name === window);
			if (found === undefined) throw noWindow(String(window));
			return found;
		}
	}
}

/** `running` as the tools answer it. */
async function windowRow(host: TerminalHost, running: RunningTerminal): Promise<ToolWindow> {
	const { number, terminal, run } = running.row;
	const front = await host.foreground(running);
	return {
		window: number,
		terminal,
		running: run.kind === "running",
		...(front.kind === "job" ? { foreground: front.name } : {}),
		...(front.kind === "unknown" ? { foregroundUnknown: true as const } : {}),
		...(run.kind === "ended" && run.exitCode !== null ? { exitCode: run.exitCode } : {}),
	};
}

/**
 * The output of `running` from `from` on, after `wait`, as plain text (its last `TOOL_OUTPUT_CHARS`), or the screen of
 * a full-screen program; the agents' read cursor moves past it.
 */
async function read(
	host: TerminalHost,
	running: RunningTerminal,
	from: number,
	wait: TerminalWait | undefined,
	ctx: Ctx,
): Promise<ToolRead> {
	let waited: ToolRead["waited"];
	if (wait !== undefined) {
		try {
			waited = await waitFor(running, from, wait, ctx);
		} catch (error) {
			if (error instanceof SyntaxError) throw badPattern();
			throw error;
		}
	}
	const { bytes, skipped } = running.ring.since(from);
	await host.readTo(running, running.ring.end, ctx);
	const plain = plainText(new TextDecoder().decode(bytes));
	const cut = Math.max(0, plain.length - TOOL_OUTPUT_CHARS);
	const screen = !running.closed && !running.ended && running.vt.alternateScreen();
	return {
		...(await windowRow(host, running)),
		output: screen ? captureScreen(running.vt, 0) : plain.slice(cut),
		screen,
		skipped: skipped + cut,
		...(waited === undefined ? {} : { waited }),
	};
}

/** Types `keys` into `running`: tmux key names as keys in its modes, anything else as text; a lone Escape alone. */
async function typeKeys(running: RunningTerminal, keys: readonly string[]): Promise<void> {
	let pending: Uint8Array[] = [];
	for (const [at, key] of keys.entries()) {
		const press = tmuxKey(key);
		const bytes = press === undefined ? new TextEncoder().encode(key) : running.vt.encodeKey(press);
		if (bytes === undefined) throw unknownKey(key);
		pending.push(bytes);
		if (bytes.length === 1 && bytes[0] === ESC && at < keys.length - 1) {
			running.write(Buffer.concat(pending));
			pending = [];
			await new Promise((resolve) => setTimeout(resolve, ESCAPE_PAUSE_MS));
		}
	}
	if (pending.length > 0) running.write(Buffer.concat(pending));
}

/** The denial of anyone but the session's own worker, or of it once the session is archived or removed. */
const NOT_ITS_WORKER: Admission<never> = deny("terminals: a session's own agents only");

/** The session's own worker's admission: one value, so an unchanged one re-admits nobody. */
const ADMITTED: Admission<Record<string, never>> = allow({});

/** `TerminalTools`' admission: session `session`'s own worker, while its agents are present there (live). */
function admitOwnWorker(
	{ session }: { readonly session: SessionId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	if (principal.kind !== "worker" || principal.session !== session) return constant(NOT_ITS_WORKER);
	const answers = givesTo(self, session, { kind: "agent", session });
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? ADMITTED : NOT_ITS_WORKER));
}

/** The refusal of a terminal on a machine no conversation of the session works on. */
function notWorkedOn() {
	return invalid("args", "terminals: no conversation of this session works on that machine", {
		message: messages.message("notWorkedOn"),
	});
}

/** The refusal of one more terminal of the agents past `MAX_AGENT_TERMINALS`. */
function tooMany() {
	return invalid(
		"args",
		`terminals: the agents have ${MAX_AGENT_TERMINALS} terminals running in this session already: close one first`,
		{ message: messages.message("tooManyTerminals", MAX_AGENT_TERMINALS) },
	);
}

/** The refusal of keys for a window whose program ended. */
function windowEnded() {
	return invalid("args", "terminals: the program in this window has ended", {
		message: messages.message("windowEnded"),
	});
}

/** The refusal of a window the session doesn't have. */
function noWindow(name: string) {
	return invalid("args", `terminals: no window ${name} in this session`, {
		message: messages.message("noWindow", name),
	});
}

/** The refusal of a key name no key has (with a modifier, so no text either). */
function unknownKey(key: string) {
	return invalid("args", `terminals: ${key} is no key`, { message: messages.message("unknownKey", key) });
}

/** The refusal of a `match` that is no regular expression. */
function badPattern() {
	return invalid("args", "terminals: the pattern is no JavaScript regular expression", {
		message: messages.message("badPattern"),
	});
}
