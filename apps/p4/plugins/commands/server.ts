// The commands plugin on the server: the person's keys (the preference `pi.commands.keys`) and the Pi's
// `keybindings.json` (`pi-keys-server.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { Preferences } from "@earendil-works/p4/v1/server/preferences";
import { Keys } from "./own.ts";
import { servePiKeys } from "./pi-keys-server.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [Keys]);
	servePiKeys(host);
});
