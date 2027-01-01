// The coding plugin's web facet (target §5, §20): the project kind's look and the coding app, a global app, with its
// rail's own sections (Search, Pinned, Places, Archive). Pi opens with the app from the plugin's starter pass.

import { defineFacet, Pi, Translations } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	appView,
	CheckRow,
	CodeIcon,
	Components,
	componentOf,
	FolderIcon,
	homePath,
	MakeElsewhere,
	navigate,
	pageHold,
	Recommended,
	useLinks,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { TabMenuActions } from "@earendil-works/pi-roam/v1/web/layout";
import { TranscriptEntryLink, type TranscriptEntryLinkProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { codingRoute, SETTINGS } from "./app-route.ts";
import { CodingAppView } from "./coding-app.tsx";
import { CodingCommandsHold, codingCommands } from "./commands.tsx";
import { CodingApp, PROJECT_SWITCHES, Project, ProjectToolsKind, ProjectView } from "./contract.ts";
import {
	CodingRailActions,
	CodingRailRows,
	CodingRailSections,
	CodingScreenTitle,
	RailFootView,
	RailRowView,
	RailView,
	SessionFrame,
	SessionHere,
	SessionStripView,
	StartComposer,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import { paneCommands } from "./pane-commands.tsx";
import { codingPlugin } from "./plugin.ts";
import { ProjectMake } from "./project-make.tsx";
import { ProjectScreen } from "./project-screen.tsx";
import { RailFootViewImpl } from "./rail-foot-view.tsx";
import { inboxCommand } from "./rail-inbox.tsx";
import { railKeys } from "./rail-keys.ts";
import { PinnedSection } from "./rail-pinned.tsx";
import { RailRowViewImpl } from "./rail-row-view.tsx";
import { SearchSection } from "./rail-search.tsx";
import { ArchiveSection, PlacesSection } from "./rail-sections.tsx";
import { RailViewImpl } from "./rail-view.tsx";
import { composeActions, composeRows, composeSections } from "./registries.ts";
import { CodingScreenTitleImpl } from "./screen-title.tsx";
import { PlacedSessionFrame } from "./session-frame.tsx";
import { SessionHere as SessionHereImpl } from "./session-here.tsx";
import { preholdSession, SessionRowMark, SessionTime } from "./session-rows.tsx";
import { SessionStripViewImpl } from "./session-strip-view.tsx";
import { StartComposerImpl } from "./start-composer.tsx";
import { TAB_ITEMS } from "./tab-items.ts";

export default defineFacet((host, self) => {
	host.serve(CodingRailSections, { compose: composeSections });
	host.serve(CodingRailRows, { compose: composeRows });
	host.serve(CodingRailActions, { compose: composeActions });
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
		// A session's tabs can use the space beside the chrome's items where the bar allows it.
		extendIntoTitleBar: true,
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: codingPlugin.id("search"), order: 2, component: SearchSection },
		{ slot: "body", part: codingPlugin.id("pinned-section"), order: 10, component: PinnedSection },
		{ slot: "body", part: codingPlugin.id("places"), order: 50, component: PlacesSection },
		{ slot: "body", part: codingPlugin.id("archive-section"), order: 90, component: ArchiveSection },
	]);
	self.contribute(CodingRailRows, [
		{ kind: SessionWorkspace.name, mark: SessionRowMark, line: SessionTime, prehold: preholdSession },
	]);
	self.contribute(TabMenuActions, TAB_ITEMS);
	self.contribute(Components, [
		componentOf(RailView, RailViewImpl),
		componentOf(RailRowView, RailRowViewImpl),
		componentOf(RailFootView, RailFootViewImpl),
		componentOf(StartComposer, StartComposerImpl),
		componentOf(SessionFrame, PlacedSessionFrame),
		componentOf(TranscriptEntryLink, CodingTranscriptEntryLink),
		componentOf(SessionHere, SessionHereImpl),
		componentOf(SessionStripView, SessionStripViewImpl),
		componentOf(CodingScreenTitle, CodingScreenTitleImpl),
	]);
	// In the coding app, Pi puts sessions and projects first; a project, drawn by any app or its own view, puts sessions
	// first (instructions join when the prompt plugin recommends them); a session, whose configuration kinds are folded,
	// documents.
	self.contribute(Recommended, [
		{ place: Pi, app: CodingApp, kinds: [SessionWorkspace, Project] },
		{ place: Project, kinds: [SessionWorkspace, DocumentKind] },
		{ place: SessionWorkspace, kinds: [DocumentKind] },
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
	inboxCommand(self);
	railKeys(self);
	pageHold(self, CodingCommandsHold);
	self.contribute(Translations, messages.translations);
	switchesPage(self, ProjectToolsKind, {
		makeRow: CheckRow,
		title: messages.message("projectToolsTitle"),
		icon: FolderIcon,
		switches: PROJECT_SWITCHES,
		note: messages.message("projectToolsNote"),
		hiddenLine: messages.message("projectToolsHidden"),
		labels: {
			make: { label: messages.message("projectToolMake") },
		},
	});
});

/** Reveal an exact entry in its session, including a subagent's conversation in its own tab. */
function CodingTranscriptEntryLink({ session, conversation, entry, children }: TranscriptEntryLinkProps) {
	const links = useLinks();
	const piece = codingRoute.format({ kind: "message", conversation, entry });
	return children(links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece }));
}
