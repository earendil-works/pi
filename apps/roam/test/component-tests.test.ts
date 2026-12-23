// Component tests from outside (`test/component-tests/`, each run as an author runs one). The verdict is the case's own:
// one that fails is red and one that passes green in every place (first, last, after a hang, a failure or a new page,
// beside one of its title, beside another file's), in order, shuffled and picked by name; what a case leaves (work in the
// test process, storage, files, an error after its last wait) is its failure or gone. The page's assert answers as
// Node's. And how a failure reads: an assertion's difference and its place in the `.tsx`; an error the page reported, and
// a view that crashed; a page that fails to start leaves nothing for the next; a case that hangs says its wait, its place
// and what the page shows. Skipped without `PI_ROAM_BROWSER_TESTS=1`.
// roam-test: parts 4 (each order starts a server for each of its red cases)

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { chromiumPath } from "../src/api/v1/testing/chromium-path.ts";
import { inThisPart } from "./test-part.ts";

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

/** Each case here runs a process with builds and several servers: some 30 s alone, minutes under a suite's load. */
const BUILDS = { timeout: 600_000 };
const VERDICT = "a component test's verdict";

/** `must-fail-a.tsx` and `must-fail-b.tsx` in one process, run with `args` (`how`); `all` of their cases, or some. */
function inEveryPlace(how: string, args: readonly string[], all = true): void {
	const files = ["must-fail-a.tsx", "must-fail-b.tsx"];
	describe(VERDICT, { skip: BROWSER_SKIP }, () => {
		it(
			`is the case's own, wherever it stands: every red one red, every green one green (${how})`,
			BUILDS,
			async (t) => {
				const output = await run(t.signal, "run.ts", args, files);
				const ran = outcomes(output);
				assert.deepEqual(
					ran.filter(({ name, passed }) => passed !== name.startsWith("green ")),
					[],
					output,
				);
				if (all) assert.equal(ran.length, await titled(...files), output);
				else assert.ok(ran.length >= 12, output);
				assert.doesNotMatch(output, /runs though skipped/);
				if (all) assert.match(output, /in beforeEach of "before": no set-up/);
			},
		);
	});
}

/** What a file of its own shows, with what its run prints. */
const SHOWN: Readonly<Record<string, readonly [what: string, printed: readonly RegExp[]]>> = {
	"scopes.tsx": [
		"is of that case alone: what one leaves reaches no other",
		[
			/left behind: caseServer: the case "green leaves work in the test process" has ended/,
			/server (\d+)[\s\S]*server (?!\1)\d+/,
			/taken (\d+)[\s\S]*next \1\b/,
			/a new server: it gave out a token/,
			/a new server: its case's code was still at work on it/,
		],
	],
	"misreported.tsx": ["is no pass where its page answers for another case, or for none", [/the page ran .* for /]],
	"given-up.tsx": ["counts a limit from its page being open", [/took over 400 ms: it hangs in/]],
	"stateful.tsx": ["is of a server of its own where its plugin keeps state", [/a new server: base-probe keeps state/]],
	"own-server.tsx": [
		"is of a server of its own where its file asks for one",
		[/server (\d+)[\s\S]*a new server: what a first start does[\s\S]*server (?!\1)\d+/],
	],
	"assert-in-page.tsx": [
		"is Node's assert's, in the page itself too",
		[/actual: Map \{"a" => undefined\}\s+expected: Map \{"a" => -0\}/],
	],
};

function shown(...files: readonly string[]): void {
	describe(VERDICT, { skip: BROWSER_SKIP }, () => {
		for (const file of files) {
			const [what, printed] = SHOWN[file]!;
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
		}
	});
}

function refused(): void {
	describe(VERDICT, { skip: BROWSER_SKIP }, () => {
		it("is a failure of the file where it can't be one: once-only hooks, cases side by side", BUILDS, async (t) => {
			assert.match(
				await run(t.signal, "refused-before.tsx"),
				/ℹ pass 0\nℹ fail 1[\s\S]*use beforeEach\(\)\s+at .*refused-before\.tsx:5:/,
			);
			// One that can't be bundled fails under its own name, the others of its process run.
			const apart = await run(t.signal, "run.ts", [], ["unbundled.tsx", "stateful.tsx"]);
			assert.match(apart, /unbundled\.tsx did not load: [\s\S]*Could not resolve "node:fs"/);
			assert.match(apart, /ℹ pass 2\nℹ fail 1/);
			// Also where the names picked leave its report out.
			const picked = await run(t.signal, "refused-before.tsx", ["--test-name-pattern=none of these"]);
			assert.match(picked, /did not load: Error: before\(\)[\s\S]*ℹ pass 0\nℹ fail 1/);
			assert.match(
				await run(t.signal, "refused-concurrent.tsx"),
				/ℹ pass 0\nℹ fail 1[\s\S]*one at a time: no concurrency/,
			);
		});
	});
}

function failuresRead(): void {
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
			// At once: the case's limit is two minutes.
			assert.match(
				failure("crashes a view"),
				/a view crashed, so this wait fails at once\s+caused by Error: no such row[\s\S]*failures\.tsx:3\d:/,
			);
			assert.match(failure("fails to start"), /no address/);
			const hung = failure("hangs");
			assert.match(hung, /the case took over 2000 ms: it hangs in\s+at .*failures\.tsx:61:/);
			assert.match(hung, /found last: the other greeting\s+actual: \["Hello"\]\s+expected: \["Goodbye"\]/);
			assert.match(hung, /and shows: Hello/);
			assert.match(output, /a new server: its case failed/);
			assert.match(output, /a new server: it still has pi\.preferences\.store/);
			assert.match(report, /printed by the page/);
		});
	});
}

function chromiumFound(): void {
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
}

/** The jobs of this file, about as long as each other. */
const PARTS: readonly (() => void)[] = [
	() => {
		inEveryPlace("in order", []);
		failuresRead();
		chromiumFound();
	},
	() => {
		inEveryPlace("in another order", ["--test-randomize", "--test-random-seed=3"]);
		shown("stateful.tsx");
		refused();
	},
	() => {
		inEveryPlace("in a third order", ["--test-randomize", "--test-random-seed=11"]);
		shown("own-server.tsx");
	},
	() => {
		inEveryPlace(
			"by name",
			["--test-name-pattern=red twin|on a new server|after one that hung|has its hooks|last"],
			false,
		);
		shown("scopes.tsx", "misreported.tsx", "given-up.tsx", "assert-in-page.tsx");
	},
];
for (const part of inThisPart(PARTS)) part();
