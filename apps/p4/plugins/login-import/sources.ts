// Reading a machine's logins (`readMachine`): through its connection's environment (`ExecutionEnv`, the same on this
// device and over SSH), its environment variables as the person's own programs get them, asked once (a desktop app's
// server has none of them), and pi's API keys in its `auth.json` (in `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`, both
// as that machine's variables say). Each provider's key is what pi takes from that environment (pi-ai's variable names
// per provider, `findEnvKeys`); every other variable is dropped as soon as it is read. Nothing is logged: a shell or
// file that can't be read gives no candidates, never an error with its content. By the machine's `platform`: on POSIX
// (macOS, Linux) its login shell (`.zprofile`, `.zshrc`, `.bash_profile` read) prints `env -0`; on Windows, where a
// variable is set in the system's settings and no profile script sets one, PowerShell prints the system's and the
// user's variables (the user's over the system's), its home `%USERPROFILE%`.

import type { Context, ProviderTypeId, ThingId } from "@earendil-works/p4/v1";
import { type ExecutionEnv, findEnvKeys, type MachinePlatform } from "@earendil-works/p4/v1/server";
import type { Candidate } from "./found.ts";

/** How long the machine may take to print its environment (a profile may be slow, or wait for input). */
const SHELL_MS = 10_000;

/**
 * The credentials of the providers `providerTypes` on machine `machine` (its connection's `env`, its operating system
 * `platform`): its environment's keys first, then `auth.json`'s entries.
 */
export async function readMachine(
	env: ExecutionEnv,
	platform: MachinePlatform,
	machine: ThingId,
	providerTypes: readonly ProviderTypeId[],
	context: Context,
): Promise<Candidate[]> {
	const variables = await environment(env, platform, context);
	const found: Candidate[] = [];
	for (const providerType of providerTypes) {
		// pi-ai's variables of the provider that hold a value: its lookup also reads this server's own environment, so
		// only those the machine's environment has count, read from its variables alone.
		const names = findEnvKeys(providerType, variables)?.filter((name) => variables[name] !== undefined) ?? [];
		// pi's rule: Anthropic's ANTHROPIC_AUTH_TOKEN is a proxy's bearer, never an API key.
		const variable = names.find((name) => !(providerType === "anthropic" && name === "ANTHROPIC_AUTH_TOKEN"));
		const key = variable === undefined ? undefined : variables[variable];
		if (variable === undefined || key === undefined || key === "") continue;
		found.push({ providerType, source: { kind: "env", machine, variable }, key });
	}
	const dir = agentDir(variables, platform);
	const path = dir === undefined ? undefined : `${dir}${PATHS[platform].separator}auth.json`;
	if (path !== undefined) found.push(...(await piLogins(env, machine, path, providerTypes, context)));
	return found;
}

/** Each platform's home variable and path separator. */
const PATHS = {
	posix: { home: "HOME", separator: "/" },
	windows: { home: "USERPROFILE", separator: "\\" },
} as const satisfies Record<MachinePlatform, { home: string; separator: string }>;

/**
 * Pi's agent directory as the machine's `variables` name it, by pi's rule (`getAgentDir`): `$PI_CODING_AGENT_DIR` when
 * set and not empty, a leading `~` its home; else `~/.pi/agent`. Unknown without a home to place it.
 */
function agentDir(variables: Record<string, string>, platform: MachinePlatform): string | undefined {
	const set = variables.PI_CODING_AGENT_DIR;
	const home = variables[PATHS[platform].home];
	const { separator } = PATHS[platform];
	if (set === undefined || set === "")
		return home === undefined ? undefined : `${home}${separator}.pi${separator}agent`;
	if (set === "~" || set.startsWith("~/") || (platform === "windows" && set.startsWith("~\\"))) {
		return home === undefined ? undefined : `${home}${set.slice(1)}`;
	}
	return set;
}

/** The markers around the environment in the output: an interactive shell may print before and after it. */
const START = "\u001eP4ENV\u001e";
const END = "\u001eP4END\u001e";

/** Starts the user's login shell, interactive, with no input, running the script it gets as `$0`. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax, expanded by `sh`, not a JavaScript template.
const LOGIN_SHELL = 'exec "${SHELL:-/bin/sh}" -l -i -c "$0" </dev/null';

/**
 * Windows: the system's variables, then the user's over them (PowerShell's table ignores case, as Windows does), and
 * the user's `USERPROFILE` (no setting holds it), each `name=value` ended by a NUL, between the markers.
 */
const WINDOWS_SCRIPT = [
	"$all = @{}",
	"foreach ($scope in 'Machine', 'User') { $set = [Environment]::GetEnvironmentVariables($scope); foreach ($name in $set.Keys) { $all[$name] = $set[$name] } }",
	"$all['USERPROFILE'] = $env:USERPROFILE",
	"$out = [char]30 + 'P4ENV' + [char]30",
	"foreach ($name in $all.Keys) { $out += $name + '=' + $all[$name] + [char]0 }",
	"[Console]::Out.Write($out + [char]30 + 'P4END' + [char]30)",
].join("; ");

/** Each platform's command printing its environment between the markers (argv, no shell parsing of our own). */
const PRINT_ENVIRONMENT = {
	// `sh` starts the user's shell, which runs the script passed as its `$0`.
	posix: ["/bin/sh", "-c", LOGIN_SHELL, `printf '${START}'; env -0; printf '${END}'`],
	// Encoded (UTF-16LE, base64): no quoting of the script through Windows' command line.
	windows: [
		"powershell.exe",
		"-NoProfile",
		"-NonInteractive",
		"-EncodedCommand",
		Buffer.from(WINDOWS_SCRIPT, "utf16le").toString("base64"),
	],
} as const satisfies Record<MachinePlatform, readonly string[]>;

/**
 * The environment of `env`'s user on a `platform` machine, read once with no input and a timeout; empty when it can't
 * be read.
 */
async function environment(
	env: ExecutionEnv,
	platform: MachinePlatform,
	context: Context,
): Promise<Record<string, string>> {
	let out = "";
	const ran = await env.exec(
		PRINT_ENVIRONMENT[platform],
		{
			timeout: SHELL_MS,
			onOutput: (text, _ctx, info) => {
				if (info.stream === "stdout") out += text;
			},
		},
		context,
	);
	if (!ran.ok) return {};
	const from = out.indexOf(START);
	const to = out.indexOf(END, from);
	if (from < 0 || to < 0) return {};
	const variables: Record<string, string> = {};
	for (const pair of out.slice(from + START.length, to).split("\0")) {
		const equals = pair.indexOf("=");
		if (equals > 0) variables[pair.slice(0, equals)] = pair.slice(equals + 1);
	}
	return variables;
}

/**
 * pi's API keys in `auth.json` at `path` on `env`'s machine, for the providers `providerTypes`. Its subscriptions
 * (OAuth tokens) are left out: a refresh token rotates, so pi 1.0 and p4 sharing one would sign each other out; p4 signs
 * in to a subscription on its own. An entry naming only environment variables holds no key: left out too. A file
 * that is missing or not pi's shape gives none.
 */
async function piLogins(
	env: ExecutionEnv,
	machine: ThingId,
	path: string,
	providerTypes: readonly ProviderTypeId[],
	context: Context,
): Promise<Candidate[]> {
	const read = await env.readTextFile(path, context);
	if (!read.ok) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(read.value);
	} catch {
		return [];
	}
	// A trust boundary: a file people and pi 1.0 write.
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
	const found: Candidate[] = [];
	for (const [name, entry] of Object.entries(parsed)) {
		// The file's provider names are text: only one of p4's own (branded) ids counts.
		const providerType = providerTypes.find((known) => known === name);
		if (providerType === undefined || typeof entry !== "object" || entry === null) continue;
		const value = entry as Record<string, unknown>;
		if (value.type !== "api_key" || typeof value.key !== "string" || value.key === "") continue;
		found.push({ providerType, source: { kind: "pi", machine }, key: value.key });
	}
	return found;
}
