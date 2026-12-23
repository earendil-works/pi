// Runs component test files in a page (`runInPage`): this process bundles them, loads them in a page of one real server
// (`stage.ts`) and registers their suites and cases with its own `node:test`, so filters, order, timeouts and reports are
// the runner's. A failure is the case's own error: Node's difference of an assertion's operands, its stack in the
// test's sources. A case that hangs says what it waits for, what its page reported and shows.

import { AssertionError } from "node:assert";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { SourceMap } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { PLUGINS } from "../../../../install.ts";
import type { CaseFailure, ListedTest, Place, RunReport } from "./page-tests.ts";
import { type Bundle, bundleOf, Stage } from "./stage.ts";

/** How long a case may take, and how long before it a case that hangs says where. */
const CASE_MS = Number(process.env.PI_ROAM_CASE_MS ?? 120_000);
const SAYS_MS = 2_000;

/** Registers the cases of `files`, run in one page. */
export async function runInPage(files: readonly string[]): Promise<void> {
	const own = [...new Set(files.flatMap((file) => pluginOf(file) ?? []))];
	const bundle = await bundleOf(files, own);
	const plugins = [...new Set([...own, ...pluginsOf(files)])];
	const sources = new Sources(bundle.folder);
	let stage: Stage | undefined = await Stage.open(bundle, plugins);
	/** The stage for the next case, one that is spent closed. */
	const next = async (file: string): Promise<Stage> => {
		if (stage?.spent !== undefined) {
			const old = stage;
			const { spent } = old;
			stage = undefined;
			// Its suites' `after` hooks run there, as the next page runs their `before` again; one that fails is told by the
			// case or hook that asked for that page.
			const failure = await old.endSuites().finally(() => old.close());
			if (failure !== null) throw sources.error(failure);
			if (process.env.PI_ROAM_KEPT_SERVERS === "log") console.error(`component tests: a new page: ${spent}`);
		}
		stage ??= await Stage.open(bundle, plugins);
		await stage.load(file);
		return stage;
	};
	// One at a time: a case given up while its page opens leaves that page to the next case, which asks meanwhile.
	let asked: Promise<unknown> = Promise.resolve();
	// As the file's own work, not the case's that asks: a case's end stops what waits for it, and with it the opening.
	const asFile = AsyncLocalStorage.snapshot();
	const staged = (file: string): Promise<Stage> => {
		const mine = asFile(() => asked.then(() => next(file)));
		asked = mine.catch(() => {});
		return mine;
	};
	// Every file listed first: `node:test` starts as soon as something is registered, and would end while the next loads.
	const listed: (readonly [file: string, tests: ListedTest])[] = [];
	for (const file of files) listed.push([file, await stage.load(file)]);
	after(async () => {
		await stage?.close();
		await rm(bundle.folder, { recursive: true, force: true });
	});
	for (const [file, tests] of listed)
		describe(relative(process.cwd(), file), () =>
			register(tests, { url: JSON.stringify(bundle.urls.get(file)), staged: () => staged(file), sources }),
		);
}

/** A file's cases as they run: its module's address in the page (as a script writes it), its stage, its sources. */
type Run = { readonly url: string; readonly staged: () => Promise<Stage>; readonly sources: Sources };

/** Registers `tests` (a suite) and what is in it. */
function register(tests: ListedTest, file: Run): void {
	if (tests.kind === "case") return;
	const { place } = tests;
	const hooks = async (kind: "before" | "after") => {
		const stage = await file.staged();
		const report = await stage.run(
			`the suite's ${kind} hooks`,
			`__piTests.runHooks(${file.url}, ${JSON.stringify(place)}, "${kind}")`,
		);
		settle(report, place, file.sources);
	};
	if (tests.before) before(() => hooks("before"));
	if (tests.after) after(() => hooks("after"));
	for (const test of tests.tests) {
		const name = test.place.titles.at(-1)!;
		if (test.kind === "suite") describe(name, test.options as object, () => register(test, file));
		else {
			// The case's own limit, if it has one: the page says where it hangs before it.
			const { timeout = CASE_MS, ...options } = test.options as { readonly timeout?: number };
			it(name, { timeout, ...options }, ({ signal }) => run(test, { timeout, signal }, file));
		}
	}
}

/**
 * Runs `test` on its file's stage: its failure thrown, the server clean for the next. A stage serves another case only
 * after one that ended by itself and passed: code of any other may run on in the page.
 */
async function run(
	test: Extract<ListedTest, { readonly kind: "case" }>,
	{ timeout, signal }: { readonly timeout: number; readonly signal: AbortSignal },
	file: Run,
): Promise<void> {
	const began = performance.now();
	const stage = await file.staged();
	// Given up while the page opened: the case never ran in it, and the next one has it.
	signal.throwIfAborted();
	let ended = false;
	// `node:test` gives the case up (its limit, a run stopped) without waiting for this: the stage is spent at once.
	const givenUp = () => {
		if (!ended) stage.spent ??= "its case was given up";
	};
	signal.addEventListener("abort", givenUp, { once: true });
	const hung = Promise.withResolvers<never>();
	const timer = setTimeout(
		async () => {
			stage.spent ??= "its case hung";
			hung.reject(file.sources.hung(await stage.stuck()));
		},
		Math.max(timeout - SAYS_MS, timeout / 2) - (performance.now() - began),
	);
	try {
		const script = `__piTests.runCase(${file.url}, ${JSON.stringify(test.place)})`;
		settle(
			await Promise.race([stage.run(test.place.titles.at(-1)!, script), hung.promise]),
			test.place,
			file.sources,
		);
		if (stage.spent === undefined) await stage.clean();
	} catch (error) {
		stage.spent ??= "its case failed";
		throw error;
	} finally {
		clearTimeout(timer);
		ended = true;
	}
}

/**
 * Passes only a report that the code at `place`, and no other, ran to its end with nothing failed; throws the failure, or
 * what is missing.
 */
function settle(report: RunReport | undefined, place: Place, sources: Sources): void {
	if (report === undefined || report === null) throw new Error("the page answered no report of the case");
	if (JSON.stringify(report.place) !== JSON.stringify(place))
		throw new Error(`the page ran ${JSON.stringify(report.place)} for ${JSON.stringify(place)}`);
	if (report.failure !== null) throw sources.error(report.failure);
	if (report.ended !== true) throw new Error("the case's code never ran to its end");
}

/** The folder of the plugin test file `file` is in, by its `plugin.json`; none in a built-in's (every server has it). */
function pluginOf(file: string): string | undefined {
	for (let folder = dirname(resolve(file)); folder !== dirname(folder); folder = dirname(folder)) {
		if (dirname(folder) === PLUGINS) return undefined;
		if (existsSync(join(folder, "plugin.json"))) return folder;
	}
	return undefined;
}

/** The test plugins the files' cases need on the server: `// roam-test: plugins <folder> …` in a file's head. */
function pluginsOf(files: readonly string[]): readonly string[] {
	const named = files.flatMap(
		(file) => /^\/\/ roam-test: plugins (.+)$/m.exec(readFileSync(file, "utf8"))?.[1]?.split(" ") ?? [],
	);
	return named;
}

/** The bundle's places in the test's sources. */
class Sources {
	readonly #folder: string;
	readonly #maps = new Map<string, SourceMap>();

	constructor(folder: Bundle["folder"]) {
		this.#folder = folder;
	}

	/** A case's failure as an error of this process. */
	error(failure: CaseFailure): Error {
		const { name, message, stack, operands } = failure;
		const said = operands === undefined ? message : `${message}\n${new AssertionError(operands).message}`;
		const error = operands === undefined ? new Error(said) : new AssertionError({ ...operands, message: said });
		error.name = name;
		error.stack = [`${name}: ${this.#mapped(said)}`, ...this.#frames(stack)].join("\n");
		return error;
	}

	/** What a case that hung waited for, reported and shows. */
	hung({ waits, errors, text }: Awaited<ReturnType<Stage["stuck"]>>): Error {
		const where = waits.map((wait) =>
			[...this.#frames(wait).slice(0, 3), ...wait.split("\n").filter((line) => line.startsWith("  waits:"))].join(
				"\n",
			),
		);
		return new Error(
			[
				`the case hangs in ${where.length === 0 ? "nothing it began in the page" : `\n${where.join("\n  and\n")}`}`,
				...(errors.length === 0 ? [] : ["its page reported:", ...errors.map((error) => this.#mapped(error))]),
				`and shows: ${text}`,
			].join("\n"),
		);
	}

	/** The frames of `stack` in the test's own code, or every one where none is. */
	#frames(stack: string): string[] {
		const frames = stack
			.split("\n")
			.filter((line) => line.trim().startsWith("at "))
			.map((line) => this.#mapped(line));
		const own = frames.filter((line) => !line.includes("/node_modules/") && !line.includes("/testing/in-page/"));
		return own.length === 0 ? frames : own;
	}

	/** `text` with each place in the bundle as its source's. */
	#mapped(text: string): string {
		return text.replace(
			/https?:\/\/[^)\s]*?\/_pi-roam\/testing\/([^:)\s]+):(\d+):(\d+)/g,
			(whole, file: string, line: string, column: string) => {
				let map = this.#maps.get(file);
				if (map === undefined) {
					map = new SourceMap(JSON.parse(readFileSync(join(this.#folder, `${file}.map`), "utf8")));
					this.#maps.set(file, map);
				}
				const { originalSource, originalLine, originalColumn } = map.findEntry(
					Number(line) - 1,
					Number(column) - 1,
				) as {
					readonly originalSource?: string;
					readonly originalLine?: number;
					readonly originalColumn?: number;
				};
				if (originalSource === undefined) return whole;
				return `${relative(process.cwd(), join(this.#folder, originalSource))}:${originalLine! + 1}:${originalColumn! + 1}`;
			},
		);
	}
}
