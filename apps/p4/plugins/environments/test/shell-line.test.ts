// The prompt's line about a machine's shell (`shell-line.ts`). Pins: it names the profile and the language its
// commands are written in, PowerShell's and cmd's by what the model knows them as (5.1 without `&&`), another
// language as the daemon names it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TerminalProfile } from "../contract.ts";
import { shellLine } from "../shell-line.ts";

/** A profile of `language`, named `name`. */
function profile(name: string, language: string): TerminalProfile {
	return { id: name, name, language };
}

describe("the shell line", () => {
	it("names the profile and the language its commands are written in", () => {
		assert.equal(shellLine(profile("bash", "bash")), "The bash tool runs commands in bash: write them in bash.");
		assert.equal(
			shellLine(profile("Windows PowerShell", "powershell")),
			"The bash tool runs commands in Windows PowerShell: write them in Windows PowerShell 5.1 (no && or ||).",
		);
		assert.equal(
			shellLine(profile("Command Prompt", "cmd")),
			"The bash tool runs commands in Command Prompt: write them in cmd.exe syntax, one command line (join commands " +
				"with & or &&, never line breaks).",
		);
		assert.equal(shellLine(profile("xonsh", "xonsh")), "The bash tool runs commands in xonsh: write them in xonsh.");
	});
});
