// The commands plugin sources run (`src/plugin-sources/commands.ts`): a failure told in Pi Roam's words with the output
// kept for the log only (its end, bounded in bytes; terminal controls stripped), the deadline and the output bound
// killing the command, an abort rejecting with the context's reason; npm found in the running Node's distribution.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, withCancel } from "@earendil-works/pi-roam/v1";
import { CommandFailed, nodeNpm, npmReason, runCommand, shown } from "../../src/plugin-sources/commands.ts";

/** Runs a Node script within `timeoutMs` and `maxBytes`. */
function node(script: string, timeoutMs = 30_000, maxBytes = 1024 * 1024, context = BACKGROUND_CONTEXT) {
	return runCommand(
		process.execPath,
		["-e", script],
		"the step",
		{ cwd: process.cwd(), timeoutMs, maxBytes },
		context,
	);
}

/** The `CommandFailed` `promise` rejects with, failing the test otherwise. */
async function failure(promise: Promise<unknown>): Promise<CommandFailed> {
	const error = await promise.then(
		() => assert.fail("it succeeded"),
		(caught: unknown) => caught,
	);
	assert.ok(error instanceof CommandFailed, String(error));
	return error;
}

// The Game lab's first use of requiresFrom (ERNDL-2015): the person read only that installing failed.
describe("npmReason", () => {
	/** What Chord's install fails with: each of `lines` an error line of npm's, then its last one. */
	const printed = (...lines: readonly string[]) => {
		const last = "A complete log of this run can be found in: /home/ana/.npm/_logs/1.log";
		return `plugin "x": node install failed (exit 1): npm warn deprecated x\n${[...lines, last].map((line) => `npm error ${line}`).join("\n")}`;
	};

	it("is npm's first telling lines: no code, command, log or credential", () => {
		const cases: [readonly string[], string][] = [
			[
				[
					"code E404",
					"404 Not Found - GET https://registry.npmjs.org/none - Not found",
					"404",
					"404  The requested resource 'none@^1' could not be found or you do not have permission to access it.",
					"404 Note that you can also install from a",
				],
				"Not Found - GET https://registry.npmjs.org/none - Not found; The requested resource 'none@^1' could not be found or you do not have permission to access it",
			],
			[
				["code ETARGET", "notarget No matching version found for semver@^999.", "notarget In most cases you or"],
				"No matching version found for semver@^999",
			],
			[
				[
					"code 128",
					"An unknown git error occurred",
					"command git ls-remote https://ann:tok@git.test/x.git",
					"fatal: unable to access 'https://ann:tok@git.test/x.git/': Connection refused",
				],
				"An unknown git error occurred; fatal: unable to access 'https://git.test/x.git/': Connection refused",
			],
			[
				[
					"code ERESOLVE",
					"ERESOLVE unable to resolve dependency tree",
					"",
					"While resolving: a@1.0.0",
					"Found: react@19.0.0",
					"node_modules/react",
					'  react@"19.0.0" from the root project',
					"Could not resolve dependency:",
					'peer react@"^18.0.0" from react-dom@18.0.0',
				],
				'unable to resolve dependency tree; Found: react@19.0.0; Could not resolve dependency: peer react@"^18.0.0" from react-dom@18.0.0',
			],
		];
		for (const [lines, reason] of cases) assert.equal(npmReason(printed(...lines)), reason);
	});

	it("is none where npm said none, and is cut at its bound", () => {
		assert.equal(npmReason("Killed"), undefined);
		assert.equal(npmReason(printed("code EX", "y".repeat(900)))?.length, 400);
	});
});

describe("runCommand", () => {
	it("answers what the command printed", async () => {
		assert.equal(await node("process.stdout.write('hello')"), "hello");
	});

	it("tells a failure in Pi Roam's words; the output, controls stripped, is for the log", async () => {
		const error = await failure(node("process.stderr.write('\\u001b[31mE404\\u001b[0m not found'); process.exit(1)"));
		assert.equal(error.message, "the step failed (exit 1)");
		assert.equal(error.output, "E404 not found");
	});

	it("kills a command past its deadline or its output bound", async () => {
		assert.equal(
			(await failure(node("setTimeout(() => {}, 60_000)", 200))).message,
			"the step took longer than 0.2 s",
		);
		assert.equal(
			(await failure(node("process.stdout.write('x'.repeat(4096)); setTimeout(() => {}, 60_000)", 30_000, 1024)))
				.message,
			"the step printed more than 1024 bytes",
		);
	});

	it("rejects with the context's reason when aborted", async () => {
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		const running = node("setTimeout(() => {}, 60_000)", 30_000, 1024, context);
		cancel(new Error("stop"));
		await assert.rejects(running, { message: "stop" });
	});

	it("tells a command that can't start", async () => {
		const error = await failure(
			runCommand(
				"no-such-command-p4",
				[],
				"the step",
				{ cwd: process.cwd(), timeoutMs: 1000, maxBytes: 1 },
				BACKGROUND_CONTEXT,
			),
		);
		assert.equal(error.message, "the step could not start (is no-such-command-p4 installed?)");
	});

	it("keeps at most 64 KiB of its output's end, counted in bytes, each character whole", async () => {
		// 65,000 two-byte characters: 130,000 bytes printed.
		const error = await failure(node("process.stderr.write('é'.repeat(65000)); process.exitCode = 1"));
		assert.ok(Buffer.byteLength(error.output) <= 64 * 1024, `${Buffer.byteLength(error.output)} bytes kept`);
		assert.match(error.output, /^é+$/);
	});
});

describe("shown", () => {
	it("strips escape sequences and control characters, keeping newlines and tabs", () => {
		assert.equal(shown("a\u001b[1;31mb\u001b[0m\tc\nd\u0007e\u0000"), "ab\tc\nde");
	});
});

describe("nodeNpm", () => {
	it("finds only the bundled npm in Unix, Windows and Homebrew layouts", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-node-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		for (const [executable, prefix] of [
			["unix/bin/node", "unix/lib"],
			["windows/node.exe", "windows"],
			["piece/bin/node.exe", "piece/lib"],
			["brew/bin/node", "brew/libexec/lib"],
		] as const) {
			const node = join(root, executable);
			assert.equal(nodeNpm(node), undefined);
			const cli = join(root, prefix, "node_modules", "npm", "bin", "npm-cli.js");
			await mkdir(dirname(cli), { recursive: true });
			await writeFile(cli, "");
			assert.deepEqual(nodeNpm(node), [node, cli]);
		}
	});

	it("ignores a sibling libexec for Windows and other layouts without bin/node", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-node-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const cli = join(root, "libexec", "lib", "node_modules", "npm", "bin", "npm-cli.js");
		await mkdir(dirname(cli), { recursive: true });
		await writeFile(cli, "");
		assert.equal(nodeNpm(join(root, "nodejs", "node.exe")), undefined);
		assert.equal(nodeNpm(join(root, "bin", "node.exe")), undefined);
		assert.equal(nodeNpm(join(root, "nodejs", "node")), undefined);
	});

	it("finds npm in the running Node's distribution", () => {
		const npm = nodeNpm();
		assert.ok(npm !== undefined);
		assert.equal(npm[0], process.execPath);
		assert.ok(existsSync(npm[1] ?? ""));
	});
});
