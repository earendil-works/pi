// The sign-in plugin on the server: who someone is (ERNDL-1272's core). The sign-ins, their authenticator, link check
// and sign-outs (`sign-ins.ts`), the flow providers complete (`flow.ts`), the providers' registry and routes
// (`providers.ts`), and the owner provider (`owner.ts`). Invites (the `invite` provider) are ERNDL-1247's.

import { defineFacet } from "@earendil-works/p4/v1";
import { serveFlow } from "./flow.ts";
import { serveOwner } from "./owner.ts";
import { serveProviders } from "./providers.ts";
import { serveSignIns } from "./sign-ins.ts";

export default defineFacet((host) => {
	serveSignIns(host);
	serveFlow(host);
	serveProviders(host);
	serveOwner(host);
});
