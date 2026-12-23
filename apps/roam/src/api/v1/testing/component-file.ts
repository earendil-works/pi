// What makes a `.tsx` test file a component test, for what loads one (`testing-register.ts`) and what plans a run of them
// (`scripts/test.ts`): it imports `/v1/testing/component`.

/** Whether the test file whose source is `source` runs in a page (docs/testing.md, "Component tests in a browser"). */
export function isComponentTest(source: string): boolean {
	return /\b(?:from|import)\s*(["'])@earendil-works\/pi-roam\/v1\/testing\/component\1/.test(source);
}
