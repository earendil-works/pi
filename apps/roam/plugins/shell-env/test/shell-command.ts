// A stand-in shell's side of the read's command (`returnCommand` in `login-shell-env.ts`) for the shell environment
// plugin's tests: given the variables a stand-in shell holds, it does what a real shell running the command does:
// writes each asked variable that is set to its file, as `printenv` prints it, then the file saying the command ran.

import { writeFile } from "node:fs/promises";

/** Runs command `command` as a shell holding `variables` would: each `printenv` to its file, then `done`. */
export async function runCommand(command: string, variables: Readonly<Record<string, string>>): Promise<void> {
	for (const part of command.split("; ")) {
		const asked = /^command printenv (\w+) > '([^']+)' \|\| rm -f '[^']+'$/.exec(part);
		if (asked?.[1] !== undefined && asked[2] !== undefined) {
			const value = variables[asked[1]];
			if (value !== undefined) await writeFile(asked[2], `${value}\n`);
			continue;
		}
		const done = /^printf '' > '([^']+)'$/.exec(part);
		if (done?.[1] !== undefined) await writeFile(done[1], "");
	}
}
