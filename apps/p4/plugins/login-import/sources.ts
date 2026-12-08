// Reading a machine's logins (`readMachine`): through its connection's environment (`ExecutionEnv`, the same on this
// device and over SSH), its login shell's environment variables, asked once (a desktop app's server has none of the
// shell's), and pi 1.0's API keys in its `auth.json` (in `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`). Each provider's
// key is what pi takes from that environment (pi-ai's variable names per provider, `findEnvKeys`); every other
// variable is dropped as soon as it is read. Nothing is logged: a shell or file that can't be read gives no candidates,
// never an error with its content.
// POSIX machines only (macOS, Linux): the read runs `/bin/sh`, the login shell and `env -0`. A Windows machine has
// neither, so it gives nothing until a Windows machine kind brings one: its user and system variables (PowerShell's
// `[Environment]::GetEnvironmentVariables`) and `%USERPROFILE%\.pi\agent\auth.json`.

import type { Context, ProviderTypeId, ThingId } from "@earendil-works/p4/v1";
import { type ExecutionEnv, findEnvKeys } from "@earendil-works/p4/v1/server";
import type { Candidate } from "./found.ts";

/** How long the login shell may take to print its environment (a profile may be slow, or wait for input). */
const SHELL_MS = 10_000;

/**
 * The credentials of the providers `providerTypes` on machine `machine` (its connection's `env`): its environment's
 * keys first, then `auth.json`'s entries.
 */
export async function readMachine(
	env: ExecutionEnv,
	machine: ThingId,
	providerTypes: readonly ProviderTypeId[],
	context: Context,
): Promise<Candidate[]> {
	const variables = await shellEnvironment(env, context);
	const found: Candidate[] = [];
	for (const providerType of providerTypes) {
		// pi-ai's variables of the provider that hold a value: its lookup also reads this server's own environment, so
		// only those the login shell has count, read from the shell's variables alone.
		const names = findEnvKeys(providerType, variables)?.filter((name) => variables[name] !== undefined) ?? [];
		// pi's rule: Anthropic's ANTHROPIC_AUTH_TOKEN is a proxy's bearer, never an API key.
		const variable = names.find((name) => !(providerType === "anthropic" && name === "ANTHROPIC_AUTH_TOKEN"));
		const key = variable === undefined ? undefined : variables[variable];
		if (variable === undefined || key === undefined || key === "") continue;
		found.push({ providerType, source: { kind: "env", machine, variable }, key });
	}
	const home = agentDir(variables);
	if (home !== undefined) found.push(...(await piLogins(env, machine, `${home}/auth.json`, providerTypes, context)));
	return found;
}

/**
 * Pi's agent directory as the shell's `variables` name it, by pi's rule (`getAgentDir`): `$PI_CODING_AGENT_DIR` when
 * set and not empty, a leading `~` its `$HOME`; else `~/.pi/agent`. Unknown without a `$HOME` to place it.
 */
function agentDir(variables: Record<string, string>): string | undefined {
	const set = variables.PI_CODING_AGENT_DIR;
	const home = variables.HOME;
	if (set === undefined || set === "") return home === undefined ? undefined : `${home}/.pi/agent`;
	if (set === "~" || set.startsWith("~/")) return home === undefined ? undefined : `${home}${set.slice(1)}`;
	return set;
}

/** Starts the user's login shell, interactive, with no input, running the script it gets as `$0`. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: shell syntax, expanded by `sh`, not a JavaScript template.
const LOGIN_SHELL = 'exec "${SHELL:-/bin/sh}" -l -i -c "$0" </dev/null';

/** The markers around the environment in the shell's output: an interactive shell may print before and after it. */
const START = "\u001eP4ENV\u001e";
const END = "\u001eP4END\u001e";

/**
 * The environment of the login shell of `env`'s user, run once as an interactive login shell (`.zprofile`, `.zshrc`,
 * `.bash_profile` read), with no input and a timeout; empty when it can't be read.
 */
async function shellEnvironment(env: ExecutionEnv, context: Context): Promise<Record<string, string>> {
	let out = "";
	// argv, no shell parsing: `sh` starts the user's shell, which runs the script passed as its `$0`.
	const script = `printf '${START}'; env -0; printf '${END}'`;
	const ran = await env.exec(
		["/bin/sh", "-c", LOGIN_SHELL, script],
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
 * pi 1.0's API keys in `auth.json` at `path` on `env`'s machine, for the providers `providerTypes`. Its subscriptions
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
