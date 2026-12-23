// What makes a `.tsx` test file a component test, for what loads one (`testing-register.ts`) and what plans a run of them
// (`scripts/test.ts`): it imports `/v1/testing/component`, itself or by a helper of its tests that opens its page.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";

/** Whether the test file at `path` runs in a page (docs/testing.md, "Component tests in a browser"). */
export function isComponentTest(path: string): boolean {
	return path.endsWith(".tsx") && reachesPage(path);
}

/** The answers so far, by path; a module's own while its imports are looked at: no, so two that import each other end. */
const answered = new Map<string, boolean>();

function reachesPage(path: string): boolean {
	const known = answered.get(path);
	if (known !== undefined) return known;
	answered.set(path, false);
	const source = readFileSync(path, "utf8");
	const reaches = importsPage(source) || helpersOf(path, source).some(reachesPage);
	answered.set(path, reaches);
	return reaches;
}

/** Whether `source` imports the page itself. */
export function importsPage(source: string): boolean {
	return /\b(?:from|import)\s*(["'])@earendil-works\/pi-roam\/v1\/testing\/component\1/.test(source);
}

/** The modules under a `test` folder that the module at `path` imports by a relative path: what it tests opens no page. */
function helpersOf(path: string, source: string): readonly string[] {
	return [...source.matchAll(/\b(?:from|import)\s*["'](\.[^"']+\.tsx?)["']/g)]
		.map(([, specifier]) => join(dirname(path), specifier!))
		.filter((file) => file.split(sep).includes("test") && existsSync(file));
}
