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
 * Runs `files` of `test/component-tests/` in one process with `args`; what it prints. Whatever its servers and bundles
 * kept in the temporary folder is gone at its end: each was closed.
 */
async function run(files: readonly string[], args: readonly string[] = []): Promise<string> {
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
				join(import.meta.dirname, "component-tests", "run.ts"),
			],
			{
				env: {
					...process.env,
					NODE_TEST_CONTEXT: undefined,
					TMPDIR: temporary,
					PI_ROAM_KEPT_SERVERS: "log",
					PI_ROAM_COMPONENT_FILES: files.join(" "),
				},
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

/** The titles, `red …` or `green …`, of the cases written in the files' sources; two of one title twice. */
async function titled(...files: readonly string[]): Promise<readonly string[]> {
	const sources = await Promise.all(
		files.map((file) => readFile(join(import.meta.dirname, "component-tests", file), "utf8")),
	);
	return sources.flatMap((source) =>
		[...source.matchAll(/^\s*it\("((?:red|green) [^"]+)"/gm)].map(([, title]) => title!),
	);
}

/** A process bundles all of its files and starts servers: about a minute alone, minutes under a suite's load. */
const BUILDS = { timeout: 600_000 };

/** What each file shows, with what the run prints of it. */
const SHOWN: Readonly<Record<string, readonly [what: string, printed: readonly RegExp[]]>> = {
	"scopes.tsx": [
		"is of that case alone: what one leaves reaches no other",
		[
			/left behind: caseServer: the case "green leaves work in the test process" has ended/,
			/left on (\d+)[\s\S]*left on (?!\1)\d+/,
			/taken (\d+)[\s\S]*next \1\b/,
			/a new server after \S+ > green gives a token out: it gave out a token/,
			/a new server after \S+ > green leaves work on the server: its case's code was still at work on it/,
			/a new server after \S+ > green has a device policy: its case has a device policy/,
		],
	],
	"misreported.tsx": ["is no pass where its page answers for another case, or for none", [/the page ran .* for /]],
	"given-up.tsx": ["counts a limit from its page being open", [/took over 400 ms: it hangs in/]],
	"stateful.tsx": [
		"is of a server of its own where its plugin keeps state",
		[/a new server after .*: base-probe keeps state/],
	],
	"own-server.tsx": [
		"is of a server of its own where its file asks for one",
		[/own server (\d+)[\s\S]*a new server after .*: what a first start does[\s\S]*own server (?!\1)\d+/],
	],
	"set-up-kept.tsx": [
		"has what its server was set up with, put back after each case",
		[/set up on (\d+)[\s\S]*set up on \1\b/],
	],
	"set-up-alone.tsx": [
		"is of a server of its own where nothing puts its set-up back",
		[/alone on (\d+)[\s\S]*set-up-once\.ts resets nothing[\s\S]*closed after[\s\S]*alone on (?!\1)\d+/],
	],
	"asset.tsx": ["runs beside a file that can't be bundled, a picture imported", [/✔ green has the picture's address/]],
	"assert-in-page.tsx": [
		"is Node's assert's, in the page itself too",
		[/actual: Map \{"a" => undefined\}\s+expected: Map \{"a" => -0\}/],
	],
};

/** Files nothing of runs, each a failure of its own: a once-only hook, cases side by side, code only Node has. */
const NOT_LOADED = {
	"refused-before.tsx": /use beforeEach\(\)\s+at .*refused-before\.tsx:5:/,
	"refused-concurrent.tsx": /one at a time: no concurrency/,
	"unbundled.tsx": /unbundled\.tsx did not load: [\s\S]*Could not resolve "node:fs"/,
};
const EVERY_PLACE = ["must-fail-a.tsx", "must-fail-b.tsx"];

/** What every file here prints, run once in one process: its start costs more than all their cases. */
const whole = (() => {
	let running: Promise<string> | undefined;
	return () => {
		running ??= run(["failures.tsx", ...EVERY_PLACE, ...Object.keys(SHOWN), ...Object.keys(NOT_LOADED)]);
		return running;
	};
})();

/** Every case titled `red …` of `output` failed, every `green …` passed. */
function asTitled(output: string): readonly { readonly name: string; readonly passed: boolean }[] {
	const ran = outcomes(output);
	const wrong = ran.filter(({ name, passed }) => passed !== name.startsWith("green "));
	assert.deepEqual(wrong, [], output);
	return ran;
}

describe("a component test's verdict", { skip: BROWSER_SKIP }, () => {
	it(
		"is the case's own: every red one red, every green one green, none missing, whatever ran before it",
		BUILDS,
		async () => {
			const output = await whole();
			const ran = asTitled(output);
			const names = ran.map(({ name }) => name);
			const missing = (await titled(...EVERY_PLACE, ...Object.keys(SHOWN))).filter((title) => {
				const at = names.indexOf(title);
				if (at >= 0) names.splice(at, 1);
				return at < 0;
			});
			assert.deepEqual(missing, [], output);
			assert.doesNotMatch(output, /runs though skipped/);
			assert.match(output, /in beforeEach of "before": no set-up/);
			// The tab a case left open went with its browser page: no later case found it.
			assert.equal(output.match(/its browser still has page/g)?.length, 1, output);
		},
	);

	it(
		"is so in another order and for the cases picked by name, each kind of leftover before a case it would reach",
		BUILDS,
		async () => {
			const names = "red first|twin|row nothing|new server|hangs|that hung|keys still|none of them|tab|last";
			const args = ["--test-randomize", "--test-random-seed=3", `--test-name-pattern=${names}`];
			const output = await run([...EVERY_PLACE, "refused-before.tsx", "unexported.tsx"], args);
			assert.ok(asTitled(output).length >= 16, output);
			// A file that didn't load is told also where the names leave its report out.
			assert.match(output, /refused-before\.tsx did not load: Error: before\(\)/);
			assert.match(output, /unexported\.tsx did not load: [\s\S]*No matching export in .* for import "noSuchName"/);
		},
	);

	for (const [file, [what, printed]] of Object.entries(SHOWN))
		it(`${what} (${file})`, BUILDS, async () => {
			const output = await whole();
			for (const says of printed) assert.match(output, says);
		});

	it("is a failure of the file, under its name, where nothing of it can run", BUILDS, async () => {
		const output = await whole();
		for (const [file, says] of Object.entries(NOT_LOADED)) {
			assert.match(output, new RegExp(`✖ \\S*${file.replace(".", "\\.")}`));
			assert.match(output, says);
		}
	});
});

describe("a component test's failures", { skip: BROWSER_SKIP }, () => {
	it("say what failed and where, and reach no other case", BUILDS, async () => {
		const [report, failures] = (await whole()).split("failing tests:") as [string, string];
		for (const passed of [
			"finds nothing of the case that failed to start",
			"runs after one that hung",
			"leaves a row nothing takes back",
			"finds no such row",
		])
			assert.ok(report.includes(`✔ ${passed}`), `${passed}: ${report}`);
		/** What the case `name` failed with. */
		const failure = (name: string) =>
			failures.split("✖ ").find((part) => part.startsWith(`${name} (`)) ??
			assert.fail(`${name} did not fail: ${report}`);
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
		assert.match(report, /a new server after \S+ > fails an assertion: its case failed/);
		assert.match(
			report,
			/a new server after \S+ > leaves a row nothing takes back: it still has pi\.preferences\.store/,
		);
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
