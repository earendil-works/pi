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

/** Whether to install test hooks: a `node --test` child, or the file p4 runs directly, not a script it starts. */
export function isTestFile(): boolean {
	if (process.env.NODE_TEST_CONTEXT !== undefined) return true;
	const entry = process.env.P4_TEST_ENTRY;
	if (entry === undefined || process.argv[1] === undefined) return false;
	try {
		return realpathSync(process.argv[1]) === entry;
	} catch {
		// With `node -e` the first argument need not be a file.
		return false;
	}
}

/** The waits `W` of each running case, kept from its start until it ended. */
export class CaseWaits<W> {
	readonly #cases = new Map<TestContext, Set<W>>();

	/** Keeps `test`'s waits from now on (a root `beforeEach`, given the case). */
	start(test: TestContext): void {
		this.#cases.set(test, new Set());
	}

	/** The waits of the case whose body runs now, to add one to; `undefined` in a hook or outside a case. */
	current(): Set<W> | undefined {
		const test = getTestContext();
		return test === undefined ? undefined : this.#cases.get(test);
	}

	/** Forgets `test`'s waits and answers them, in the order begun (none once forgotten). */
	end(test: TestContext): readonly W[] {
		const waits = [...(this.#cases.get(test) ?? [])];
		this.#cases.delete(test);
		return waits;
	}
}
