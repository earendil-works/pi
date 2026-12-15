// The coding plugin's web facet (target §5, §20): the project kind's look and the coding app, a global app.
// Pi opens with the app from the plugin's starter pass.

import { defineFacet, Pi, Translations } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	appView,
	CodeIcon,
	Components,
	componentOf,
	FolderIcon,
	homePath,
	MakeElsewhere,
	navigate,
	pageHold,
	pluginTitle,
	Recommended,
	workspacePage,
} from "@earendil-works/p4/v1/web";
import { codingRoute, SETTINGS } from "./app-route.ts";
import { CodingAppView } from "./coding-app.tsx";
import { codingCommands, NewSessionHold } from "./commands.tsx";
import { CodingApp, Project, ProjectView } from "./contract.ts";
import {
	CodingRailActions,
	CodingRailRows,
	CodingRailSections,
	RailRowView,
	RailView,
	SessionFrame,
	StartComposer,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import { paneCommands } from "./pane-commands.tsx";
import { codingPlugin } from "./plugin.ts";
import { ProjectMake } from "./project-make.tsx";
import { ProjectScreen } from "./project-screen.tsx";
import { RailRowViewImpl } from "./rail-row-view.tsx";
import { PlacesSection } from "./rail-sections.tsx";
import { RailViewImpl } from "./rail-view.tsx";
import { composeActions, composeRows, composeSections } from "./registries.ts";
import { PlacedSessionFrame } from "./session-frame.tsx";
import { SessionMarkIcon, SessionTime } from "./session-rows.tsx";
import { StartComposerImpl } from "./start-composer.tsx";

export default defineFacet((host, self) => {
	host.serve(CodingRailSections, { compose: composeSections });
	host.serve(CodingRailRows, { compose: composeRows });
	host.serve(CodingRailActions, { compose: composeActions });
	pluginTitle(self, { plugin: codingPlugin.name, title: messages.message("plugin"), icon: CodeIcon });
	workspacePage(self, Project, {
		title: messages.message("project"),
		icon: FolderIcon,
		make: { component: ProjectMake },
		views: [{ id: ProjectView, title: messages.message("projectView"), component: ProjectScreen }],
	});
	appView(self, {
		id: CodingApp,
		title: messages.message("app"),
		icon: CodeIcon,
		component: CodingAppView,
		route: codingRoute,
		// A Settings face opened in the app (a link or a move to a target's Settings from it) shows in its main area.
		settingsPiece: SETTINGS,
		// The chrome's switcher, menu and account its own at both widths: the switcher in its first title bar item on a
		// desktop, at the drawer's head on a phone; the menu at the bar's end; the person at the rail's foot.
		frame: "own",
	});
	self.contribute(CodingRailSections, [{ id: codingPlugin.id("places"), order: 50, section: PlacesSection }]);
	self.contribute(CodingRailRows, [{ kind: SessionWorkspace.name, icon: SessionMarkIcon, line: SessionTime }]);
	self.contribute(Components, [
		componentOf(RailView, RailViewImpl),
		componentOf(RailRowView, RailRowViewImpl),
		componentOf(StartComposer, StartComposerImpl),
		componentOf(SessionFrame, PlacedSessionFrame),
	]);
	// In the coding app, Pi puts sessions and projects first; a project, drawn by any app or its own view, puts sessions
	// first (instructions join when the prompt plugin recommends them); a session, whose configuration kinds are folded,
	// notes.
	self.contribute(Recommended, [
		{ place: Pi, app: CodingApp, kinds: [SessionWorkspace, Project] },
		{ place: Project, kinds: [SessionWorkspace, NotesKind] },
		{ place: SessionWorkspace, kinds: [NotesKind] },
	]);
	// A new session, wherever the page offers one, starts on the app's start screen at its place.
	self.contribute(MakeElsewhere, [
		{
			kind: SessionWorkspace.name,
			open: (place) => navigate(homePath(["~new", place], CodingApp)),
		},
	]);
	codingCommands(self);
	paneCommands(self);
	pageHold(self, NewSessionHold);
	self.contribute(Translations, messages.translations);
});
