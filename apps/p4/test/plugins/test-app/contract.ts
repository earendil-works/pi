// The test app's workspace kinds (`test/plugins/test-app/`, ERNDL-1254's proof of the route API): an app workspace kind
// declaring its app view (`test-app.app`), a child kind the app shows, one it doesn't, and a second app kind nested
// below the first (`test-app.nested`, its own app). Data only: both facets import it.

import { defineWorkspace, obj } from "@earendil-works/p4/v1";

/** The app's own workspace kind: the workspaces below inherit its app view. */
export const TestApp = defineWorkspace("test-app.app", {
	leaf: false,
	makers: "people",
	input: obj({}),
	app: "test-app.app",
	views: ["test-app.app"],
});

/** A child the app shows. */
export const TestChild = defineWorkspace("test-app.child", {
	leaf: false,
	makers: "people",
	input: obj({}),
	views: ["test-app.child"],
});

/** A child the app doesn't show. */
export const TestOther = defineWorkspace("test-app.other", { leaf: false, makers: "people", input: obj({}) });

/** A second app, which stops the first one's inheritance for itself and below. */
export const TestNested = defineWorkspace("test-app.nested", {
	leaf: false,
	makers: "people",
	input: obj({}),
	app: "test-app.nested",
	views: ["test-app.nested"],
});
