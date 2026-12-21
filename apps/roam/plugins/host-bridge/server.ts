// The host bridge's server facet: contributes the signed-out page's script (`signed-out.ts`, built into
// `signed-out.generated.ts`) to every page's HTML (`spec/README.md`, "Signed out"), and the desktop apps' command
// `pi-look-up` (`pi-look-up.ts`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { servePiLookUp } from "./pi-look-up.ts";
import { hostBridgePlugin } from "./plugin.ts";
import { SIGNED_OUT_SCRIPT } from "./signed-out.generated.ts";

export default defineFacet((host) => {
	contribute(host, hostBridgePlugin.id("signed-out"), (self) => {
		self.contribute(PageHeadScripts, { source: SIGNED_OUT_SCRIPT, when: "signedOut" });
	});
	servePiLookUp(host);
});
