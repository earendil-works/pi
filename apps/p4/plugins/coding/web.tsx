// The coding plugin's web facet (target §5, §20): the project kind's look (its make step `ProjectMake`, its view
// `ProjectView`); the coding app, a global app (`appView` with no root; Pi opens with it from the plugin's starter
// pass), its piece `codingRoute`; the app's own registries (`CodingRailSections`, `CodingRailRows`,
// `CodingRailActions`, `CodingSettings`), composed (`registries.ts`), with the plugin's own
// contributions: Active and Places in the rail, the session rows' look; the default views of the rail and the settings
// sheet as the four component tokens' implementations; what "+ New" recommends; its texts.

import { defineFacet, NotesKind, Pi, Plain, SessionWorkspace, Translations } from "@earendil-works/p4/v1";
import {
	appView,
	CodeIcon,
	Components,
	componentOf,
	FolderIcon,
	pluginTitle,
	Recommended,
	workspacePage,
} from "@earendil-works/p4/v1/web";
import { codingRoute } from "./app-route.ts";
import { CodingAppView } from "./coding-app.tsx";
import { CodingApp, Project, ProjectView } from "./contract.ts";
import {
	CodingRailActions,
	CodingRailRows,
	CodingRailSections,
	CodingSettings,
	RailRowView,
	RailView,
	SettingsSectionView,
	SettingsSheet,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import { ProjectMake } from "./project-make.tsx";
import { ProjectScreen } from "./project-screen.tsx";
import { RailRowViewImpl } from "./rail-row-view.tsx";
import { ActiveSection, PlacesSection } from "./rail-sections.tsx";
import { RailViewImpl } from "./rail-view.tsx";
import { composeActions, composeRows, composeSections, composeSettings } from "./registries.ts";
import { SessionMarkIcon, SessionTime } from "./session-rows.tsx";
import { SettingsSectionViewImpl } from "./settings-section-view.tsx";
import { SettingsSheetImpl } from "./settings-sheet.tsx";

export default defineFacet((host, self) => {
	host.serve(CodingRailSections, { compose: composeSections });
	host.serve(CodingRailRows, { compose: composeRows });
	host.serve(CodingRailActions, { compose: composeActions });
	host.serve(CodingSettings, { compose: composeSettings });
	pluginTitle(self, { plugin: codingPlugin.name, title: messages.message("plugin"), Icon: CodeIcon });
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
		route: codingRoute,
	});
	self.contribute(CodingRailSections, [
		// Active draws its own heading: none while there are no active sessions.
		{ id: codingPlugin.id("active"), order: 10, Section: ActiveSection },
		{ id: codingPlugin.id("places"), title: messages.message("places"), order: 50, Section: PlacesSection },
	]);
	self.contribute(CodingRailRows, [{ kind: SessionWorkspace.name, Icon: SessionMarkIcon, Line: SessionTime }]);
	self.contribute(Components, [
		componentOf(RailView, RailViewImpl),
		componentOf(RailRowView, RailRowViewImpl),
		componentOf(SettingsSheet, SettingsSheetImpl),
		componentOf(SettingsSectionView, SettingsSectionViewImpl),
	]);
	// In the coding app, Pi and plain workspaces put projects and sessions first; a project, drawn by any app or its own
	// view, puts sessions first (its rules join when an instructions plugin recommends them).
	self.contribute(Recommended, [
		{ place: Pi, app: CodingApp, kinds: [Project, SessionWorkspace] },
		{ place: Plain, app: CodingApp, kinds: [Project, SessionWorkspace] },
		{ place: Project, kinds: [SessionWorkspace, NotesKind] },
	]);
	self.contribute(Translations, messages.translations);
});
