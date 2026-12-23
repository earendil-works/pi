// Component tests from outside (`test/component-tests/`, each run as an author runs one). The verdict is the case's own:
// one that fails is red and one that passes green in every place (first, last, after a hang, a failure or a new page,
// beside one of its title, beside another file's), in order, shuffled and picked by name; what a case leaves (work in the
// test process, storage, files, an error after its last wait) is its failure or gone. The page's assert answers as
// Node's. And how a failure reads: an assertion's difference and its place in the `.tsx`; an error the page reported, and
// a view that crashed; a page that fails to start leaves nothing for the next; a case that hangs says its wait, its place
// and what the page shows. Skipped without `PI_ROAM_BROWSER_TESTS=1`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { chromiumPath } from "../src/api/v1/testing/chromium-path.ts";

/**
 * Runs `file` of `test/component-tests/` in a process of its own with `args`, and `files` for `run.ts`; what it prints.
 * Whatever its servers and bundles kept in the temporary folder is gone at its end: each was closed.
 */
async function run(
	signal: AbortSignal,
	file: string,
	args: readonly string[] = [],
	files: readonly string[] = [],
): Promise<string> {
	const temporary = await mkdtemp(join(tmpdir(), "ct-"));
	const output = await new Promise<string>((resolve) =>
		execFile(
			process.execPath,
			[
				"--conditions=source",
				"--disable-warning=ExperimentalWarning",
				"--import",
				"@earendil-works/pi-roam/v1/testing/register",
				"--test-force-exit",
				"--test-reporter=spec",
				...args,
				"--test",
				join(import.meta.dirname, "component-tests", file),
			],
			{
				env: {
					...process.env,
					NODE_TEST_CONTEXT: undefined,
					TMPDIR: temporary,
					PI_ROAM_CASE_MS: "8000",
					PI_ROAM_KEPT_SERVERS: "log",
					PI_ROAM_COMPONENT_FILES: files.join(" "),
				},
				signal,
			},
			(_error, stdout, stderr) => resolve(stripVTControlCharacters(stdout + stderr)),
		),
	);
	const left = await readdir(temporary);
	await rm(temporary, { recursive: true, force: true });
	assert.deepEqual(left, [], `left in the temporary folder\n${output}`);
	return output;
}

/** The cases a run printed, each with whether it passed, in its order: those of a spec report before its summary. */
function outcomes(output: string): readonly { readonly name: string; readonly passed: boolean }[] {
	const [report] = output.split("failing tests:");
	return [...report!.matchAll(/^\s*([✔✖]) ((?:red|green) .+?)(?: \([\d.]+ms\))?$/gm)].map(([, mark, name]) => ({
		name: name!,
		passed: mark === "✔",
	}));
}

/** How many cases titled `red` or `green` the files' sources have. */
async function titled(...files: readonly string[]): Promise<number> {
	const sources = await Promise.all(
		files.map((file) => readFile(join(import.meta.dirname, "component-tests", file), "utf8")),
	);
	return sources.flatMap((source) => [...source.matchAll(/^\s*it\("(?:red|green) /gm)]).length;
}

/** Each case here runs a process with builds and several servers: about 15 s alone, minutes under a suite's load. */
const BUILDS = { timeout: 600_000 };

describe("a component test's verdict", { skip: BROWSER_SKIP }, () => {
	const FILES = ["must-fail-a.tsx", "must-fail-b.tsx"];
	for (const [how, args, all] of [
		["in order", [], true],
		["in another order", ["--test-randomize", "--test-random-seed=3"], true],
		["in a third order", ["--test-randomize", "--test-random-seed=11"], true],
		["by name", ["--test-name-pattern=red twin|on a new server|after one that hung|has its hooks|last"], false],
	] as const)
		it(
			`is the case's own, wherever it stands: every red one red, every green one green (${how})`,
			BUILDS,
			async (t) => {
				const output = await run(t.signal, "run.ts", args, FILES);
				const ran = outcomes(output);
				assert.deepEqual(
					ran.filter(({ name, passed }) => passed !== name.startsWith("green ")),
					[],
					output,
				);
				if (all) assert.equal(ran.length, await titled(...FILES), output);
				else assert.ok(ran.length >= 12, output);
				assert.doesNotMatch(output, /runs though skipped/);
				if (all) assert.match(output, /in beforeEach of "before": no set-up/);
			},
		);

	for (const [what, file, printed] of [
		[
			"is of that case alone: what one leaves reaches no other",
			"scopes.tsx",
			[
				/left behind: caseServer: the case "green leaves work in the test process" has ended/,
				/server (\d+)[\s\S]*server (?!\1)\d+/,
				/taken (\d+)[\s\S]*next \1\b/,
				/a new server: it gave out a token/,
				/a new server: its case's code was still at work on it/,
			],
		],
		["is no pass where its page answers for another case, or for none", "misreported.tsx", [/the page ran .* for /]],
		["counts a limit from its page being open", "given-up.tsx", [/took over 1000 ms: it hangs in/]],
		[
			"is of a server of its own where its plugin keeps state",
			"stateful.tsx",
			[/a new server: base-probe keeps state/],
		],
		[
			"is of a server of its own where its file asks for one",
			"own-server.tsx",
			[/server (\d+)[\s\S]*a new server: what a first start does[\s\S]*server (?!\1)\d+/],
		],
		[
			"is Node's assert's, in the page itself too",
			"assert-in-page.tsx",
			[/actual: Map \{"a" => undefined\}\s+expected: Map \{"a" => -0\}/],
		],
	] as const)
		it(what, BUILDS, async (t) => {
			const output = await run(t.signal, file);
			const ran = outcomes(output);
			assert.deepEqual(
				ran.filter(({ name, passed }) => passed !== name.startsWith("green ")),
				[],
				output,
			);
			assert.ok(ran.length >= (await titled(file)) && ran.length > 0, output);
			for (const says of printed) assert.match(output, says);
		});

	it("is a failure of the file where it can't be one: once-only hooks, cases side by side", BUILDS, async (t) => {
		assert.match(
			await run(t.signal, "refused-before.tsx"),
			/ℹ pass 0\nℹ fail 1[\s\S]*use beforeEach\(\)\s+at .*refused-before\.tsx:5:/,
		);
		// Also where the names picked leave its report out.
		const picked = await run(t.signal, "refused-before.tsx", ["--test-name-pattern=none of these"]);
		assert.match(picked, /did not load: Error: before\(\)[\s\S]*ℹ pass 0\nℹ fail 1/);
		assert.match(
			await run(t.signal, "refused-concurrent.tsx"),
			/ℹ pass 0\nℹ fail 1[\s\S]*one at a time: no concurrency/,
		);
	});
});

describe("a component test's failures", { skip: BROWSER_SKIP }, () => {
	it("say what failed and where, and reach no other case", async (t) => {
		const output = await run(t.signal, "failures.tsx");
		const [report, failures] = output.split("failing tests:") as [string, string];
		for (const passed of [
			"finds nothing of the case that failed to start",
			"runs after one that hung",
			"leaves a row nothing takes back",
			"finds no such row",
		])
			assert.ok(report.includes(`✔ ${passed}`), `${passed}: ${output}`);
		/** What the case `name` failed with. */
		const failure = (name: string) =>
			failures.split("✖ ").find((part) => part.startsWith(`${name} (`)) ??
			assert.fail(`${name} did not fail: ${output}`);
		const wrong = failure("fails an assertion");
		assert.match(wrong, /\+ {3}'Hello'\n\s+- {3}'Goodbye'/);
		assert.match(wrong, /at .*test\/component-tests\/failures\.tsx:22:/);
		assert.match(failure("reports an error of its page"), /the view said no/);
		assert.match(failure("crashes a view"), /no such row[\s\S]*failures\.tsx:3\d:/);
		assert.match(failure("fails to start"), /no address/);
		const hung = failure("hangs");
		assert.match(hung, /the case took over 8000 ms: it hangs in\s+at .*failures\.tsx:61:/);
		assert.match(hung, /and shows: Hello/);
		assert.match(output, /a new server: its case failed/);
		assert.match(output, /a new server: it still has pi\.preferences\.store/);
		assert.match(report, /printed by the page/);
	});
});

describe("the Chromium of a page test", () => {
	it("is CHROMIUM_BIN's, else the PATH's, else the newest one Playwright downloaded, else none", async () => {
		const home = await mkdtemp(join(tmpdir(), "pi-roam-chromium-"));
		try {
			const made = async (path: string) => {
				await mkdir(dirname(join(home, path)), { recursive: true });
				await writeFile(join(home, path), "", { mode: 0o755 });
				return join(home, path);
			};
			const found = (env: NodeJS.ProcessEnv) => chromiumPath(env, "linux", home);
			assert.equal(found({ PATH: join(home, "bin") }), undefined);
			await made(".cache/ms-playwright/chromium-990/chrome-linux64/chrome");
			const newest = await made(".cache/ms-playwright/chromium-1260/chrome-linux64/chrome");
			assert.equal(found({ PATH: join(home, "bin") }), newest);
			const onPath = await made("bin/google-chrome");
			assert.equal(found({ PATH: join(home, "bin") }), onPath);
			assert.equal(found({ PATH: join(home, "bin"), CHROMIUM_BIN: "/opt/chrome" }), "/opt/chrome");
		} finally {
			await rm(home, { recursive: true, force: true });
		}
	});
});
