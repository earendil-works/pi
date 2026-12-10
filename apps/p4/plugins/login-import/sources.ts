// Reading the logins of the machine the server runs on (`readLogins`): the API keys in its own environment
// (`process.env`), each provider's key as pi takes it (pi-ai's variable names per provider, `findEnvKeys`), and pi's
// logins in its `auth.json` (in `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`, as pi finds it): API keys and
// subscriptions. Every other variable is never read. Nothing is logged: a file that can't be read gives no
// candidates, never an error with its content.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import type { JsonValue } from "@earendil-works/p4/v1";
import type { ProviderTypeId } from "@earendil-works/p4/v1/providers";
import { findEnvKeys } from "@earendil-works/p4/v1/server";
import type { Candidate } from "./found.ts";

/** The credentials of the providers `providerTypes` on the server's machine: its environment's first, then pi's. */
export async function readLogins(providerTypes: readonly ProviderTypeId[]): Promise<Candidate[]> {
	const found: Candidate[] = [];
	for (const providerType of providerTypes) {
		// pi's rule: Anthropic's ANTHROPIC_AUTH_TOKEN is a proxy's bearer, never an API key.
		const variable = findEnvKeys(providerType)?.find(
			(name) => !(providerType === "anthropic" && name === "ANTHROPIC_AUTH_TOKEN"),
		);
		const key = variable === undefined ? undefined : process.env[variable];
		if (variable === undefined || key === undefined || key === "") continue;
		// The credential as pi-ai stores an API key.
		const credential = { type: "api_key", key };
		found.push({ providerType, method: "api_key", source: { kind: "env", variable }, secret: key, credential });
	}
	found.push(...(await piLogins(join(agentDir(), "auth.json"), providerTypes)));
	return found;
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
 * pi's logins in `auth.json` at `path`, for the providers `providerTypes`: its API keys, and its subscriptions (OAuth
 * tokens, whole, as pi stores them; told apart by their refresh token). An entry naming only environment variables
 * holds no key: left out. A file that is missing or not pi's shape gives none.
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
		if (value.type === "api_key" && typeof value.key === "string" && value.key !== "") {
			const credential = { type: "api_key", key: value.key };
			found.push({ providerType, method: "api_key", source: { kind: "pi" }, secret: value.key, credential });
		} else if (
			value.type === "oauth" &&
			typeof value.refresh === "string" &&
			typeof value.access === "string" &&
			typeof value.expires === "number"
		) {
			// Parsed from JSON: the entry is a JSON value already.
			const credential = value as JsonValue;
			found.push({ providerType, method: "oauth", source: { kind: "pi" }, secret: value.refresh, credential });
		}
	}
	return found;
}
