// Runs component test files in a page (`runInPage`): this process bundles them, loads them in a page of one real server
// (`stage.ts`) and registers their suites and cases with its own `node:test`, so filters, order, timeouts and reports are
// the runner's. A failure is the case's own error: Node's difference of an assertion's operands, its stack in the
// test's sources. A case that hangs says what it waits for, what its page reported and shows.

import { AssertionError } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { SourceMap } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { PLUGINS } from "../../../../install.ts";
import type { CaseFailure, ListedTest } from "./page-tests.ts";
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
	const staged = async (file: string): Promise<Stage> => {
		if (stage?.spent !== undefined) {
			const { spent } = stage;
			await stage.close();
			stage = undefined;
			if (process.env.PI_ROAM_KEPT_SERVERS === "log") console.error(`component tests: a new page: ${spent}`);
		}
		stage ??= await Stage.open(bundle, plugins);
		await stage.load(file);
		return stage;
	};
	after(async () => {
		await stage?.close();
		await rm(bundle.folder, { recursive: true, force: true });
	});
	for (const file of files) {
		const tests = await stage.load(file);
		describe(relative(process.cwd(), file), () => register(tests, () => staged(file), sources));
	}
}

/** Registers `tests` (a suite) and what is in it. */
function register(tests: ListedTest, staged: () => Promise<Stage>, sources: Sources): void {
	if (tests.kind === "case") return;
	const { id } = tests;
	const hooks = async (kind: "before" | "after") => {
		const failure = await (await staged()).run(`__piTests.runHooks(${id}, "${kind}")`);
		if (failure !== null) throw sources.error(failure);
	};
	if (tests.before) before(() => hooks("before"));
	if (tests.after) after(() => hooks("after"));
	for (const test of tests.tests) {
		if (test.kind === "suite") describe(test.name, test.options as object, () => register(test, staged, sources));
		else it(test.name, { timeout: CASE_MS, ...(test.options as object) }, () => run(test.id, staged, sources));
	}
}

/** Runs case `id` on the stage: its failure thrown, the server clean for the next. */
async function run(id: number, staged: () => Promise<Stage>, sources: Sources): Promise<void> {
	const stage = await staged();
	const hung = Promise.withResolvers<never>();
	const timer = setTimeout(async () => {
		stage.spent = "its case hung";
		hung.reject(sources.hung(await stage.stuck()));
	}, CASE_MS - SAYS_MS);
	try {
		const failure = await Promise.race([stage.run(`__piTests.runCase(${id})`), hung.promise]);
		if (failure !== null) throw sources.error(failure);
	} finally {
		clearTimeout(timer);
		if (stage.spent === undefined) await stage.clean();
	}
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
