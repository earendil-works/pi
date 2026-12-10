// A stand-in for the server's own environment in the login import's tests: the login import reads `process.env` and
// the home it names, so a test sets the variables it needs (a home in a temporary folder, its keys) with every
// provider key of the developer's own environment set aside, and puts all of it back after.

import { BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { findEnvKeys } from "@earendil-works/p4/v1/server";

/**
 * Sets `variables` in `process.env`, every provider key pi-ai knows and `PI_CODING_AGENT_DIR` cleared first; answers
 * the function that puts back what was there.
 */
export function standIn(variables: Readonly<Record<string, string>>): () => void {
	const names = new Set([
		"PI_CODING_AGENT_DIR",
		...BUILT_IN_PROVIDERS.flatMap(({ providerType }) => findEnvKeys(providerType) ?? []),
		...Object.keys(variables),
	]);
	const before = new Map([...names].map((name) => [name, process.env[name]]));
	for (const name of names) delete process.env[name];
	Object.assign(process.env, variables);
	return () => {
		for (const [name, value] of before) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	};
}
