// This device's pi-env agent driven through the local daemon's command line (`AgentCli`): the same binary as `pi-env
// serve`, which keeps one agent per user of the computer (its enrollment in pi-env's data folder, its user service).
// Each command runs as one process with a time limit; its last line of output is JSON, wire input checked here. A
// failed command's error carries the end of what it wrote to stderr (pi-env's own words, no secret: the code goes on
// stdin). The caller runs one command at a time.

import { spawn } from "node:child_process";
import {
	arr,
	bool,
	type Context,
	checkValue,
	nul,
	obj,
	opt,
	type Schema,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";
import { open } from "./radius-api.ts";

/** `pi-env status`'s answer (the fields read here). */
const StatusAnswer = open(
	obj({
		enrolled: bool(),
		serverId: union([str(), nul()]),
		organizationId: union([str(), nul()]),
		principalId: union([str(), nul()]),
		gateway: union([str(), nul()]),
		name: union([str(), nul()]),
		service: union([open(obj({ kind: str(), state: str() })), nul()]),
		relay: union([open(obj({ relay: str(), serverId: opt(str()) })), nul()]),
		managedBy: union([str(), nul()]),
		version: union([str(), nul()]),
	}),
);

/** This device's agent as `pi-env status` reports it (see `StatusAnswer`). */
export type AgentStatus = Static<typeof StatusAnswer>;

/** `pi-env install`'s answer (the fields read here): what the person should know, Linux's lingering among it. */
const InstallAnswer = open(obj({ notes: arr(str()) }));

/** What an install answered (see `InstallAnswer`). */
export type Installed = Static<typeof InstallAnswer>;

/**
 * Who runs the agent's service for this server: the `pi-roam` command, or the app that started the server (its bundle
 * id and display name), which runs it as itself so macOS counts the agent's file access as the app's.
 */
export type DeviceManager =
	| { readonly kind: "command" }
	| { readonly kind: "app"; readonly app: string; readonly name: string };

/** An enrollment: the one-time code, the gateway that issued it, the agent's name at Radius. */
export type AgentEnrollment = { readonly code: string; readonly gateway: string; readonly name: string };

/**
 * What an uninstall does with the agent's registration at Radius: `unregister` (with the agent's own grant; the
 * uninstall fails and removes nothing when the gateway can't be reached), `tryUnregister` (the same, removing the agent
 * anyway when it can't), `keep` (left at Radius: already removed there, or removed by the Pi's own sign-in).
 */
export type Registration = "unregister" | "tryUnregister" | "keep";

/** The local daemon's agent commands. */
export type AgentCli = {
	/** The agent now. */
	status(context: Context): Promise<AgentStatus>;
	/** Enrolls the agent with `enrollment` under this server's manager, installs and starts its service. */
	enroll(enrollment: AgentEnrollment, context: Context): Promise<Installed>;
	/** Makes this server's manager the enrolled agent's, keeping its enrollment. */
	manage(context: Context): Promise<Installed>;
	/** Installs this daemon's binary for the enrolled agent, unless the installed one is as new or newer (pi-env's rule). */
	upgrade(context: Context): Promise<Installed>;
	/** Stops and removes the agent's service and files; its registration as `registration` says. */
	uninstall(registration: Registration, context: Context): Promise<void>;
	/** This daemon's version (`pi-env X.Y.Z`'s `X.Y.Z`). */
	version(context: Context): Promise<string>;
};

/** How long a command that only reads may take. */
const READ_MS = 15_000;

/** How long an install or uninstall may take: it talks to Radius, copies the binary and sets up the service. */
const CHANGE_MS = 180_000;

/** The agent commands of the daemon at `daemon`, for a server of `manager`. */
export function agentCli(daemon: string, manager: DeviceManager): AgentCli {
	const managed = managerArgs(manager);
	return {
		status: async (context) =>
			ofEnrollment(answerOf(StatusAnswer, await run(daemon, ["status"], undefined, READ_MS, context))),
		enroll: async ({ code, gateway, name }, context) => {
			const args = ["install", "--code-stdin", "--gateway", gateway, ...managed, "--name", name];
			return answerOf(InstallAnswer, await run(daemon, args, code, CHANGE_MS, context));
		},
		manage: async (context) =>
			answerOf(
				InstallAnswer,
				await run(daemon, ["install", ...managed, "--take-over"], undefined, CHANGE_MS, context),
			),
		upgrade: async (context) =>
			answerOf(InstallAnswer, await run(daemon, ["install"], undefined, CHANGE_MS, context)),
		uninstall: async (registration, context) => {
			await run(daemon, ["uninstall", ...UNINSTALL_FLAGS[registration]], undefined, CHANGE_MS, context);
		},
		version: async (context) => {
			const out = (await run(daemon, ["--version"], undefined, READ_MS, context)).trim();
			const version = /^pi-env (\S+)$/.exec(out)?.[1];
			if (version === undefined) throw failed(`pi-env --version answered "${out.slice(0, 100)}"`);
			return version;
		},
	};
}

/**
 * `status` without a relay report of another enrollment: the agent writes it, so one of an enrollment replaced since
 * (a revoked grant among them) would pass for the new one's until its agent reports.
 */
function ofEnrollment(status: AgentStatus): AgentStatus {
	const reported = status.relay?.serverId;
	return reported === undefined || reported === status.serverId ? status : { ...status, relay: null };
}

/** After an app's bundle id, its agent service's label: the launch file the app carries is named so. */
const APP_SERVICE = ".pi-env-agent";

/** The flags naming `manager` to `pi-env install`. */
function managerArgs(manager: DeviceManager): readonly string[] {
	const managedBy = ["--managed-by", managedByOf(manager)];
	return manager.kind === "app" ? [...managedBy, "--service-name", `${manager.app}${APP_SERVICE}`] : managedBy;
}

/** The `managedBy` of the `pi-roam` command, and what starts an app's (its bundle id after it). */
export const MANAGED_BY_COMMAND = "pi-roam";
export const MANAGED_BY_APP = "app:";

/** The `managedBy` pi-env records for `manager`. */
export function managedByOf(manager: DeviceManager): string {
	return manager.kind === "app" ? `${MANAGED_BY_APP}${manager.app}` : MANAGED_BY_COMMAND;
}

/** The flags of each way to uninstall. */
const UNINSTALL_FLAGS: Record<Registration, readonly string[]> = {
	unregister: [],
	tryUnregister: ["--force"],
	keep: ["--keep-registration", "--force"],
};

/** Of a stream's output, at most the last this many characters are kept: its last line and the words before it. */
const KEPT = 64 * 1024;

/**
 * Runs `daemon` with `args`, `input` on its stdin, for at most `ms`: its stdout once it exited with 0. Another exit,
 * the time limit or a failed start rejects with the problem; `context`'s abort kills it and rejects with the abort.
 */
function run(
	daemon: string,
	args: readonly string[],
	input: string | undefined,
	ms: number,
	context: Context,
): Promise<string> {
	const timeout = AbortSignal.timeout(ms);
	const signal = context.abortSignal === undefined ? timeout : AbortSignal.any([timeout, context.abortSignal]);
	const command = `pi-env ${args[0] ?? ""}`;
	return new Promise((resolve, reject) => {
		const child = spawn(daemon, args, { stdio: ["pipe", "pipe", "pipe"], signal, windowsHide: true });
		let out = "";
		let err = "";
		child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
			out = (out + chunk).slice(-KEPT);
		});
		child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
			err = (err + chunk).slice(-KEPT);
		});
		child.on("error", (error) => {
			if (context.abortSignal?.aborted === true) reject(error);
			else if (timeout.aborted) reject(failed(`${command} took longer than ${ms / 1000} s`));
			else reject(failed(`${command} could not start: ${error.message}`));
		});
		// After an `error` (killed for the time limit or an abort, or never started) the promise has settled already.
		child.on("close", (code, killed) => {
			if (code === 0) resolve(out);
			else reject(failed(`${command} ended (${code ?? killed}): ${lastLines(err)}`));
		});
		// A command that exits before reading its input closes the pipe: its exit says what went wrong.
		child.stdin.on("error", () => {});
		child.stdin.end(input);
	});
}

/** A command's answer: its last line of `out`, JSON checked against `schema`. */
function answerOf<T>(schema: Schema<T>, out: string): T {
	const line = out.trimEnd().split("\n").at(-1) ?? "";
	let parsed: unknown;
	try {
		parsed = JSON.parse(line);
	} catch {
		throw failed(`unexpected answer, not JSON: "${line.slice(0, 200)}"`);
	}
	const wrong = checkValue(schema, parsed);
	if (wrong !== undefined) throw failed(`unexpected answer: ${wrong}`);
	// Checked against the schema just now.
	return parsed as T;
}

/** The last few lines of `text`, as a failure's details. */
function lastLines(text: string): string {
	return text.trimEnd().split("\n").slice(-5).join("\n");
}

/** A failure of the agent's command line, with `details`. */
function failed(details: string): Error {
	return radiusError(messages.message("deviceFailed"), details);
}
