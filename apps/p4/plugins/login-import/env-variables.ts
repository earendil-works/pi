// The environment variables a provider's API key is read from: pi-ai's names per provider (`findEnvKeys`), as pi takes
// them. The login import looks for each, in the login shell and in the server's own environment.

import { findEnvKeys, type ProviderEnv } from "@earendil-works/p4/v1/server";

/**
 * pi-ai's environment variables holding provider `providerType`'s API key, in pi-ai's order; none for a provider whose
 * key has no variable. Anthropic's `ANTHROPIC_AUTH_TOKEN` is left out: pi sends it as a proxy's bearer, never as an API
 * key.
 */
export function apiKeyVariables(providerType: string): readonly string[] {
	const names = findEnvKeys(providerType, EVERY_NAME) ?? [];
	return providerType === "anthropic" ? names.filter((name) => name !== "ANTHROPIC_AUTH_TOKEN") : names;
}

/**
 * An environment where every variable is set: pi-ai exports its names only through `findEnvKeys`, which keeps the names
 * set in the environment it is given.
 */
const EVERY_NAME: ProviderEnv = new Proxy({}, { get: () => "set" });
