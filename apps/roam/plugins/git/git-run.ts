// Git on a machine, as reviews run it: the program itself (no shell), in a repository whose configuration is untrusted.
// No optional locks (the agent's own git never waits on a review), no prompts, no pager, no system configuration, no
// fsmonitor, literal pathspecs, and every clean, smudge and process filter the configuration names turned off, so
// reading a diff runs no program of the repository's choosing. Stdout is kept to a bound: past it the command is
// stopped and its output answered cut.

import { type Context, invalid, withCancel } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

/** What a git command answered: its exit code, its stdout (cut at the bound: `cut`), its stderr's start. */
export type GitOutput = {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly cut: boolean;
};

/** How long a review's git command may run, in seconds (the unit of `exec`'s `timeout`). */
const GIT_TIMEOUT_SECONDS = 15;

/** The stderr a failure's words keep. */
const STDERR_MAX = 4 * 1024;

/** The environment every command runs with: nothing waits on a person, nothing reads the system's configuration. */
const GIT_ENV: Record<string, string> = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};

/** A repository's git: its commands run in `cwd`, each with the filter overrides read once for it. */
export class Git {
	readonly #env: ExecutionEnv;
	readonly #cwd: string;
	#filters: Promise<readonly string[]> | undefined;

	constructor(env: ExecutionEnv, cwd: string) {
		this.#env = env;
		this.#cwd = cwd;
	}

	/** Runs `git <args>` hardened, its stdout kept to `limit` characters. */
	async run(args: readonly string[], limit: number, context: Context): Promise<GitOutput> {
		const filters = await this.#filterOverrides(context);
		return this.#capture(["git", ...HARDENED, ...filters, ...args], limit, context);
	}

	/** As `run`, refused in the command's words unless it exits 0. */
	async must(args: readonly string[], limit: number, context: Context): Promise<GitOutput> {
		const out = await this.run(args, limit, context);
		if (out.exitCode !== 0) throw failed(args, out.stderr);
		return out;
	}

	/**
	 * The overrides that turn off every filter driver the configuration names: a clean or process filter runs on a
	 * stat-dirty file during status and diff. Read once per repository object (one call's lifetime).
	 */
	#filterOverrides(context: Context): Promise<readonly string[]> {
		this.#filters ??= this.#capture(
			["git", ...HARDENED, "config", "--name-only", "--get-regexp", "^filter\\."],
			64 * 1024,
			context,
		).then((out) => {
			const drivers = new Set<string>();
			for (const line of out.stdout.split("\n")) {
				const name = /^filter\.(.+)\.[^.]+$/.exec(line.trim())?.[1];
				if (name !== undefined) drivers.add(name);
			}
			return [...drivers].flatMap((name) => [
				"-c",
				`filter.${name}.clean=`,
				"-c",
				`filter.${name}.smudge=`,
				"-c",
				`filter.${name}.process=`,
				"-c",
				`filter.${name}.required=false`,
			]);
		});
		return this.#filters;
	}

	async #capture(argv: readonly string[], limit: number, context: Context): Promise<GitOutput> {
		const run = withCancel(context);
		let stdout = "";
		let stderr = "";
		let cut = false;
		const result = await this.#env.exec(
			argv,
			{
				cwd: this.#cwd,
				timeout: GIT_TIMEOUT_SECONDS,
				env: GIT_ENV,
				onOutput: (text, _context, info) => {
					if (info.stream === "stderr") {
						if (stderr.length < STDERR_MAX) stderr += text;
						return;
					}
					if (cut) return;
					stdout += text;
					if (stdout.length > limit) {
						stdout = stdout.slice(0, limit);
						cut = true;
						run.cancel(new Error("git: output bound reached"));
					}
				},
			},
			run.context,
		);
		if (result.ok) return { exitCode: result.value.exitCode, stdout, stderr: stderr.slice(0, STDERR_MAX), cut };
		if (cut) return { exitCode: 0, stdout, stderr: "", cut };
		context.abortSignal?.throwIfAborted();
		const words =
			result.error.code === "timeout"
				? "it took too long"
				: result.error.code === "spawn_error"
					? "git is not installed on this machine"
					: result.error.message;
		throw invalid("args", `git: ${words}`, { message: messages.message("failed", words) });
	}
}

/** The options every command runs with (see the file's head). */
const HARDENED = [
	"--no-optional-locks",
	"--literal-pathspecs",
	"-c",
	"core.fsmonitor=false",
	"-c",
	"core.quotepath=off",
	"-c",
	"core.pager=cat",
	"-c",
	"diff.external=",
	"-c",
	"diff.noprefix=false",
	"-c",
	"diff.mnemonicprefix=false",
	"-c",
	"color.ui=false",
];

/** The refusal of a command that failed: its first line of stderr. */
function failed(args: readonly string[], stderr: string) {
	const words = stderr.trim().split("\n")[0] ?? "";
	return invalid("args", `git ${args[0] ?? ""}: ${words}`, { message: messages.message("failed", words) });
}
