// The mutation checks' runners (testing.md rule 12; `test/mutate.ts`) name files that exist: a rule's file and the test
// files that must catch it, quoted as paths under `apps/p4`. A runner naming a moved test file has a baseline that
// fails, so none of its mutations can be judged; this catches the move where the suite runs, not when a runner does.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

/** This checkout's `apps/p4`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The mutation runners under `dir`: files named `mutations.ts` or `*-mutations.ts`. */
function runners(dir: string): string[] {
	return readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : runners(path);
		return /(^|-)mutations\.ts$/.test(entry.name) ? [path] : [];
	});
}

it("every path a mutation runner names exists", () => {
	const found = [...runners("plugins"), ...runners("test")];
	assert.ok(found.length > 20, `the runners found: ${found.length}`);
	const missing = found.flatMap((runner) =>
		[...readFileSync(join(APP, runner), "utf8").matchAll(/"((?:plugins|test|src|bench)\/[^"\s]+\.tsx?)"/g)]
			.map(([, path]) => path!)
			.filter((path) => !existsSync(join(APP, path)))
			.map((path) => `${runner} -> ${path}`),
	);
	assert.deepEqual(missing, []);
});
