// The start of a component test's page: what the test process calls (`stage.ts`), after React's render hook.

import { installRenderHook } from "../page/renders.ts";

installRenderHook();

try {
	// The API before any module of the base, as the page's entry loads them (the base's modules import one another).
	await import("@earendil-works/pi-roam/v1");
	await import("@earendil-works/pi-roam/v1/web");
	await import("../../../../web/web-modules.ts");
	const { endSuites, loadFile, runCase, runHooks, stuck } = await import("./page-tests.ts");
	Object.assign(globalThis, { __piTests: { endSuites, loadFile, runCase, runHooks, stuck } });
} catch (error) {
	// The test process waits for one or the other.
	Object.assign(globalThis, { __piStartFailed: error instanceof Error ? error.stack : String(error) });
}
