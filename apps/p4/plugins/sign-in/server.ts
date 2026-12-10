// The sign-in plugin on the server: who someone is (ERNDL-1272's core). The sign-ins, their authenticator, link check
// and step for removed persons (`sign-ins.ts`), the flow providers complete (`flow.ts`), the providers' registry and
// routes (`providers.ts`), the owner provider (`owner.ts`), the invite provider (`invite.ts`), a person's own sign-ins
// (`MySignIns`, `mine.ts`), every person's sign-ins counted and ended for the owners (`PeopleSignIns`, `people.ts`) and
// a page signing itself out (`sign-out.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveFlow } from "./flow.ts";
import { serveInvite } from "./invite.ts";
import { serveMine } from "./mine.ts";
import { serveOwner } from "./owner.ts";
import { servePeople } from "./people.ts";
import { serveProviders } from "./providers.ts";
import { serveSignIns } from "./sign-ins.ts";
import { serveSignOut } from "./sign-out.ts";

export default defineFacet((host) => {
	serveSignIns(host);
	serveFlow(host);
	serveProviders(host);
	serveOwner(host);
	serveInvite(host);
	serveMine(host);
	servePeople(host);
	serveSignOut(host);
});
