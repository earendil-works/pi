// The host bridge plugin's server facet: the signed-out page's script (`signed-out.ts`, built into
// `signed-out-script.ts`), contributed to every page's HTML, where the base runs it while the page holds no sign-in
// and no plugin runs, so the page's host learns it is signed out (ERNDL-1474, section 6).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { SignedOutPageScripts } from "@earendil-works/p4/v1/server";
import { SIGNED_OUT_SCRIPT } from "./signed-out-script.ts";

export default defineFacet((host) => {
	contribute(host, "host-bridge.signed-out", (self) => {
		self.contribute(SignedOutPageScripts, { source: SIGNED_OUT_SCRIPT });
	});
});
