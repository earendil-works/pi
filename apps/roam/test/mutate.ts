// The mutation check (testing.md rule 12), shared by the packages' runners (`test/things/mutations.ts`,
// `plugins/harness/test/mutations.ts`): each mutation undoes one rule in a copy of Pi Roam (`copyApp`, rule 9's
// layout), runs the test files that pin it (type-checks them for a rule of the types), and must make one of them fail;
// the copy is restored before the next. A runner is run by hand, not by `npm test`; with `--rule=<rule>` (repeatable)
// only the named mutations run (a round's added or changed rules), each run in a copy of its own, so several such runs
// go side by side. A mutation naming what its check must print (`fails`) is caught only when the check fails there. It
// prints one line per mutation (`caught`, `SURVIVED`, or `ELSEWHERE` for a check that failed without printing it, where
// it was applied) and exits non-zero if any was not caught (2 when a check fails unmutated, when a mutation's `fails`
// text is in its check's passing output, or when a rule's `find` is not in its file exactly once or a test it
// names is no file: checked first, before any copy, and alone with `--check`; `test/mutation-paths.test.ts` runs that).

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTestTemp } from "../scripts/test-temp.ts";
import { isComponentTest } from "../src/api/v1/testing/component-file.ts";
import { copyApp } from "./copied.ts";

/** One rule undone: in `file` (under `apps/roam`), `find` (once, exactly) becomes `replace`; `tests` must catch it. */
export type Mutation = {
	readonly rule: string;
	readonly file: string;
	readonly find: string;
	readonly replace: string;
	readonly tests: readonly string[];
	/** A rule of the types: the type check of `tests` must catch it (a `@ts-expect-error` left unused, an error). */
	readonly types?: true;
	/**
	 * What the failing check must print, the rule's own assertion (its message, or the expression a wait gave up on):
	 * a check that fails elsewhere (the page never loading, an earlier case) catches nothing.
	 */
	readonly fails?: string;
};

/**
 * Runs `mutations` (those the process's `--rule=<rule>` arguments name, else every one) in a copy of Pi Roam and sets
 * the process's exit code: 0 all caught, 1 one survived, 2 a broken baseline.
 */
export async function mutate(all: readonly Mutation[]): Promise<void> {
	const named = process.argv.filter((arg) => arg.startsWith("--rule=")).map((arg) => arg.slice("--rule=".length));
	for (const rule of named)
		if (!all.some((mutation) => mutation.rule === rule)) throw new Error(`mutations: no rule ${rule}`);
	const mutations = named.length === 0 ? all : all.filter((mutation) => named.includes(mutation.rule));
	// A rule whose code or test moved can't be judged: told before a copy is made, and alone with `--check`.
	const stale = await staleRules(mutations);
	for (const line of stale) console.log(line);
	if (stale.length > 0) {
		process.exitCode = 2;
		return;
	}
	if (process.argv.includes("--check")) {
		console.log(`rules: each of ${mutations.length} found once in its file, its tests there`);
		return;
	}
	// Both copyApp's tmpdir() and every check spawned in the copy use this run's folder.
	setTestTemp();
	const copy = await copyApp();
	let survived: number | undefined;
	try {
		// The app's config extends the root's, which extends its base.
		for (const config of ["tsconfig.json", "tsconfig.base.json"]) {
			await cp(fileURLToPath(new URL(`../../../${config}`, import.meta.url)), join(copy.app, "../..", config));
		}
		survived = await survivors(copy.app, mutations);
	} finally {
		await copy.remove();
	}
	if (survived === undefined) process.exitCode = 2;
	else {
		console.log(`${mutations.length - survived} of ${mutations.length} mutations caught`);
		process.exitCode = survived === 0 ? 0 : 1;
	}
}

/** This checkout's `apps/roam`, where a rule's `file` is. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/**
 * A line for each of `mutations` that is stale in this checkout: a test that is no file, a `find` its file holds other than
 * once.
 */
async function staleRules(mutations: readonly Mutation[]): Promise<string[]> {
	const stale: string[] = [];
	for (const mutation of mutations) {
		for (const test of mutation.tests)
			if (!existsSync(join(APP, test))) stale.push(`NO SUCH TEST ${mutation.rule}: ${test}`);
		const source = await readFile(join(APP, mutation.file), "utf8");
		const count = source.split(mutation.find).length - 1;
		if (count !== 1) stale.push(`STALE FIND ${mutation.rule} (${mutation.file}): found ${count} times`);
	}
	return stale;
}

/** A check's outcome: whether it passed, and what it printed (for a failure's reason). */
type Outcome = { readonly passed: boolean; readonly output: string };

/** Runs `args` with Node in `app` (the copy's `apps/roam`): whether it exited 0, and its output. */
function run(app: string, args: readonly string[]): Promise<Outcome> {
	return new Promise((resolve) => {
		const child = spawn(process.execPath, args, { cwd: app, stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 });
		let output = "";
		child.stdout.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.stderr.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.on("exit", (code) => resolve({ passed: code === 0, output }));
	});
}

/** Type-checks `tests` in `app` (the copy's `apps/roam`) with the app's compiler options. */
async function typeCheck(app: string, tests: readonly string[]): Promise<Outcome> {
	const config = join(app, "tsconfig.mutation.json");
	await writeFile(
		config,
		JSON.stringify({ extends: "./tsconfig.json", include: [...tests, "src/api/v1/web/css.d.ts"] }),
	);
	return run(app, [join(app, "../../node_modules/typescript/bin/tsc"), "--noEmit", "-p", config]);
}

/**
 * Runs `tests` in `app` (the copy's `apps/roam`). A case a mutant hangs (a job that never ends, a wait never met) times
 * out at two minutes, so the file goes on and its failures print before the check's kill at five.
 */
async function runTests(app: string, tests: readonly string[]): Promise<Outcome> {
	// A component test (docs/testing.md) runs in a page by the hook an author loads; a stand-in with its DOM loaded first.
	const component = (test: string) => isComponentTest(join(app, test));
	const kinds = [
		{ hook: undefined, tests: tests.filter((test) => !test.endsWith(".tsx")) },
		{ hook: "page", tests: tests.filter((test) => test.endsWith(".tsx") && !component(test)) },
		{ hook: "register", tests: tests.filter(component) },
	];
	const outcomes: Outcome[] = [];
	for (const { hook, tests: files } of kinds)
		if (files.length > 0)
			outcomes.push(
				await run(app, [
					"--conditions=source",
					"--disable-warning=ExperimentalWarning",
					...(hook === undefined ? [] : ["--import", `@earendil-works/pi-roam/v1/testing/${hook}`]),
					"--test",
					"--test-timeout=120000",
					"--test-reporter=spec",
					...files,
				]),
			);
	return { passed: outcomes.every(({ passed }) => passed), output: outcomes.map(({ output }) => output).join("\n") };
}

/** The check of `mutation`: its tests run, or type-checked for a rule of the types. */
function check(app: string, mutation: Mutation): Promise<Outcome> {
	return (mutation.types ? typeCheck : runTests)(app, mutation.tests);
}

/** Why a check failed, in a few lines: its type errors, or its failing tests and their errors. */
function reason(output: string): string {
	const lines = output.split("\n").filter((line) => /error TS\d+|✖|Error|assert/i.test(line));
	return lines
		.slice(0, 3)
		.map((line) => `           ${line.trim().slice(0, 200)}`)
		.join("\n");
}

/**
 * Applies each mutation in turn to the copy at `app` and runs its check: how many survived, or `undefined` when a check
 * fails on the unmutated copy (then no mutant can be judged: a broken copy would count every one of them caught).
 */
async function survivors(app: string, mutations: readonly Mutation[]): Promise<number | undefined> {
	const checkOf = (mutation: Mutation) => `${mutation.types ? "types" : "tests"} ${mutation.tests.join(" ")}`;
	const checks = new Map<string, Mutation>();
	for (const mutation of mutations) checks.set(checkOf(mutation), mutation);
	const passing = new Map<string, string>();
	for (const [name, mutation] of checks) {
		const baseline = await check(app, mutation);
		if (!baseline.passed) {
			console.log(`BASELINE FAILS (${name}): no mutant can be judged\n${baseline.output}`);
			return undefined;
		}
		passing.set(name, baseline.output);
	}
	// A `fails` text the passing check prints already (a test's title, say) would count any failure as caught.
	const vacuous = mutations.filter(
		(mutation) => mutation.fails !== undefined && passing.get(checkOf(mutation))!.includes(mutation.fails),
	);
	for (const mutation of vacuous) console.log(`BROKEN MUTATION ${mutation.rule}: its fails text passes unmutated`);
	if (vacuous.length > 0) return undefined;
	console.log(`baseline: ${checks.size} checks pass on the unmutated copy`);
	let survivors = 0;
	for (const mutation of mutations) {
		const path = join(app, mutation.file);
		const source = await readFile(path, "utf8");
		const at = source.indexOf(mutation.find);
		if (at === -1 || source.indexOf(mutation.find, at + 1) !== -1)
			throw new Error(`${mutation.rule}: not found once in ${mutation.file}`);
		// Spliced in, not `String.replace` (whose replacement reads `$` patterns); read back to show it is what runs.
		const mutated = source.slice(0, at) + mutation.replace + source.slice(at + mutation.find.length);
		await writeFile(path, mutated);
		const applied = await readFile(path, "utf8");
		if (applied !== mutated || applied === source)
			throw new Error(`${mutation.rule}: not applied in ${mutation.file}`);
		const line = source.slice(0, at).split("\n").length;
		try {
			const outcome = await check(app, mutation);
			const caught = !outcome.passed && (mutation.fails === undefined || outcome.output.includes(mutation.fails));
			if (!caught) survivors++;
			const verdict = caught ? "caught  " : outcome.passed ? "SURVIVED" : "ELSEWHERE";
			console.log(`${verdict} ${mutation.rule} (${mutation.file}:${line}, applied)`);
			if (!outcome.passed) console.log(reason(outcome.output));
		} finally {
			await writeFile(path, source);
		}
	}
	return survivors;
}
