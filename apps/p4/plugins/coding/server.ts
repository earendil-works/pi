// The coding plugin on the server (target §8, §20): the project kind, whose `making` turns its make input into the
// project's fixed Defaults, the app's Selection of active sessions (`views.ts`), and Pi opening with the coding app
// (`starter.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveSelections } from "@earendil-works/p4/v1/server";
import { serveProject } from "./project.ts";
import { serveStarter } from "./starter.ts";
import { ActiveSessions } from "./views.ts";

export default defineFacet((host) => {
	serveProject(host);
	serveSelections(host, [ActiveSessions]);
	serveStarter(host);
});
