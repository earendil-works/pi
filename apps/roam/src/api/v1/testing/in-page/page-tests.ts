// `node:test` in the page (the bundle's `node:test`, `bundle.ts`): a component test file's suites, cases and hooks,
// registered as it loads. The test process registers the same tree with its own `node:test` (`run-files.ts`), which
// decides what runs and in which order, and runs each case (with its `beforeEach` and `afterEach`) and each suite's
// `before` and `after` here by number.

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
	readonly id: number;
	readonly name: string;
	readonly options: Options;
	readonly parent: Suite | undefined;
	readonly tests: ListedTest[];
};
type Case = { readonly suite: Suite; readonly name: string; readonly body: Body };

/** A suite or case as the test process registers it. */
export type ListedTest =
	| { readonly kind: "case"; readonly id: number; readonly name: string; readonly options: Options }
	| {
			readonly kind: "suite";
			readonly id: number;
			readonly name: string;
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

const suites: Suite[] = [];
const cases: Case[] = [];
let current = newSuite("", {}, undefined);

function newSuite(name: string, options: Options, parent: Suite | undefined): Suite {
	const suite = {
		id: suites.length,
		name,
		options,
		parent,
		tests: [],
		before: [],
		after: [],
		beforeEach: [],
		afterEach: [],
	};
	suites.push(suite);
	return suite;
}

/** Loads the file whose bundle is `url`; its tests, as one suite. */
export async function loadFile(url: string): Promise<ListedTest> {
	const file = newSuite("", {}, undefined);
	current = file;
	await import(url);
	return listed(file);
}

function listed({ id, name, options, before, after, tests }: Suite): ListedTest {
	return { kind: "suite", id, name, options, before: before.length > 0, after: after.length > 0, tests };
}

/** Runs case `id` with its suites' `beforeEach` and `afterEach`; what it failed with. */
export async function runCase(id: number): Promise<CaseFailure | null> {
	const { suite, name, body } = cases[id]!;
	const around = suitesOf(suite);
	const ending = new AbortController();
	const afters: (() => unknown)[] = [];
	const context: CaseContext = { name, after: (fn) => void afters.push(fn), signal: ending.signal };
	const steps = new Steps();
	for (const each of around)
		for (const hook of each.beforeEach) if (steps.failure === undefined) await steps.run(() => hook(context));
	if (steps.failure === undefined) await steps.run(() => body(context));
	for (const each of [...around].reverse()) for (const hook of each.afterEach) await steps.run(() => hook(context));
	for (const fn of afters.reverse()) await steps.run(fn);
	ending.abort();
	// The case's page closes with it, whether or not the case says so: what the page reported fails the case.
	await steps.run(ends);
	return steps.failure ?? null;
}

/** What ends with every case (`onCaseEnd`): the page it opened. */
let ends: () => unknown = () => {};
/** `end` runs as each case ends. */
export function onCaseEnd(end: () => unknown): void {
	ends = end;
}

/** Runs suite `id`'s hooks of `kind`; what one failed with. */
export async function runHooks(id: number, kind: "before" | "after"): Promise<CaseFailure | null> {
	const { [kind]: hooks, name } = suites[id]!;
	const context: CaseContext = { name, after: () => {}, signal: new AbortController().signal };
	const steps = new Steps();
	for (const hook of hooks) await steps.run(() => hook(context));
	return steps.failure ?? null;
}

/** Steps each run also after one before it failed, the first failure kept. */
class Steps {
	failure: CaseFailure | undefined;
	async run(fn: () => unknown): Promise<void> {
		try {
			await fn();
		} catch (error) {
			this.failure ??= failureOf(error);
		}
	}
}

/** `suite` and the suites around it, the outermost first. */
function suitesOf(suite: Suite): Suite[] {
	return suite.parent === undefined ? [suite] : [...suitesOf(suite.parent), suite];
}

/** The waits under way, and what the case's page reported: what a case that hangs prints. */
export const underWay = new Set<() => string>();
let reported: () => readonly unknown[] = () => [];
/** `errors` are what a case that hangs prints of its page. */
export function reportsOf(errors: readonly unknown[]): void {
	reported = () => errors;
}

/** What the running case still waits for. */
export function stuck(): {
	readonly waits: readonly string[];
	readonly errors: readonly string[];
	readonly text: string;
} {
	return {
		waits: [...underWay].map((wait) => wait()),
		errors: reported().map(lineOf),
		text: document.body.innerText.slice(0, 500),
	};
}

/** A reported error as text. */
export function lineOf(error: unknown): string {
	return error instanceof Error
		? (error.stack ?? String(error))
		: typeof error === "string"
			? error
			: JSON.stringify(error);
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
	const [options, body] = typeof optionsOrBody === "function" ? [{}, optionsOrBody] : [optionsOrBody, maybe!];
	const outer = current;
	current = newSuite(name, options, outer);
	try {
		body();
	} finally {
		outer.tests.push(listed(current));
		current = outer;
	}
}

export function it(name: string, optionsOrBody: Options | Body, maybe?: Body): void {
	const [options, body] = typeof optionsOrBody === "function" ? [{}, optionsOrBody] : [optionsOrBody, maybe!];
	current.tests.push({ kind: "case", id: cases.length, name, options });
	cases.push({ suite: current, name, body });
}

export { it as test, describe as suite };
export const before = (hook: Body): void => void current.before.push(hook);
export const after = (hook: Body): void => void current.after.push(hook);
export const beforeEach = (hook: Body): void => void current.beforeEach.push(hook);
export const afterEach = (hook: Body): void => void current.afterEach.push(hook);
