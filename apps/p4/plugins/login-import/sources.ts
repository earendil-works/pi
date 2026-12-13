// Reading the logins of the machine the server runs on (`readLogins`): each provider's API key in an environment
// variable, pi-ai's names per provider as pi takes them (`apiKeyVariables`), from the login shell there (the shell
// environment plugin's read: what a terminal the owner opens has, so a Pi started as an app finds them too), then
// from the server's own `process.env`; and pi's API keys in its `auth.json` (in `$PI_CODING_AGENT_DIR`, else
// `~/.pi/agent`, as pi finds it). Each is pi-ai's API key; where it was says what its login is: one from the login
// shell's variable follows it there; one from the server's own environment is a copy (the login shell is started with
// a minimal environment, so it never sees what was exported where Pi started, and following would hand the login the
// shell's value, another key, or none); one from `auth.json` is a copy. Only API keys are read: a subscription in
// `auth.json` is left where it is. Every other variable is never kept. Nothing is logged: a shell or a file that can't
// be read gives no candidates, never an error with its content.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import type { ProviderTypeId } from "@earendil-works/p4/v1/providers";
import { apiKeyVariables } from "./env-variables.ts";
import type { Candidate } from "./found.ts";

/** Reads `names` in the login shell: the values of those set, by name. */
export type ReadShell = (names: string[]) => Promise<Readonly<Record<string, string>>>;

/**
 * The API keys of the providers `providerTypes` on the server's machine: the login shell's (read with `readShell`),
 * the server's own environment's, then pi's.
 */
export async function readLogins(providerTypes: readonly ProviderTypeId[], readShell: ReadShell): Promise<Candidate[]> {
	const variables = new Map(providerTypes.map((providerType) => [providerType, apiKeyVariables(providerType)]));
	const shell = await loginShellValues([...new Set([...variables.values()].flat())], readShell);
	const found: Candidate[] = [];
	for (const [values, kind] of [
		[shell, "shell"],
		[process.env, "server"],
	] as const) {
		for (const [providerType, names] of variables) {
			const variable = names.find((name) => Object.hasOwn(values, name) && values[name] !== "");
			const key = variable === undefined ? undefined : values[variable];
			if (variable === undefined || key === undefined) continue;
			const credential = { type: "api_key", key };
			found.push({ providerType, source: { kind, variable }, secret: key, credential });
		}
	}
	found.push(...(await piLogins(join(agentDir(), "auth.json"), providerTypes)));
	return found;
}

/** The values of `names` in the login shell; none when it can't be read. */
async function loginShellValues(
	names: string[],
	readShell: ReadShell,
): Promise<Readonly<Record<string, string | undefined>>> {
	try {
		return await readShell(names);
	} catch {
		return {};
	}
}

/**
 * Pi's agent directory by pi's rule (`getAgentDir`): `$PI_CODING_AGENT_DIR` when set and not empty, a leading `~` the
 * home; else `~/.pi/agent`.
 */
function agentDir(): string {
	const set = process.env.PI_CODING_AGENT_DIR;
	if (set === undefined || set === "") return join(homedir(), ".pi", "agent");
	if (set === "~" || set.startsWith("~/") || set.startsWith(`~${sep}`)) return join(homedir(), set.slice(1));
	return set;
}

/**
 * pi's API keys in `auth.json` at `path`, for the providers `providerTypes`, as pi-ai's credentials. An entry naming
 * only environment variables holds no key, and one that is no API key (a subscription) is not read: both left out. A
 * file that is missing or not pi's shape gives none.
 */
async function piLogins(path: string, providerTypes: readonly ProviderTypeId[]): Promise<Candidate[]> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(await readFile(path, "utf8"));
	} catch {
		return [];
	}
	// A trust boundary: a file people and pi write.
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
	const found: Candidate[] = [];
	for (const [name, entry] of Object.entries(parsed)) {
		// The file's provider names are text: only one of p4's own (branded) ids counts.
		const providerType = providerTypes.find((known) => known === name);
		if (providerType === undefined || typeof entry !== "object" || entry === null) continue;
		const value = entry as Record<string, unknown>;
		if (value.type !== "api_key" || typeof value.key !== "string" || value.key === "") continue;
		const credential = { type: "api_key", key: value.key };
		found.push({ providerType, source: { kind: "pi" }, secret: value.key, credential });
	}
	return found;
}
