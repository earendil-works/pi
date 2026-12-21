// The test app's workspace kinds (`test/plugins/test-app/`, the proof of the route API) and its apps' ids: a kind whose
// workspaces open with the app `roam-test-app.app` (its `making` answers it, `server.ts`), a child kind (with a view of
// its own), another kind without views, and a kind whose workspaces open with a second app, `roam-test-app.nested`.
// Data only: both facets import it.

import { obj } from "@earendil-works/pi-roam/v1";
import { testAppPlugin } from "./plugin.ts";

/** The app `roam-test-app.app`, which `TestApp` workspaces open with. */
export const TestAppApp = testAppPlugin.app("app");

/** The app `roam-test-app.nested`, which `TestNested` workspaces open with. */
export const TestNestedApp = testAppPlugin.app("nested");
/** An app that decides whether the chrome shows (`chrome: "app"`), not listed. */
export const TestKioskApp = testAppPlugin.app("kiosk");
/** An app filling the title bar with its items, not listed. */
export const TestFilledApp = testAppPlugin.app("filled");

/** A kind whose workspaces open with the app `roam-test-app.app`: it and everything below draw in it. */
export const TestApp = testAppPlugin.workspace("app", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A child with a view of its own. */
export const TestChild = testAppPlugin.workspace("child", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A kind with no views of its own. */
export const TestOther = testAppPlugin.workspace("other", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A kind whose workspaces open with `roam-test-app.nested`: below one, that app draws. */
export const TestNested = testAppPlugin.workspace("nested", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});
