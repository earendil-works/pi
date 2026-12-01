// The sign-in plugin on the server: who someone is (ERNDL-1272's core). The sign-ins, their authenticator, link check
// and sign-outs (`sign-ins.ts`), the flow providers complete (`flow.ts`), the providers' registry and routes
// (`providers.ts`), the owner provider (`owner.ts`) and the invite provider (`invite.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveFlow } from "./flow.ts";
import { serveInvite } from "./invite.ts";
import { serveOwner } from "./owner.ts";
import { serveProviders } from "./providers.ts";
import { serveSignIns } from "./sign-ins.ts";

export default defineFacet((host) => {
	serveSignIns(host);
	serveFlow(host);
	serveProviders(host);
	serveOwner(host);
	serveInvite(host);
});
