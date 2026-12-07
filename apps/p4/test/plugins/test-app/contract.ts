// The test app's workspace kinds (`test/plugins/test-app/`, the proof of the route API): the root kind of the anchored
// app `p4-test-app.app`, a child kind (with a view of its own), another kind without views, and the root kind of a
// second anchored app nested below the first (`p4-test-app.nested`). Which kind roots which app is the page's
// (`web.tsx`'s `appView`). Data only: both facets import it.

import { obj } from "@earendil-works/p4/v1";
import { testAppPlugin } from "./plugin.ts";

/** The anchored app's root kind: wherever one is on the path, the app `p4-test-app.app` draws. */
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

/** The second anchored app's root kind: below it, `p4-test-app.nested` is the nearest anchored app. */
export const TestNested = testAppPlugin.workspace("nested", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});
