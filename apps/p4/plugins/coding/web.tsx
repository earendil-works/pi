// The coding plugin's web facet (target §5, §20): the workspace kinds' looks (Coding; a project with its make step,
// `ProjectMake`), the coding app anchored to Coding (`appView`, `root: Coding`, its piece `codingRoute`), its heading
// in the add dialog, and its texts.

import { defineFacet, NotesKind, Pi, Plain, SessionWorkspace, Translations } from "@earendil-works/p4/v1";
import { appView, CodeIcon, FolderIcon, pluginTitle, Recommended, workspacePage } from "@earendil-works/p4/v1/web";
import { codingRoute } from "./app-route.ts";
import { CodingAppView } from "./coding-app.tsx";
import { Coding, CodingApp, Project, ProjectView } from "./contract.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import { ProjectMake } from "./project-make.tsx";
import { ProjectScreen } from "./project-screen.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: codingPlugin.name, title: messages.message("plugin"), Icon: CodeIcon });
	workspacePage(self, Coding, { title: messages.message("coding"), Icon: CodeIcon });
	workspacePage(self, Project, {
		title: messages.message("project"),
		Icon: FolderIcon,
		Make: ProjectMake,
		views: [{ view: ProjectView, title: messages.message("projectView"), View: ProjectScreen }],
	});
	appView(self, {
		app: CodingApp,
		title: messages.message("app"),
		Icon: CodeIcon,
		View: CodingAppView,
		root: Coding,
		route: codingRoute,
	});
	// In the coding app, Pi and plain workspaces put projects and sessions first; a project, drawn by any app or its own
	// view, puts sessions first (its rules join when an instructions plugin recommends them).
	self.contribute(Recommended, [
		{ place: Pi, app: CodingApp, kinds: [Project, SessionWorkspace] },
		{ place: Plain, app: CodingApp, kinds: [Project, SessionWorkspace] },
		{ place: Project, kinds: [SessionWorkspace, NotesKind] },
	]);
	self.contribute(Translations, messages.translations);
});
