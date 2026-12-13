// A stand-in for the server's machine in the login import's tests: the login import reads the login shell's
// environment and pi's auth.json in the home, so a test sets the variables it needs (a home in a temporary folder, its
// keys) with every provider key of the developer's own environment set aside, and `/bin/sh` as the login shell: it
// starts with the stand-in's home and no other key (a login shell gets a minimal environment), and that home has only
// the startup files a test writes, so it adds none of the developer's keys; the home is USERPROFILE too, as Windows
// finds it. The tests that read the login shell on a real server run on POSIX only (on Windows it is the machine's
// registry, which no test stands in for there). All of it is put back after.

import { BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { apiKeyVariables } from "../env-variables.ts";

/**
 * Sets `variables` in `process.env`, every provider key pi-ai knows and `PI_CODING_AGENT_DIR` cleared first, `SHELL`
 * `/bin/sh`; answers the function that puts back what was there.
 */
export function standIn(variables: Readonly<Record<string, string>>): () => void {
	const names = new Set([
		"PI_CODING_AGENT_DIR",
		"USERPROFILE",
		"SHELL",
		"ANTHROPIC_AUTH_TOKEN",
		...BUILT_IN_PROVIDERS.flatMap(({ providerType }) => apiKeyVariables(providerType)),
		...Object.keys(variables),
	]);
	const before = new Map([...names].map((name) => [name, process.env[name]]));
	for (const name of names) delete process.env[name];
	// The home on Windows too, where `os.homedir()` reads USERPROFILE (pi's agent folder is found under it).
	const home = variables.HOME === undefined ? {} : { USERPROFILE: variables.HOME };
	Object.assign(process.env, { SHELL: "/bin/sh" }, home, variables);
	return () => {
		for (const [name, value] of before) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	};
}
