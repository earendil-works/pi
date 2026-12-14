// The transcript on the server: it declares the person's detail level (`DetailLevel`), the one preference it owns.

import { defineFacet } from "@earendil-works/p4/v1";
import { Preferences } from "@earendil-works/p4/v1/server/preferences";
import { DetailLevel } from "./detail.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [DetailLevel]);
});
