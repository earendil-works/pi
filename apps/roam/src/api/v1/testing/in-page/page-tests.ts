// `node:test` in the page (the bundle's `node:test`, `bundle.ts`): a component test file's suites, cases and hooks,
// registered as it loads. The test process registers the same tree with its own `node:test` (`run-in-page.ts`), which
// decides what runs and in which order, and has each case run in a new document that loaded its file alone: no other
// case's code, timers or globals exist there. So nothing is set up once for several cases: `before` and `after` are
// refused. A case is named by its place: its titles from the outside in, and its number among those of the same titles.

import { WARNING_LINE } from "../warning-line.ts";
import { described, isJson } from "./described.ts";
import { REFUSED_HOLD } from "./page-calls.ts";

/**
 * What a page has of `node:test`'s mocks: `method`, over a function or a class, its calls recorded; put back as the case
 * ends, or by `restore`, `restoreAll`.
 */
export type Mocks = {
	/** `object`'s `name` replaced by `implementation`, a class where it is made with `new`; without one, itself recorded. */
	method(object: object, name: string, implementation?: Implementation): Mocked;
	restoreAll(): void;
};
/** A method, or a class, whose arguments the caller types. */
type Implementation = ((...args: never[]) => unknown) | (new (...args: never[]) => unknown);
type Mocked = ((...args: unknown[]) => unknown) & {
	readonly mock: {
		readonly calls: readonly MockedCall[];
		callCount(): number;
		restore(): void;
	};
};
type MockedCall = { readonly arguments: readonly unknown[]; readonly this: unknown };
export type CaseContext = {
	readonly mock: Mocks;
	readonly name: string;
	after(fn: (context?: CaseContext) => unknown): void;
	readonly signal: AbortSignal;
};
type Body = (context: CaseContext) => unknown;
type Options = {
	readonly skip?: boolean | string;
	readonly todo?: boolean | string;
	readonly timeout?: number;
	readonly concurrency?: unknown;
};
type Suite = {
	readonly place: CasePlace;
	readonly options: Options;
	readonly parent: Suite | undefined;
	readonly tests: ListedTest[];
	readonly beforeEach: Body[];
	readonly afterEach: Body[];
};
type Case = { readonly place: CasePlace; readonly suite: Suite; readonly body: Body };

/** Where a suite or case is: its file's module, its titles from the outside in, and which one of those it is. */
export type CasePlace = { readonly file: string; readonly titles: readonly string[]; readonly nth: number };

/** A suite or case as the test process registers it. */
export type ListedTest =
	| { readonly kind: "case"; readonly place: CasePlace; readonly options: Options }
	| {
			readonly kind: "suite";
			readonly place: CasePlace;
			readonly options: Options;
			readonly tests: readonly ListedTest[];
	  };

/** What a failed case answers: its error as data. */
export type CaseFailure = {
	readonly name: string;
	readonly message: string;
	readonly stack: string;
	/** An assertion's operands, where JSON holds them whole: the test process prints Node's difference of them. */
	readonly operands?: { readonly actual: unknown; readonly expected: unknown; readonly operator: string };
};

/**
 * What a run answers: which case it ran (the place it registered under), whether that one's own code ran to its end, and
 * what failed. The test process takes nothing else for a pass, and none with a timer of the test file's own (`timers`:
 * where each still running was started; the source maps there tell whose it is).
 */
export type RunReport = {
	readonly place: CasePlace;
	readonly ended: boolean;
	readonly failure: CaseFailure | null;
	readonly timers: readonly string[];
};

const cases = new Map<string, Case>();
/** How many suites and cases have the same titles so far. */
const counts = new Map<string, number>();
/** The suite registering now; none but while a file loads. */
let current: Suite | undefined;

function keyOf({ file, titles, nth }: CasePlace): string {
	return JSON.stringify([file, titles, nth]);
}

/** The place of the next `kind` titled `name` in `parent`. */
function placeIn(kind: "suite" | "case", name: string, parent: Suite): CasePlace {
	const { file } = parent.place;
	const titles = [...parent.place.titles, name];
	const same = JSON.stringify([kind, file, titles]);
	const nth = counts.get(same) ?? 0;
	counts.set(same, nth + 1);
	return { file, titles, nth };
}

function newSuite(place: CasePlace, options: Options, parent: Suite | undefined): Suite {
	return { place, options, parent, tests: [], beforeEach: [], afterEach: [] };
}

/** The folders of the plugin the loaded file is in: its page facets load with a case's page. */
export let ownPlugins: readonly string[] = [];

/** Loads the file whose module is `file`, in the plugin folders `own`; its tests, as one suite. */
export async function loadFile(file: string, own: readonly string[]): Promise<ListedTest> {
	ownPlugins = own;
	const all = newSuite({ file, titles: [], nth: 0 }, {}, undefined);
	current = all;
	try {
		await import(file);
	} finally {
		current = undefined;
	}
	return listed(all);
}

function listed({ place, options, tests }: Suite): ListedTest {
	return { kind: "suite", place, options, tests };
}

/**
 * Runs the case at `place` with its suites' `beforeEach` and `afterEach`. It fails with what it throws, with what it
 * leaves under way as its body ends (`leaves`), and with whatever its page reported since the document opened.
 */
export async function runCase(place: CasePlace): Promise<RunReport> {
	const found = cases.get(keyOf(place));
	if (found === undefined) throw new Error(`the page has no case ${keyOf(place)}`);
	const { suite, body } = found;
	const around = suitesOf(suite);
	const ending = new AbortController();
	const afters: (() => unknown)[] = [];
	const mocks = mocking();
	const context: CaseContext = {
		mock: mocks,
		name: place.titles.at(-1)!,
		after: (fn) => {
			takesNoCallback("after", fn, 1);
			afters.push(fn);
		},
		signal: ending.signal,
	};
	const steps = new Steps();
	let ended = false;
	for (const each of around)
		for (const hook of each.beforeEach)
			if (steps.failure === undefined) await steps.run(() => hook(context), `beforeEach of ${nameOf(each)}`);
	if (steps.failure === undefined) {
		await steps.run(async () => {
			await body(context);
			ended = true;
		});
		steps.nothingLeft("the case's body");
	}
	for (const each of [...around].reverse())
		for (const hook of each.afterEach) await steps.run(() => hook(context), `afterEach of ${nameOf(each)}`);
	// In their order, one added by another too, as Node runs them.
	for (const fn of afters) await steps.run(fn, "the case's after()");
	ending.abort();
	mocks.restoreAll();
	for (const end of ends) await steps.run(end);
	steps.nothingLeft("the case's last hook");
	const running = [...timers.values()].map((at) => at.stack ?? "");
	// A rejection nothing handled is told in a task after the one it happened in.
	for (let turns = 0; turns < 2; turns++) await new Promise((resolve) => setTimeout(resolve, 0));
	// Nor may what a task did meanwhile: the page alone knows for certain, as its calls and its report travel apart.
	steps.nothingLeft("the case");
	reported = true;
	const told = expected ? reports.filter(isAssertion) : reports;
	if (told.length > 0) steps.fail(new Error(`the page reported:\n${told.map(lineOf).join("\n")}`));
	return { place: found.place, ended, failure: steps.failure ?? null, timers: running };
}

function nameOf({ place }: Suite): string {
	return place.titles.length === 0 ? "the file" : `"${place.titles.at(-1)}"`;
}

/** A case's mocks, none made yet. */
function mocking(): Mocks {
	const restores: (() => void)[] = [];
	return {
		method: (object, name, implementation) => {
			const own = Object.getOwnPropertyDescriptor(object, name);
			const original: unknown = Reflect.get(object, name);
			if (typeof original !== "function") throw new TypeError(`${name} is no method, so it can't be mocked`);
			const runs = implementation ?? original;
			const calls: MockedCall[] = [];
			// As Node's: the original's name, length and own properties, what it does replaced.
			const mocked = new Proxy(original, {
				apply: (_original, self, args: unknown[]) => {
					calls.push({ arguments: args, this: self });
					return Reflect.apply(runs, self, args);
				},
				construct: (_original, args: unknown[], target) => {
					calls.push({ arguments: args, this: undefined });
					return Reflect.construct(runs, args, target === mocked ? runs : target) as object;
				},
				get: (target, property, receiver) =>
					property === "mock" ? mock : (Reflect.get(target, property, receiver) as unknown),
			}) as Mocked;
			const restore = () => {
				if (own === undefined) Reflect.deleteProperty(object, name);
				else Object.defineProperty(object, name, own);
			};
			const mock = { calls, callCount: () => calls.length, restore };
			Object.defineProperty(object, name, { value: mocked, configurable: true, writable: true });
			restores.push(restore);
			return mocked;
		},
		restoreAll: () => {
			for (const restore of restores.splice(0).reverse()) restore();
		},
	};
}

/** `suite` and the suites around it, the outermost first. */
function suitesOf(suite: Suite): Suite[] {
	return suite.parent === undefined ? [suite] : [...suitesOf(suite.parent), suite];
}

const ends: (() => unknown)[] = [];
/** `end` runs as the case ends, after its hooks; what it throws fails the case. */
export function onCaseEnd(end: () => unknown): void {
	ends.push(end);
}

/** A wait, a press or a call under way: where it was begun, and what it found last, where it can say. */
export type UnderWay = { at(): string; last?(): Promise<string> };
/** Those of the case: what it leaves as it ends, what one that hangs prints. */
export const underWay = new Set<UnderWay>();

/** Whether the case's report is made: what its code begins from then on is never run, and fails it (`leftBehind`). */
let reported = false;
/** Where the first wait or call after the report was begun; a press calls once it is aimed. */
let begunLate: string | undefined;

/** The failure of a case whose code went on after its report, asked for before its document goes. */
export function leftBehind(): CaseFailure | null {
	if (begunLate === undefined) return null;
	const message = `the case's code went on after its end, and began something (await it):\n${begunLate}`;
	return { name: "Error", message, stack: begunLate };
}

/** `run`'s promise, under way until it settles, named by `what` it waits for and where it was begun. */
export async function waited<T>(what: string, run: () => Promise<T>, last?: () => Promise<string>): Promise<T> {
	const { stack = what } = new Error(what);
	if (reported) {
		begunLate ??= stack;
		return new Promise(() => {});
	}
	const wait: UnderWay = { at: () => stack, ...(last === undefined ? {} : { last }) };
	underWay.add(wait);
	try {
		return await run();
	} finally {
		underWay.delete(wait);
	}
}

/** Rejects once a view crashed: nothing a wait could find gets drawn then. */
const crash = Promise.withResolvers<never>();
export const crashed: Promise<never> = crash.promise;
crashed.catch(() => {});
/** React reported `error`, uncaught or caught by a boundary: the case's waits fail at once, unless it expects errors. */
export function reportCrash(error: unknown): void {
	reports.push(error);
	if (!expected) crash.reject(new Error("a view crashed, so this wait fails at once", { cause: error }));
}

/**
 * The timers and frames asked for since this module loaded that are still to come, with where: a component's go as it
 * unmounts; one of the test's own left at the end is work nobody waited for, and would go with the document unseen.
 */
const timers = new Map<string, Error>();
for (const [name, clearing] of [
	["setTimeout", "clearTimeout"],
	["setInterval", "clearInterval"],
	["requestAnimationFrame", "cancelAnimationFrame"],
	["requestIdleCallback", "cancelIdleCallback"],
] as const) {
	const [start, clear] = [window[name], window[clearing]].map((fn) => fn.bind(window)) as [
		(run: (...args: unknown[]) => void, ...options: unknown[]) => number,
		(id: number | undefined) => void,
	];
	// A timer cleared by the other's function is cleared too, as in the browser: their numbers are one count.
	const key = (id: number | undefined) => `${name.startsWith("set") ? "timer" : name} ${id}`;
	Object.assign(window, {
		[name]: (run: (...args: unknown[]) => void, ...options: unknown[]): number => {
			const id = start(
				(...args) => {
					if (name !== "setInterval") timers.delete(key(id));
					run(...args);
				},
				...options,
			);
			timers.set(key(id), new Error(name));
			return id;
		},
		[clearing]: (id?: number) => {
			timers.delete(key(id));
			clear(id);
		},
	});
}

/**
 * What the page reported since its document opened: `console.error`s, warnings of `reportWarning`, uncaught errors,
 * unhandled rejections, and what the case's page adds. Any of it fails the case, unless it expects errors (an
 * assertion's always does).
 */
export const reports: unknown[] = [];
let expected = false;
/** The case makes its page report errors on purpose. */
export function expectReports(): void {
	expected = true;
}

const console_ = { error: console.error, warn: console.warn };
console.error = (...args: unknown[]) => {
	if (args.some((arg) => typeof arg === "string" && arg.includes(REFUSED_HOLD))) return;
	reports.push(
		args.length === 1 ? args[0] : args.map((arg) => (typeof arg === "object" ? lineOf(arg) : String(arg))).join(" "),
	);
	console_.error(...args);
};
console.warn = (...args: unknown[]) => {
	if (typeof args[0] === "string" && WARNING_LINE.test(args[0])) reports.push(args[0]);
	console_.warn(...args);
};
addEventListener("error", (event) => {
	// The browser's note that a size changed while sizes were told is no code's failure: it tells the rest a frame later,
	// and no page test over DevTools hears it either.
	if (event.error === null && event.message === RESIZE_NOTE) return;
	reports.push(event.error ?? event.message);
});
const RESIZE_NOTE = "ResizeObserver loop completed with undelivered notifications.";
addEventListener("unhandledrejection", (event) => reports.push(event.reason));

function isAssertion(error: unknown): boolean {
	return error instanceof Error && (error as { readonly code?: unknown }).code === "ERR_ASSERTION";
}

/** Steps each run also after one before it failed, the first failure kept. */
class Steps {
	failure: CaseFailure | undefined;
	/** Runs `fn`; its failure says `where` it was, in a hook. */
	async run(fn: () => unknown, where?: string): Promise<void> {
		try {
			await fn();
		} catch (error) {
			this.fail(error, where);
		}
	}
	/** Fails for a wait, a press or a call still under way as `what` ended. */
	nothingLeft(what: string): void {
		for (const left of underWay)
			this.fail(new Error(`${what} ended while something it began still waited (await it):\n${left.at()}`));
	}
	fail(error: unknown, where?: string): void {
		if (this.failure !== undefined) return;
		const failure = failureOf(error);
		this.failure = where === undefined ? failure : { ...failure, message: `in ${where}: ${failure.message}` };
	}
}

/** What the running case still waits for, each with what it found last (which ends it), what its page reported and shows. */
export async function stuck(): Promise<{
	readonly waits: readonly { readonly at: string; readonly last?: string }[];
	readonly errors: readonly string[];
	readonly text: string;
}> {
	const [errors, text] = [reports.map(lineOf), document.body.innerText.slice(0, 500)];
	const waits = [...underWay].map(async ({ at, last }) => ({
		at: at(),
		...(last === undefined ? {} : { last: await last() }),
	}));
	return { waits: await Promise.all(waits), errors, text };
}

/** What `error` says, an assertion's operands with it, without the document Testing Library prints behind a message. */
export function saidBy(error: unknown): string {
	if (!(error instanceof Error)) return lineOf(error);
	const said = error.message.split("\n\nIgnored nodes:")[0]!;
	if (!("operator" in error && "actual" in error && "expected" in error)) return said;
	return `${said}\nactual: ${described(error.actual)}\nexpected: ${described(error.expected)}`;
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
	if (isJson(actual) && isJson(expected)) return { ...failure, operands: { actual, expected, operator } };
	return { ...failure, message: `${failure.message}\nactual: ${described(actual)}\nexpected: ${described(expected)}` };
}

/** The suite registering now, for `what` of a test file; its options `options` checked. */
function registering(what: string, body: unknown, options: Options = {}): Suite {
	if (current === undefined) throw new Error(`${what}: a test file registers its tests as it loads`);
	if (typeof body !== "function") throw new Error(`${what}: no body`);
	const { concurrency } = options;
	if (concurrency !== undefined && concurrency !== false && concurrency !== 1)
		throw new Error(`${what}: component tests run one at a time: no concurrency`);
	return current;
}

/** Refuses a body with more than `most` parameters: `node:test` waits for the callback in it; the page has none to give. */
function takesNoCallback(what: string, body: (...args: never[]) => unknown, most: number): void {
	if (body.length > most) throw new Error(`${what}: its body takes a callback: answer a promise`);
}

type Register<B> = (name: string, optionsOrBody: Options | B, maybe?: B) => void;

/** `register` as `node:test` has it, with its `skip` and `todo`. */
function registrar<B extends (...args: never[]) => unknown>(
	register: (name: string, options: Options, body: B) => void,
) {
	const withOptions =
		(more: Options): Register<B> =>
		(name, optionsOrBody, maybe) => {
			const [options, body] = typeof optionsOrBody === "function" ? [{}, optionsOrBody] : [optionsOrBody, maybe];
			register(name, { ...options, ...more }, body as B);
		};
	return Object.assign(withOptions({}), { skip: withOptions({ skip: true }), todo: withOptions({ todo: true }) });
}

export const describe = registrar<() => void>((name, options, body) => {
	const outer = registering(`describe("${name}")`, body, options);
	const suite = newSuite(placeIn("suite", name, outer), options, outer);
	current = suite;
	try {
		// What an async body registers after its first wait would be in no suite, and never run.
		if ((body() as unknown) !== undefined)
			throw new Error(`describe("${name}"): its body answers something: no async suite runs in the page`);
	} finally {
		outer.tests.push(listed(suite));
		current = outer;
	}
});

export const it = registrar<Body>((name, options, body) => {
	const suite = registering(`it("${name}")`, body, options);
	takesNoCallback(`it("${name}")`, body, 1);
	const place = placeIn("case", name, suite);
	suite.tests.push({ kind: "case", place, options });
	cases.set(keyOf(place), { place, suite, body });
});

export function beforeEach(body: Body): void {
	takesNoCallback("beforeEach", body, 1);
	registering("beforeEach", body).beforeEach.push(body);
}
export function afterEach(body: Body): void {
	takesNoCallback("afterEach", body, 1);
	registering("afterEach", body).afterEach.push(body);
}
export function before(): never {
	throw new Error(
		"before(): each component case runs in a page of its own, so nothing set up once reaches it: use beforeEach()",
	);
}
export function after(): never {
	throw new Error(
		"after(): each component case runs in a page of its own, which goes with all it holds: use afterEach()",
	);
}
export { it as test, describe as suite };
