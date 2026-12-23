// `node:test` in the page (the bundle's `node:test`, `bundle.ts`): a component test file's suites, cases and hooks,
// registered as it loads. The test process registers the same tree with its own `node:test` (`run-in-page.ts`), which
// decides what runs and in which order, and runs each case (with its `beforeEach` and `afterEach`) and each suite's
// `before` and `after` here, named by its place: its titles from the outside in, and its number among those of the same
// titles. Never by a count alone: another page of the file, or a page of other files, counts otherwise.

import { WARNING_LINE } from "../warning-line.ts";

export type CaseContext = { readonly name: string; after(fn: () => unknown): void; readonly signal: AbortSignal };
type Body = (context: CaseContext) => unknown;
type Options = {
	readonly skip?: boolean | string;
	readonly todo?: boolean | string;
	readonly timeout?: number;
	readonly concurrency?: unknown;
};
type Hooks = {
	readonly before: Body[];
	readonly after: Body[];
	readonly beforeEach: Body[];
	readonly afterEach: Body[];
};
type Suite = Hooks & {
	/** Whether its `before` hooks ran in this page. */
	begun: boolean;
	readonly place: Place;
	readonly options: Options;
	readonly parent: Suite | undefined;
	readonly tests: ListedTest[];
};
type Case = { readonly place: Place; readonly suite: Suite; readonly body: Body };

/** Where a suite or case is in its file: its titles from the outside in, and which one of those it is. */
export type Place = { readonly titles: readonly string[]; readonly nth: number };

/** A suite or case as the test process registers it. */
export type ListedTest =
	| { readonly kind: "case"; readonly place: Place; readonly options: Options }
	| {
			readonly kind: "suite";
			readonly place: Place;
			readonly options: Options;
			readonly before: boolean;
			readonly after: boolean;
			readonly tests: readonly ListedTest[];
	  };

/** What a failed case answers: its error as data. */
export type CaseFailure = {
	readonly name: string;
	readonly message: string;
	readonly stack: string;
	/** An assertion's operands, where they are plain data: the test process prints their difference. */
	readonly operands?: { readonly actual: unknown; readonly expected: unknown; readonly operator: string };
};

/**
 * What a run answers: which case (or suite) it ran, whether that one's own code ran to its end, and what failed. The
 * test process takes nothing else for a pass.
 */
export type RunReport = { readonly place: Place; readonly ended: boolean; readonly failure: CaseFailure | null };

/** What a file registered, each suite and case by its place (`keyOf`). */
type TestFile = {
	readonly suites: Map<string, Suite>;
	readonly cases: Map<string, Case>;
	readonly counts: Map<string, number>;
};
const files = new Map<string, TestFile>();
const newFile = (): TestFile => ({ suites: new Map(), cases: new Map(), counts: new Map() });
let file = newFile();
let current = newSuite("", {}, undefined);
/** Whether a file is loading: only then its tests register. */
let loading = false;

function keyOf({ titles, nth }: Place): string {
	return JSON.stringify([titles, nth]);
}

/** The place of the next `kind` titled `name` in `parent`. */
function placeIn(kind: "suite" | "case", name: string, parent: Suite | undefined): Place {
	const titles = parent === undefined ? [] : [...parent.place.titles, name];
	const same = JSON.stringify([kind, titles]);
	const nth = file.counts.get(same) ?? 0;
	file.counts.set(same, nth + 1);
	return { titles, nth };
}

function newSuite(name: string, options: Options, parent: Suite | undefined): Suite {
	const place = placeIn("suite", name, parent);
	const suite: Suite = {
		place,
		options,
		parent,
		tests: [],
		begun: false,
		before: [],
		after: [],
		beforeEach: [],
		afterEach: [],
	};
	file.suites.set(keyOf(place), suite);
	return suite;
}

/** Loads the file whose bundle is `url`; its tests, as one suite. */
export async function loadFile(url: string): Promise<ListedTest> {
	file = newFile();
	files.set(url, file);
	const all = newSuite("", {}, undefined);
	current = all;
	loading = true;
	try {
		await import(url);
	} finally {
		loading = false;
	}
	return listed(all);
}

function listed({ place, options, before, after, tests }: Suite): ListedTest {
	return { kind: "suite", place, options, before: before.length > 0, after: after.length > 0, tests };
}

/** The case running now, by its last title: what code of another is refused with. */
let running: string | undefined;
export function runningCase(): string {
	return running ?? "no case";
}

/**
 * Runs the case at `place` of file `url` with its suites' `beforeEach` and `afterEach`. In a page opened since its suites
 * began (another case took the last one down), their `before` hooks run first, here again.
 */
export async function runCase(url: string, place: Place): Promise<RunReport> {
	const found = files.get(url)?.cases.get(keyOf(place));
	if (found === undefined) throw new Error(`the page has no case ${keyOf(place)} of ${url}`);
	const { suite, body } = found;
	const name = place.titles.at(-1)!;
	const around = suitesOf(suite);
	const ending = new AbortController();
	const afters: (() => unknown)[] = [];
	const context: CaseContext = { name, after: (fn) => void afters.push(fn), signal: ending.signal };
	const steps = new Steps();
	let ended = false;
	reports.length = 0;
	expected = false;
	running = name;
	for (const each of around) await begin(each, steps);
	for (const each of around)
		for (const hook of each.beforeEach) if (steps.failure === undefined) await steps.run(() => hook(context));
	if (steps.failure === undefined)
		await steps.run(async () => {
			await body(context);
			ended = true;
		});
	for (const each of [...around].reverse()) for (const hook of each.afterEach) await steps.run(() => hook(context));
	for (const fn of afters.reverse()) await steps.run(fn);
	ending.abort();
	// The case's page closes with it, whether or not the case says so.
	await steps.run(ends);
	// A rejection nothing handled is told in a task after the one it happened in: what the case left behind still counts.
	for (let turns = 0; turns < 2; turns++) await new Promise((resolve) => setTimeout(resolve, 0));
	const told = expected ? reports.filter(isAssertion) : reports;
	if (told.length > 0) steps.fail(new Error(`the page reported:\n${told.map(lineOf).join("\n")}`));
	running = undefined;
	return { place: found.place, ended, failure: steps.failure ?? null };
}

/** Runs the `kind` hooks of the suite at `place` of file `url`. */
export async function runHooks(url: string, place: Place, kind: "before" | "after"): Promise<RunReport> {
	const suite = files.get(url)?.suites.get(keyOf(place));
	if (suite === undefined) throw new Error(`the page has no suite ${keyOf(place)} of ${url}`);
	const steps = new Steps();
	if (kind === "before") await begin(suite, steps);
	else await end(suite, steps);
	return { place: suite.place, ended: steps.failure === undefined, failure: steps.failure ?? null };
}

/** Runs suite `each`'s `before` hooks, once in a page. */
async function begin(each: Suite, steps: Steps): Promise<void> {
	if (each.begun) return;
	each.begun = true;
	for (const hook of each.before) await steps.run(() => hook(hookContext(each)));
}

/** Runs suite `each`'s `after` hooks if it began in this page: one before it was ended as that closed (`endSuites`). */
async function end(each: Suite, steps: Steps): Promise<void> {
	if (!each.begun) return;
	each.begun = false;
	for (const hook of each.after) await steps.run(() => hook(hookContext(each)));
}

/** Runs the `after` hooks of every suite under way, the inner first: this page closes, and another begins them again. */
export async function endSuites(): Promise<CaseFailure | null> {
	const steps = new Steps();
	for (const { suites } of files.values()) for (const suite of [...suites.values()].reverse()) await end(suite, steps);
	return steps.failure ?? null;
}

/** What a suite's own hook gets. */
function hookContext({ place }: Suite): CaseContext {
	return { name: place.titles.at(-1) ?? "", after: () => {}, signal: new AbortController().signal };
}

/** What ends with every case (`onCaseEnd`): the page it opened. */
let ends: () => unknown = () => {};
/** `end` runs as each case ends. */
export function onCaseEnd(end: () => unknown): void {
	ends = end;
}

/**
 * What the page reported while the case ran, also outside its component page and after that closed: `console.error`s,
 * warnings of `reportWarning`, uncaught errors, unhandled rejections, and what the case's page adds. Any of it fails the
 * case, unless it expects errors (an assertion's always does).
 */
export const reports: unknown[] = [];
let expected = false;
/** The case makes its page report errors on purpose. */
export function expectReports(): void {
	expected = true;
}

const console_ = { error: console.error, warn: console.warn };
console.error = (...args: unknown[]) => {
	reports.push(
		args.length === 1 ? args[0] : args.map((arg) => (typeof arg === "object" ? lineOf(arg) : String(arg))).join(" "),
	);
	console_.error(...args);
};
console.warn = (...args: unknown[]) => {
	if (typeof args[0] === "string" && WARNING_LINE.test(args[0])) reports.push(args[0]);
	console_.warn(...args);
};
addEventListener("error", (event) => reports.push(event.error ?? event.message));
addEventListener("unhandledrejection", (event) => reports.push(event.reason));

function isAssertion(error: unknown): boolean {
	return error instanceof Error && (error as { readonly code?: unknown }).code === "ERR_ASSERTION";
}

/** Steps each run also after one before it failed, the first failure kept. */
class Steps {
	failure: CaseFailure | undefined;
	async run(fn: () => unknown): Promise<void> {
		try {
			await fn();
		} catch (error) {
			this.fail(error);
		}
	}
	fail(error: unknown): void {
		this.failure ??= failureOf(error);
	}
}

/** `suite` and the suites around it, the outermost first. */
function suitesOf(suite: Suite): Suite[] {
	return suite.parent === undefined ? [suite] : [...suitesOf(suite.parent), suite];
}

/** The waits under way: what a case that hangs prints. */
export const underWay = new Set<() => string>();

/** What the running case still waits for. */
export function stuck(): {
	readonly waits: readonly string[];
	readonly errors: readonly string[];
	readonly text: string;
} {
	return {
		waits: [...underWay].map((wait) => wait()),
		errors: reports.map(lineOf),
		text: document.body.innerText.slice(0, 500),
	};
}

/** A reported error as text. */
export function lineOf(error: unknown): string {
	if (error instanceof Error) return error.stack ?? String(error);
	if (typeof error === "string") return error;
	try {
		return JSON.stringify(error) ?? String(error);
	} catch {
		return String(error);
	}
}

/** `error` as the test process prints it. */
function failureOf(error: unknown): CaseFailure {
	if (!(error instanceof Error)) return { name: "Error", message: `thrown: ${lineOf(error)}`, stack: "" };
	const { name, message, stack = "", cause } = error;
	const { actual, expected, operator } = error as { actual?: unknown; expected?: unknown; operator?: string };
	const failure = { name, message: cause === undefined ? message : `${message}\ncaused by ${lineOf(cause)}`, stack };
	if (operator === undefined) return failure;
	try {
		return { ...failure, operands: structuredClone({ actual, expected, operator }) };
	} catch {
		return failure;
	}
}

export function describe(name: string, optionsOrBody: Options | (() => void), maybe?: () => void): void {
	const [options, body] = typeof optionsOrBody === "function" ? [{}, optionsOrBody] : [optionsOrBody, maybe];
	registers("describe", body);
	const outer = current;
	current = newSuite(name, options, outer);
	try {
		// What an async body registers after its first wait would be in no suite, and never run.
		if ((body() as unknown) !== undefined)
			throw new Error(`describe("${name}"): its body answers something: no async suite runs in the page`);
	} finally {
		outer.tests.push(listed(current));
		current = outer;
	}
}

export function it(name: string, optionsOrBody: Options | Body, maybe?: Body): void {
	const [options, body] = typeof optionsOrBody === "function" ? [{}, optionsOrBody] : [optionsOrBody, maybe];
	registers("it", body);
	// `node:test` waits for the callback of a body with two parameters; the page has none to give.
	if (body.length > 1) throw new Error(`it("${name}"): its body takes a callback: answer a promise`);
	const place = placeIn("case", name, current);
	current.tests.push({ kind: "case", place, options });
	file.cases.set(keyOf(place), { place, suite: current, body });
}

/** Refuses what would register nothing: a test without a body, one made while a case runs. */
function registers(what: string, body: unknown): asserts body is (...args: never[]) => unknown {
	if (!loading) throw new Error(`${what}: a test file registers its tests as it loads`);
	if (typeof body !== "function") throw new Error(`${what}: no body`);
}

const hook = (kind: keyof Hooks) => (body: Body) => {
	registers(kind, body);
	current[kind].push(body);
};
export const before = hook("before");
export const after = hook("after");
export const beforeEach = hook("beforeEach");
export const afterEach = hook("afterEach");
export { it as test, describe as suite };
