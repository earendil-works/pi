// The sign-in plugin on the server: who someone is.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveDeviceLinks } from "./device-link.ts";
import { serveFlow } from "./flow.ts";
import { serveHomeScreen } from "./home-screen.ts";
import { serveInvite } from "./invite.ts";
import { serveMine } from "./mine.ts";
import { serveNames } from "./names.ts";
import { serveOwner } from "./owner.ts";
import { servePeople } from "./people.ts";
import { serveProviders } from "./providers.ts";
import { serveRelayed } from "./relayed.ts";
import { serveSignIns } from "./sign-ins.ts";
import { serveSignOut } from "./sign-out.ts";

export default defineFacet((host) => {
	serveSignIns(host);
	serveNames(host);
	serveFlow(host);
	serveProviders(host);
	serveRelayed(host);
	serveOwner(host);
	serveDeviceLinks(host);
	serveHomeScreen(host);
	serveInvite(host);
	serveMine(host);
	servePeople(host);
	serveSignOut(host);
});
