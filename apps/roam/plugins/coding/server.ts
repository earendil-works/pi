// The coding plugin on the server (target §8, §20): the project kind, the app's pins (`pins.ts`: the mark and the
// Selection the rail's Pinned section lists) and Pi opening with the coding app (`starter.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { PROJECT_SWITCHES, ProjectToolsKind } from "./contract.ts";
import { Hidden, HiddenSessions } from "./hidden.ts";
import { Pinned, PinnedSessions } from "./pins.ts";
import { codingPlugin } from "./plugin.ts";
import { serveProject } from "./project.ts";
import { serveStarter } from "./starter.ts";

/** The project tools' switches, a value per thing (`switchesValue`). */
const ProjectToolSwitches = codingPlugin.thingValue(
	ProjectToolsKind,
	"project-tools-switches",
	switchesValue(PROJECT_SWITCHES),
);

export default defineFacet((host) => {
	serveToolSwitches(host, ProjectToolsKind, PROJECT_SWITCHES, ProjectToolSwitches);
	serveProject(host);
	serveMarks(host, [Pinned, Hidden]);
	serveSelections(host, [PinnedSessions, HiddenSessions]);
	serveStarter(host);
});
