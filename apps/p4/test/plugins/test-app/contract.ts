// The test app's workspace kinds (`test/plugins/test-app/`, the proof of the route API) and its apps' ids: a kind whose
// workspaces open with the app `p4-test-app.app` (its `making` answers it, `server.ts`), a child kind (with a view of
// its own), another kind without views, and a kind whose workspaces open with a second app, `p4-test-app.nested`.
// Data only: both facets import it.

import { obj } from "@earendil-works/p4/v1";
import { testAppPlugin } from "./plugin.ts";

/** The app `p4-test-app.app`, which `TestApp` workspaces open with. */
export const TestAppApp = testAppPlugin.app("app");

/** The app `p4-test-app.nested`, which `TestNested` workspaces open with. */
export const TestNestedApp = testAppPlugin.app("nested");
/** An app that decides whether the chrome shows (`frame: "app"`), not listed. */
export const TestKioskApp = testAppPlugin.app("kiosk");
/** An app that draws the page's top bar and places the account itself (`frame: "own"`), as the coding app, not listed. */
export const TestOwnApp = testAppPlugin.app("own");

/** A kind whose workspaces open with the app `p4-test-app.app`: it and everything below draw in it. */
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
	views: [testAppPlugin.view("child")],
});

/** A kind with no views of its own. */
export const TestOther = testAppPlugin.workspace("other", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A kind whose workspaces open with `p4-test-app.nested`: below one, that app draws. */
export const TestNested = testAppPlugin.workspace("nested", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});
