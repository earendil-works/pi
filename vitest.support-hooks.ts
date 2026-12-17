// Hooks of test support modules (the modules test files import). Where test files share a worker (`isolate: false`)
// a module is evaluated once per worker, so a top-level `afterEach` or `afterAll` in a support module attaches to the
// first test file that imports it only: the files after it get no cleanup, and what it closes after that file stays
// closed for them. A support module registers its hooks here instead; vitest.shared-setup.ts, a setup file vitest runs
// for every test file, runs them for each file and each test.

type Hook = () => unknown;

const beforeFile: Hook[] = [];
const afterTest: Hook[] = [];
const afterFile: Hook[] = [];

/** Runs `hook` before the tests of each test file from the one that registered it on (that file included). */
export function beforeEachFile(hook: Hook): void {
	beforeFile.push(hook);
}

/** Runs `hook` after each test, as a support module's top-level `afterEach` did. */
export function afterEachTest(hook: Hook): void {
	afterTest.push(hook);
}

/** Runs `hook` after the tests of each test file, as a support module's top-level `afterAll` did. */
export function afterEachFile(hook: Hook): void {
	afterFile.push(hook);
}

/** Runs the `beforeEachFile` hooks in the order they were registered. */
export function runBeforeEachFile(): Promise<void> {
	return runAll(beforeFile);
}

/** Runs the `afterEachTest` hooks, the last registered first (vitest's order for after-hooks). */
export function runAfterEachTest(): Promise<void> {
	return runAll(afterTest.toReversed());
}

/** Runs the `afterEachFile` hooks, the last registered first. */
export function runAfterEachFile(): Promise<void> {
	return runAll(afterFile.toReversed());
}

// Every hook runs even when one before it failed, as separate vitest hooks would; the first failure is thrown.
async function runAll(hooks: readonly Hook[]): Promise<void> {
	const failures: unknown[] = [];
	for (const hook of hooks) {
		try {
			await hook();
		} catch (error) {
			failures.push(error);
		}
	}
	if (failures.length === 1) throw failures[0];
	if (failures.length > 1) throw new AggregateError(failures, "support hooks failed");
}
