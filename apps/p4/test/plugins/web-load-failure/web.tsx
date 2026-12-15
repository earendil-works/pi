// A web facet that builds and fails to load in the page (`test/plugin-reports.test.ts`): its setup throws, as a script
// calling a name its host package doesn't export throws where it runs.

import { defineFacet } from "@earendil-works/p4/v1";

export default defineFacet(() => {
	throw new Error("web-load-failure: broken in the page");
});
