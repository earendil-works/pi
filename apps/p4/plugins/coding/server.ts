// The coding plugin on the server (target §8, §20): Coding, which comes with its fixed coding tools (`coding-kind.ts`;
// its fixed subagents come with ERNDL-1266), the project kind, whose `making` turns its make input into the project's
// fixed Defaults, the app's Selection of active sessions (`views.ts`), and a fresh Pi's one Coding (`starter.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveSelections } from "@earendil-works/p4/v1/server";
import { serveCoding } from "./coding-kind.ts";
import { serveProject } from "./project.ts";
import { serveStarter } from "./starter.ts";
import { ActiveSessions } from "./views.ts";

export default defineFacet((host) => {
	serveCoding(host);
	serveProject(host);
	serveSelections(host, [ActiveSessions]);
	serveStarter(host);
});
