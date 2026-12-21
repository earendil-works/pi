// The commands plugin on the server: the person's keys (the preference `pi.commands.keys`), and the Pi's and the device
// policy's `keybindings.json`, declared to the config reader (`own.server.ts`) and served (`pi-keys-server.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ConfigFiles } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { KeybindingsFile } from "./own.server.ts";
import { Keys } from "./own.ts";
import { servePiKeys } from "./pi-keys-server.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [Keys]);
	self.contribute(ConfigFiles, [KeybindingsFile]);
	servePiKeys(host);
});
