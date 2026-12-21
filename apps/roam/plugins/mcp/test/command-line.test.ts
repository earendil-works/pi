// A stdio server's command line: split at spaces, quotes and backslashes read as a shell reads them, an open quote or
// a trailing backslash refused; written back so it reads back the same.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCommandLine, parseCommandLine } from "../command-line.ts";

describe("a command line", () => {
	it("splits at spaces, a quoted word taken whole", () => {
		assert.deepEqual(parseCommandLine("  npx -y @acme/files   /tmp "), {
			command: "npx",
			args: ["-y", "@acme/files", "/tmp"],
		});
		assert.deepEqual(parseCommandLine(`run 'a b' "c \\"d\\" \\\\" e\\ f ''`), {
			command: "run",
			args: ["a b", 'c "d" \\', "e f", ""],
		});
		assert.deepEqual(parseCommandLine("a'b'\"c\""), { command: "abc", args: [] });
	});

	it("refuses no word, an open quote and a trailing backslash", () => {
		for (const line of ["", "   ", "run 'open", 'run "open', "run \\"])
			assert.equal(parseCommandLine(line), undefined, line);
	});

	it("is written back so it reads back the same", () => {
		const words = {
			command: "/opt/my tools/server",
			args: ["--name", "it's", "", 'say "hi"', "back\\slash", "plain"],
		};
		const line = formatCommandLine(words);
		assert.equal(line, `'/opt/my tools/server' --name 'it'"'"'s' '' 'say "hi"' 'back\\slash' plain`);
		assert.deepEqual(parseCommandLine(line), words);
	});
});
