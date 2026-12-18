// Commands run by a pi-env daemon (`exec`): `DaemonCommands`, which `RemoteExecutionEnv` and
// `DaemonCommandsExecutionEnv` share, and `DaemonCommandsExecutionEnv`, this machine's files on Node with its commands
// in the daemon. The daemon starts each command in a process group (Unix) or a job object (Windows) of its own, so a
// timeout, an abort, `cleanup()` or a lost connection ends everything the command started; on Windows Node can't
// (`taskkill /T` misses a process whose parent exited).

import type { Context } from "@earendil-works/chord/context";
import {
	ExecutionError,
	err,
	ok,
	type Result,
	type ShellExecOptions,
	type ShellExecResult,
	type ShellOutputInfo,
	type ShellOutputSkip,
} from "@earendil-works/pi-durable/env";
import { type Connection, RemoteError } from "./connection.ts";
import { LocalExecutionEnv, type LocalExecutionEnvOptions } from "./list-files.ts";
import { requireProfile } from "./terminal-profiles.ts";

/** How a daemon runs the commands: the shell of string commands, and variables added to those that inherit. */
export interface DaemonCommandsOptions {
	/** The shell string commands run in when there is no `profile`: bash, or another shell that takes `-c`. */
	shellPath?: string;
	/**
	 * The id of the terminal profile string commands run in (`TerminalProfile.id`), on daemons with feature
	 * `terminalProfiles`; without one (and without `shellPath`), the machine's shell for commands (`terminalProfiles`'
	 * `execution`). An id the machine lacks fails the command with `shell_unavailable`.
	 */
	profile?: string;
	/** Added to the environment of every command that inherits it, like `NodeExecutionEnv`'s `shellEnv`. */
	shellEnv?: Readonly<Record<string, string | undefined>>;
}

/** `DaemonCommandsExecutionEnv`'s options: `LocalExecutionEnv`'s, and the terminal profile string commands run in. */
export type DaemonCommandsExecutionEnvOptions = LocalExecutionEnvOptions & Pick<DaemonCommandsOptions, "profile">;

/** Where a command runs: its working directory, resolved by the environment's own path rules. */
export type CommandCwd = (signal: AbortSignal) => Promise<string>;

/**
 * `LocalExecutionEnv` with its commands in the daemon too: files stay Node's (the daemon's file calls copy Node's, a
 * round trip slower), `exec` and `cleanup` are the daemon's. The connection belongs to the caller, as for
 * `LocalExecutionEnv`.
 */
export class DaemonCommandsExecutionEnv extends LocalExecutionEnv {
	readonly #commands: DaemonCommands;

	constructor(options: DaemonCommandsExecutionEnvOptions) {
		super(options);
		this.#commands = new DaemonCommands(options.connection, options);
	}

	async exec(
		command: string | readonly string[],
		options: ShellExecOptions | undefined,
		context: Context,
	): Promise<Result<ShellExecResult, ExecutionError>> {
		const cwd = options?.cwd || this.cwd;
		// Node's path rules: the daemon runs on this machine.
		const folder = async () => {
			const resolved = await this.absolutePath(cwd, context);
			if (!resolved.ok) throw resolved.error;
			return resolved.value;
		};
		return this.#commands.exec(command, options, folder, context);
	}

	async cleanup(context: Context): Promise<void> {
		this.#commands.cleanup();
		await super.cleanup(context);
	}
}

/** What `requireProfile` refuses a profile with: the daemon has no profiles, or the id is empty. */
const PROFILE_REFUSALS = new Set(["not_supported", "EINVAL"]);

const MAX_TIMEOUT_MS = 2_147_483_647;
const MAX_TIMEOUT_SECONDS = MAX_TIMEOUT_MS / 1000;

/** The commands one environment runs through a daemon, with `ExecutionEnv`'s `exec` and `cleanup` rules. */
export class DaemonCommands {
	readonly #connection: Connection;
	readonly #shellPath: string | undefined;
	readonly #profile: string | undefined;
	readonly #shellEnv: Readonly<Record<string, string | undefined>> | undefined;
	/** Running commands by request id, with their session, for `cleanup()`. */
	readonly #running = new Map<number, number>();

	constructor(connection: Connection, options: DaemonCommandsOptions) {
		this.#connection = connection;
		this.#shellPath = options.shellPath;
		this.#profile = options.profile;
		this.#shellEnv = options.shellEnv;
	}

	/** `ExecutionEnv.exec` in the daemon, in the folder `cwd` resolves (within the timeout). */
	async exec(
		command: string | readonly string[],
		options: ShellExecOptions | undefined,
		cwd: CommandCwd,
		context: Context,
	): Promise<Result<ShellExecResult, ExecutionError>> {
		const signal = context.abortSignal;
		if (signal?.aborted) return err(new ExecutionError("aborted", "aborted"));
		const timeout = options?.timeout;
		if (timeout !== undefined) {
			if (!Number.isFinite(timeout) || timeout <= 0) {
				return err(new ExecutionError("timeout", "Invalid timeout: must be a finite number of seconds"));
			}
			if (timeout * 1000 > MAX_TIMEOUT_MS) {
				return err(new ExecutionError("timeout", `Invalid timeout: maximum is ${MAX_TIMEOUT_SECONDS} seconds`));
			}
		}
		const inheritEnv = options?.inheritEnv ?? true;
		const env: Record<string, string> = {};
		for (const [key, value] of Object.entries(
			inheritEnv ? { ...this.#shellEnv, ...options?.env } : { ...options?.env },
		)) {
			if (value !== undefined) env[key.toWellFormed()] = value;
		}
		let callbackError: ExecutionError | undefined;
		let timedOut = false;
		let settled = false;
		let running: number | undefined;
		const controller = new AbortController();
		const onAbort = () => controller.abort();
		signal?.addEventListener("abort", onAbort, { once: true });
		// The daemon enforces the timeout once it runs the command. This timer also covers starting the connection and a
		// daemon that stopped answering (a rebooting host), so the call ends on time whatever the daemon does.
		const timer =
			timeout === undefined
				? undefined
				: setTimeout(() => {
						if (controller.signal.aborted) return;
						timedOut = true;
						controller.abort();
					}, timeout * 1000);
		const stopped = () =>
			timedOut ? new ExecutionError("timeout", `timeout:${timeout}`) : new ExecutionError("aborted", "aborted");
		try {
			let folder: string;
			try {
				folder = await cwd(controller.signal);
			} catch (error) {
				if (controller.signal.aborted) return err(stopped());
				return err(new ExecutionError("unknown", error instanceof Error ? error.message : String(error)));
			}
			if (controller.signal.aborted) return err(stopped());
			const profile = typeof command === "string" ? this.#profile : undefined;
			// An older daemon would ignore the profile and run the command in its default shell.
			if (profile !== undefined) {
				try {
					await requireProfile(this.#connection, profile, controller.signal);
				} catch (error) {
					if (controller.signal.aborted) return err(stopped());
					// A daemon without profiles or an empty id: no such shell. Anything else (a stop, a lost connection) is the
					// command's failure, as without a profile.
					if (!(error instanceof RemoteError) || !PROFILE_REFUSALS.has(error.code)) throw error;
					return err(new ExecutionError("shell_unavailable", error.message));
				}
			}
			const { json } = await this.#connection.request(
				"exec",
				{
					...(typeof command === "string" ? { command } : { argv: [...command] }),
					cwd: folder,
					env,
					inheritEnv,
					...(profile === undefined ? {} : { profile }),
					...(this.#shellPath === undefined || profile !== undefined ? {} : { shellPath: this.#shellPath }),
					...(timeout === undefined ? {} : { timeoutMs: timeout * 1000 }),
					...(options?.spill === undefined ? {} : { spill: options.spill }),
					...(options?.window === undefined ? {} : { window: options.window }),
				},
				{
					signal: controller.signal,
					onStart: (requestId, session) => {
						running = requestId;
						this.#running.set(requestId, session);
					},
					onEvent: (event, payload) => {
						if (settled || callbackError !== undefined || event.kind !== "output") return;
						const text = Buffer.from(payload.buffer, payload.byteOffset, payload.length).toString("utf8");
						if (text === "" || options?.onOutput === undefined) return;
						const info: ShellOutputInfo = { stream: event.stream === "stderr" ? "stderr" : "stdout" };
						if (event.skipped !== undefined) info.skipped = event.skipped as ShellOutputSkip;
						try {
							options.onOutput(text, context, info);
						} catch (error) {
							const cause = error instanceof Error ? error : new Error(String(error));
							callbackError = new ExecutionError("callback_error", cause.message, cause);
							controller.abort();
						}
					},
				},
			);
			if (callbackError) return err(callbackError);
			return ok({
				exitCode: json.exitCode as number,
				...(typeof json.spillPath === "string" ? { spillPath: json.spillPath } : {}),
			});
		} catch (error) {
			if (callbackError) return err(callbackError);
			if (!(error instanceof RemoteError)) {
				return err(new ExecutionError("unknown", error instanceof Error ? error.message : String(error)));
			}
			const failure =
				error.code === "timeout"
					? new ExecutionError("timeout", `timeout:${timeout}`)
					: error.code === "aborted"
						? stopped()
						: error.code === "shell_unavailable" || error.code === "spawn_error"
							? new ExecutionError(error.code, error.message)
							: new ExecutionError("unknown", error.message);
			if (typeof error.fields.spillPath === "string") failure.spillPath = error.fields.spillPath;
			return err(failure);
		} finally {
			settled = true;
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			if (running !== undefined) this.#running.delete(running);
		}
	}

	/** Kills the running commands without aborting them, so they settle with their killed status, as Node's do. */
	cleanup(): void {
		for (const [id, session] of this.#running) this.#connection.kill(id, session);
		this.#running.clear();
	}
}
