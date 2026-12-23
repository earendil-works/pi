// Runs component test files in a page (`runInPage`): this process bundles them, lists their suites and cases in a page of
// one real server (`stage.ts`) and registers them with its own `node:test`, so filters, order and reports are the
// runner's; each case then runs in a new document. A failure is the case's own error: Node's difference of an assertion's operands, its stack in the
// test's sources. A case that hangs says what it waits for, what its page reported and shows.

import { AssertionError } from "node:assert";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { after, describe, it } from "node:test";
import { PLUGINS } from "../../../../install.ts";
import { type Bundle, bundleOf, faultOf } from "./bundle.ts";
import type { CaseFailure, CasePlace, ListedTest, RunReport } from "./page-tests.ts";
import { Stage, type StagePage, type StageServer, type Stuck } from "./stage.ts";

/** How long a case's own code may take, unless it has a limit of its own. */
const CASE_MS = Number(process.env.PI_ROAM_CASE_MS ?? 120_000);
/** What `node:test` adds to that: a new page's opening and its case's end are no part of the case's limit. */
const AROUND_MS = 120_000;

/** Registers the cases of `files`, each run in a page of its own. */
export async function runInPage(files: readonly string[]): Promise<void> {
	const { bundle, unbundled } = await bundledApart(files);
	const sources = new Sources(bundle, files);
	let stage: Stage | undefined;
	/** What the stage's server was opened with. */
	let opened = "";
	/** The stage for a case of `file`, a new one where the last can't be: a file has the plugins it asks for, no more. */
	const next = async (file: string): Promise<Stage> => {
		const wanted = serverOf(file);
		const key = JSON.stringify(wanted);
		let page: StagePage | undefined;
		if (stage !== undefined && key !== opened) stage.spent ??= "the next file asks for another";
		if (stage?.spent !== undefined) {
			const last = stage;
			stage = undefined;
			if (process.env.PI_ROAM_KEPT_SERVERS === "log") console.error(`component tests: a new server: ${last.spent}`);
			page = await last.replaced();
		}
		stage ??= await Stage.open(bundle, wanted, page);
		opened = key;
		return stage;
	};
	// One at a time, as the process's own work: a case given up while a server starts for it leaves that to the next one,
	// and its end stops what waits in its name.
	let asked: Promise<unknown> = Promise.resolve();
	const asProcess = AsyncLocalStorage.snapshot();
	const staged = (file: string): Promise<Stage> => {
		const mine = asProcess(() =>
			asked.then(async () => {
				const ready = await next(file);
				try {
					await ready.openCase(bundle.files.get(file)!);
				} catch (error) {
					ready.spent ??= "a page didn't open there";
					throw error;
				}
				return ready;
			}),
		);
		asked = mine.catch(() => {});
		return mine;
	};
	// Every file listed first: `node:test` starts as soon as something is registered, and would end while the next loads.
	const listed: (readonly [file: string, tests: ListedTest | Error])[] = [];
	for (const file of files) {
		const failed = unbundled.get(file);
		if (failed !== undefined) {
			listed.push([file, failed]);
			continue;
		}
		// No case runs, so the server's plugins don't matter.
		const on = stage ?? (await next(file));
		listed.push([file, await on.openCase(bundle.files.get(file)!).catch((error: Error) => sources.loading(error))]);
		// What the file's own top level stored reaches neither the next file nor a case.
		await on.empty();
	}
	after(async () => {
		await stage?.close();
		await bundle.close();
	});
	for (const [file, tests] of listed)
		if (tests instanceof Error) {
			it(relative(process.cwd(), file), () => {
				throw tests;
			});
			// Whatever names the run picked: none of the file's cases could be among them.
			console.error(`${relative(process.cwd(), file)} did not load: ${tests.stack}`);
			process.exitCode = 1;
		} else
			describe(relative(process.cwd(), file), () => register(tests, { file, staged: () => staged(file), sources }));
}

/**
 * The bundle of `files` but those that can't be bundled (one importing code only Node has), with what each of these fails
 * with: a file's fault is its own, not its group's.
 */
async function bundledApart(
	files: readonly string[],
): Promise<{ readonly bundle: Bundle; readonly unbundled: ReadonlyMap<string, Error> }> {
	const bundled = (some: readonly string[]) => bundleOf(new Map(some.map((file) => [file, pluginOf(file)])));
	const whole = async (file: string) => {
		try {
			await (await bundled([file])).close();
			return undefined;
		} catch (error) {
			return error as Error;
		}
	};
	const unbundled = new Map<string, Error>();
	const rest = () => files.filter((file) => !unbundled.has(file));
	// The cheap look at each file first; what one takes of a package shows only with its packages.
	for (const fault of [faultOf, whole])
		try {
			return { bundle: await bundled(rest()), unbundled };
		} catch {
			for (const file of rest()) {
				const found = await fault(file);
				if (found !== undefined) unbundled.set(file, found);
			}
		}
	return { bundle: await bundled(rest()), unbundled };
}

/** What a case runs with: its file, a stage with that's document open, the sources its failures are in. */
type Run = { readonly file: string; readonly staged: () => Promise<Stage>; readonly sources: Sources };

/** Registers `tests` (a suite) and what is in it. */
function register(tests: ListedTest, on: Run): void {
	if (tests.kind === "case") return;
	for (const test of tests.tests) {
		const name = test.place.titles.at(-1)!;
		if (test.kind === "suite") describe(name, test.options as object, () => register(test, on));
		else {
			const { timeout = CASE_MS, ...options } = test.options as { readonly timeout?: number };
			it(name, { ...options, timeout: timeout + AROUND_MS }, ({ signal }) =>
				run(test.place, { timeout, signal }, on),
			);
		}
	}
}

/**
 * Runs the case at `place`, its failure thrown. Its limit counts its own code: from its page being open to its report. The
 * server serves another case after one that ended by itself, passed or failed, once it is proved clean (`endCase`); one
 * that hung, or whose page answered for no case, may have code running on.
 */
async function run(
	place: CasePlace,
	{ timeout, signal }: { readonly timeout: number; readonly signal: AbortSignal },
	{ file, staged, sources }: Run,
): Promise<void> {
	const stage = await staged();
	// Given up while its page opened: the case never ran there, and the next one has the server.
	signal.throwIfAborted();
	const givenUp = () => {
		stage.spent ??= "its case was given up";
	};
	signal.addEventListener("abort", givenUp, { once: true });
	let timer: NodeJS.Timeout | undefined;
	try {
		const late = new Promise<"late">((resolve) => {
			timer = setTimeout(() => resolve("late"), timeout);
		});
		const report = await Promise.race([stage.run(place), late]);
		if (report === "late") {
			stage.spent ??= "its case hung";
			throw sources.hung(timeout, await stage.stuck());
		}
		let failure: Error | undefined;
		try {
			failure = failed(report, place, sources);
			// Its document goes and its lease is over: the server is proved clean after a failure as after a pass.
			await stage.endCase();
		} catch (error) {
			stage.spent ??= "its case's end failed";
			failure ??= error as Error;
		}
		if (failure !== undefined) throw failure;
	} catch (error) {
		throw alone(error as Error, file, place);
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", givenUp);
	}
}

/**
 * `error` of the case at `place` with its file, its titles and the command that runs it alone: files share a process, and
 * what `node:test` prints of a case is its own title.
 */
function alone(error: Error, file: string, { titles }: CasePlace): Error {
	const path = relative(process.cwd(), file);
	const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
	const pattern = quoted(`${titles.join(" ").replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}$`);
	const command =
		process.env.PI_ROAM_TEST_JOB === undefined
			? `node --import @earendil-works/pi-roam/v1/testing/register --test --test-name-pattern=${pattern} ${path}`
			: `npm test -- ${path} --name ${pattern}`;
	// The command not last: Node prints an error's properties right behind its stack.
	error.stack = `${error.stack}\n    alone: ${command}\n    ${path}: ${titles.join(" > ")}`;
	return error;
}

/**
 * What the case at `place` failed with, by its `report`; `undefined` where its own code, and no other's, ran to its end with
 * nothing failed and no timer of the test's own left. Throws where the page answered for no case, or another.
 */
function failed(report: RunReport | undefined, place: CasePlace, sources: Sources): Error | undefined {
	if (report === undefined || report === null) throw new Error("the page answered no report of the case");
	const { file, titles, nth } = report.place;
	if (file !== place.file || nth !== place.nth || titles.join("\0") !== place.titles.join("\0"))
		throw new Error(`the page ran ${JSON.stringify(report.place)} for ${JSON.stringify(place)}`);
	if (report.failure !== null) return sources.error(report.failure);
	if (report.ended !== true) throw new Error("the case's code never ran to its end");
	const timer = report.timers.find((stack) => sources.isTests(stack));
	if (timer === undefined) return undefined;
	return sources.error({
		name: "Error",
		message: "the case ended with a timer or a frame of its own still to come: await it, or clear it",
		stack: timer,
	});
}

/** The folder of the plugin test file `file` is in, by its `plugin.json`; none for a built-in's (every server has it). */
function pluginOf(file: string): readonly string[] {
	for (let folder = dirname(resolve(file)); folder !== dirname(folder); folder = dirname(folder)) {
		if (dirname(folder) === PLUGINS) return [];
		if (existsSync(join(folder, "plugin.json"))) return [folder];
	}
	return [];
}

/**
 * What test file `file` asks of its server: the plugin it is in, those a line `// roam-test: plugins <folders>` names (from
 * the working directory), a server for each case where a line says `// roam-test: own server (<why>)`.
 */
function serverOf(file: string): StageServer {
	const source = readFileSync(file, "utf8");
	const named = /^\/\/ roam-test: plugins (.+)$/m.exec(source)?.[1]?.split(" ") ?? [];
	return {
		plugins: [...new Set([...pluginOf(file), ...named])],
		ownServer: /^\/\/ roam-test: own server \((.+)\)$/m.exec(source)?.[1],
	};
}

/** The bundle's places in the test's sources. */
class Sources {
	readonly #bundle: Bundle;
	readonly #maps = new Map<string, SourceMap>();

	readonly #files: readonly string[];

	constructor(bundle: Bundle, files: readonly string[]) {
		this.#bundle = bundle;
		this.#files = files.map((file) => resolve(file));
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

	/** What a file that failed as it loaded threw, as text of the page (`Browser.evaluate`). */
	loading({ message }: Error): Error {
		const [said = "", ...stack] = message.replace(/^Browser: (Error: )?/, "").split("\n");
		const error = new Error(this.#mapped(said));
		error.stack = [`Error: ${error.message}`, ...this.#frames(stack.join("\n"))].join("\n");
		return error;
	}

	/** What a case that took over `timeout` ms waited for, reported and shows; `stuck`: what its page says of it. */
	hung(timeout: number, stuck: Stuck | undefined): Error {
		if (stuck === undefined)
			return new Error(`the case took over ${timeout} ms, and its page doesn't answer: a loop?`);
		const { waits, errors, text } = stuck;
		const where = waits.map(({ at, last }) =>
			[...this.#frames(at).slice(0, 3), ...(last === undefined ? [] : [`  found last: ${this.#mapped(last)}`])].join(
				"\n",
			),
		);
		return new Error(
			[
				`the case took over ${timeout} ms: it hangs in ${where.length === 0 ? "nothing it began in the page" : `\n${where.join("\n  and\n")}`}`,
				...(errors.length === 0 ? [] : ["its page reported:", ...errors.map((error) => this.#mapped(error))]),
				`and shows: ${text}`,
			].join("\n"),
		);
	}

	/** Whether the code that made `stack` (its first frame but the page's own) is a test file's. */
	isTests(stack: string): boolean {
		const [first] = stack
			.split("\n")
			.filter((line) => line.trim().startsWith("at "))
			.map((line) => this.#mapped(line))
			.filter((line) => !line.includes("/testing/in-page/page-tests."));
		return first !== undefined && this.#files.some((file) => first.includes(`${relative(process.cwd(), file)}:`));
	}

	/** The frames of `stack` in the test's own code, or every one where none is. */
	#frames(stack: string): string[] {
		const frames = stack
			.split("\n")
			.filter((line) => line.trim().startsWith("at "))
			.map((line) => this.#mapped(line));
		const own = frames.filter((line) => !/\/node_modules\/|\/testing\/in-page\/|node-assert:|<anonymous>/.test(line));
		return own.length === 0 ? frames : own;
	}

	/** `text` with each place in the bundle as its source's. */
	#mapped(text: string): string {
		return text.replace(
			new RegExp(`${this.#bundle.origin}/([^:)\\s]+):(\\d+):(\\d+)`, "g"),
			(whole, file: string, line: string, column: string) => {
				let map = this.#maps.get(file);
				if (map === undefined) {
					map = new SourceMap(JSON.parse(readFileSync(join(this.#bundle.folder, `${file}.map`), "utf8")));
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
				return `${relative(process.cwd(), join(this.#bundle.folder, originalSource))}:${originalLine! + 1}:${originalColumn! + 1}`;
			},
		);
	}
}
