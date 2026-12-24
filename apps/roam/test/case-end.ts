// What a case leaves for its end: its steps run newest first (`atEnd`), so a server closes before the folder it runs in
// is removed; a folder of the case's own (`caseFolder`); and a Pi's compiled code kept outside its data directory
// (`compiledCodeApart`), since a server still writes it once closed.

import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

/** What to run at a case's end. */
type Step = () => unknown;

/** Each case's steps, in the order they were given. */
const steps = new WeakMap<TestContext, Step[]>();

/**
 * Runs `step` at the end of the case `t`, before the steps given earlier (`t.after` runs the earliest first: a folder
 * made before its server went while the server still wrote there). Each runs whatever the ones before it did; what
 * failed fails the case. A case with a step here gives all of its steps here: `t.after` knows nothing of this order.
 */
export function atEnd(t: TestContext, step: Step): void {
	const given = steps.get(t);
	if (given !== undefined) {
		given.push(step);
		return;
	}
	const own = [step];
	steps.set(t, own);
	t.after(async () => {
		const failed: unknown[] = [];
		for (let next = own.pop(); next !== undefined; next = own.pop()) {
			try {
				await next();
			} catch (error) {
				failed.push(error);
			}
		}
		if (failed.length === 1) throw failed[0];
		if (failed.length > 1) throw new AggregateError(failed, "steps at the case's end failed");
	});
}

/** A temporary folder of the case's own (its real path, private), removed at its end. */
export async function caseFolder(t: TestContext, prefix: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
	atEnd(t, () => rm(dir, { recursive: true, force: true }));
	return dir;
}

/**
 * Has the Pi of data directory `dataDir`, not started yet, keep its facets' compiled code in a folder of the run's:
 * Chord's `CodeCache` writes it in the background, also after the server closed, so in a data directory the case then
 * removes, the removal could fail (ENOTEMPTY).
 */
export async function compiledCodeApart(dataDir: string): Promise<void> {
	const cache = join(dataDir, "cache");
	await mkdir(cache, { recursive: true, mode: 0o700 });
	await symlink(await mkdtemp(join(tmpdir(), "pi-roam-code-")), join(cache, "v8"), "junction");
}
