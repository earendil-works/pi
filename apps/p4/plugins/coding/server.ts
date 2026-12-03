// The coding plugin on the server (target §8, §20): Coding, which comes with no thing of its own yet (its fixed coding
// tools come with ERNDL-1268, its fixed subagents with ERNDL-1266: a fixed thing whose kind isn't registered refuses
// the make), the project kind, whose `making` turns its make input into the project's fixed Defaults, the app's
// Selection of active sessions (`views.ts`), and a fresh Pi's one Coding (`starter.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveSelections, workspaceServer } from "@earendil-works/p4/v1/server";
import { Coding } from "./contract.ts";
import { serveProject } from "./project.ts";
import { serveStarter } from "./starter.ts";
import { ActiveSessions } from "./views.ts";

export default defineFacet((host) => {
	workspaceServer(host, Coding, {});
	serveProject(host);
	serveSelections(host, [ActiveSessions]);
	serveStarter(host);
});
