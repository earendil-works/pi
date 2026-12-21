// The coding plugin on the server (target §8, §20): the project kind, the app's pins (`pins.ts`: the mark and the
// Selection the rail's Pinned section lists) and Pi opening with the coding app (`starter.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Pinned, PinnedSessions } from "./pins.ts";
import { serveProject } from "./project.ts";
import { serveStarter } from "./starter.ts";

export default defineFacet((host) => {
	serveProject(host);
	serveMarks(host, [Pinned]);
	serveSelections(host, [PinnedSessions]);
	serveStarter(host);
});
