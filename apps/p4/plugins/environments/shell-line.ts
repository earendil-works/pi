// The prompt's line about the shell a machine's commands run in: its terminal profile's name and language, read by the
// agent at each request with the machine's line (`worker.ts`, the section `machine`).

import type { TerminalProfile } from "./contract.ts";

/** How the prompt names a profile's language, by its pi-env name; another is named as it is. */
const LANGUAGES: Readonly<Record<string, string>> = {
	sh: "POSIX sh",
	pwsh: "PowerShell 7",
	powershell: "Windows PowerShell 5.1 (no && or ||)",
	cmd: "cmd.exe syntax, one command line (join commands with & or &&, never line breaks)",
	nu: "Nushell",
};

/**
 * What the agent reads about the shell its commands run in. The coding tool that runs them keeps its name, `bash`, on
 * every machine: the line says what its commands are written in.
 */
export function shellLine(profile: TerminalProfile): string {
	const language = LANGUAGES[profile.language] ?? profile.language;
	return `The bash tool runs commands in ${profile.name}: write them in ${language}.`;
}
