// The waits of each running case of `node:test`, kept per case.
// A case that stopped in a wait names and ends its own, never those of a case running beside it (a `concurrency: true`
// suite). A wait belongs to the case whose body begins it, also in its `t.after` and after awaits (Node 26's
// `getTestContext`); one begun in a hook (where that answers the suite), or outside the runner, belongs to none and is
// not kept.

import { realpathSync } from "node:fs";
import type { TestContext } from "node:test";
import * as nodeTest from "node:test";

/** Node's `getTestContext` (since 26.1; the checkout's `@types/node` predates it). */
const { getTestContext } = nodeTest as typeof nodeTest & { getTestContext(): TestContext | undefined };

/**
 * Whether to install test hooks: a `node --test` child, a `node --test --test-isolation=none` run (the files in this
 * process: Pi Roam's grouped stand-ins), or the file Pi Roam runs directly; not a script it starts, nor the parent of
 * `node --test` children (which loads its imports too).
 */
export function isTestFile(): boolean {
	if (process.env.NODE_TEST_CONTEXT !== undefined) return true;
	if (process.execArgv.includes("--test") && isolatedNone(process.execArgv)) return true;
	const entry = process.env.PI_ROAM_TEST_ENTRY;
	if (entry === undefined || process.argv[1] === undefined) return false;
	try {
		return realpathSync(process.argv[1]) === entry;
	} catch {
		// With `node -e` the first argument need not be a file.
		return false;
	}
}

/** Whether `args` run node:test's files in its own process (`--test-isolation=none`, or as two arguments). */
function isolatedNone(args: readonly string[]): boolean {
	return args.some(
		(arg, index) => arg === "--test-isolation=none" || (arg === "--test-isolation" && args[index + 1] === "none"),
	);
}

/** The title of the case whose code runs now, for a message; a suite's in a hook. */
export function caseName(): string {
	return getTestContext()?.name ?? "an earlier case";
}

/** The waits `W` of each running case, kept from its start until it ended. */
export class CaseWaits<W> {
	readonly #cases = new Map<TestContext, Set<W>>();
	/** The cases that ended: code of theirs still running (after a timeout) begins no wait that lasts. */
	readonly #ended = new WeakSet<TestContext>();

	/** Keeps `test`'s waits from now on (a root `beforeEach`, given the case). */
	start(test: TestContext): void {
		this.#cases.set(test, new Set());
	}

	/** The waits of the case whose body runs now, to add one to; `undefined` in a hook or outside a case. */
	current(): Set<W> | undefined {
		const test = getTestContext();
		return test === undefined ? undefined : this.#cases.get(test);
	}

	/** Whether the code running now is a case's that ended (its body going on after its timeout). */
	ended(): boolean {
		const test = getTestContext();
		return test !== undefined && this.#ended.has(test);
	}

	/** Forgets `test`'s waits and answers them, in the order begun (none once forgotten). */
	end(test: TestContext): readonly W[] {
		const waits = [...(this.#cases.get(test) ?? [])];
		this.#cases.delete(test);
		this.#ended.add(test);
		return waits;
	}
}
