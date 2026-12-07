// The coding plugin's web facet (target §5, §20): the workspace kinds' looks (Coding; a project with its make step,
// `ProjectMake`), the coding app anchored to Coding (`appView`, `root: Coding`, its piece `codingRoute`), the app's own
// registry for the parts of a session's frame (`CodingSessionParts`, every plugin's entries in Chord's table order),
// its heading in the add dialog, and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { appView, CodeIcon, FolderIcon, pluginTitle, workspacePage } from "@earendil-works/p4/v1/web";
import { CODING_APP } from "./app-id.ts";
import { codingRoute } from "./app-route.ts";
import { CodingApp } from "./coding-app.tsx";
import { Coding, Project } from "./contract.ts";
import { CodingSessionParts } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import { ProjectMake } from "./project-make.tsx";

export default defineFacet((host, self) => {
	host.serve(CodingSessionParts, { compose: (table) => table.flatMap((item) => item.value) });
	pluginTitle(self, { plugin: codingPlugin.name, title: messages.message("plugin"), Icon: CodeIcon });
	workspacePage(self, Coding, { title: messages.message("coding"), Icon: CodeIcon });
	workspacePage(self, Project, { title: messages.message("project"), Icon: FolderIcon, Make: ProjectMake });
	appView(self, {
		app: CODING_APP,
		title: messages.message("app"),
		Icon: CodeIcon,
		View: CodingApp,
		root: Coding,
		route: codingRoute,
	});
	self.contribute(Translations, messages.translations);
});
