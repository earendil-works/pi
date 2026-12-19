// The harness plugin on the page: its tool cards in the transcript and their texts, the agent tools' heading in a
// place's Settings, code mode's Settings part and make step, and the places and things tools' page.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { CheckRow, CodeIcon, FolderIcon, interfaceHeading, SmartToyIcon, thingPage } from "@earendil-works/p4/v1/web";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { AgentToolsV1 } from "./agent-tools-interface.ts";
import { ARCHIVE_CARD, ARCHIVE_TOOL, RESTORE_CARD, RESTORE_TOOL } from "./archive-card.ts";
import { CodemodeKind } from "./codemode-kind.ts";
import { CodemodeMake, CodemodeSettings } from "./codemode-settings.tsx";
import { messages } from "./messages.ts";
import { MOVE_CARD, MOVE_TOOL } from "./move-card.ts";
import { OPEN_CARD } from "./open-card.tsx";
import { OPEN_TOOL } from "./open-shown.ts";
import { PLACES_SWITCHES, PlacesToolsKind } from "./places-kind.ts";
import { REMOVE_CARD, REMOVE_TOOL } from "./remove-card.ts";
import { RENAME_CARD, RENAME_TOOL } from "./rename-card.ts";
import { switchesPage } from "./tool-switches-page.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// Every kind giving the agents tools is configuration, shared through its place: no Share on its face.
	interfaceHeading(self, AgentToolsV1, {
		title: messages.message("agentTools"),
		icon: SmartToyIcon,
		face: { share: false },
	});
	thingPage(self, CodemodeKind, {
		title: messages.message("codemodeTitle"),
		icon: CodeIcon,
		views: [],
		configuration: true,
		make: { component: CodemodeMake },
		settings: { component: CodemodeSettings },
		hiddenLine: messages.message("codemodeHidden"),
	});
	switchesPage(self, PlacesToolsKind, {
		makeRow: CheckRow,
		title: messages.message("placesTitle"),
		icon: FolderIcon,
		switches: PLACES_SWITCHES,
		note: messages.message("placesNote"),
		hiddenLine: messages.message("placesHidden"),
		labels: {
			things: { label: messages.message("placesThings") },
			workspaces: { label: messages.message("placesWorkspaces") },
			open: { label: messages.message("placesOpen"), line: messages.message("placesOpenLine") },
			rename: { label: messages.message("placesRename"), line: messages.message("placesRenameLine") },
			remove: { label: messages.message("placesRemove"), line: messages.message("placesRemoveLine") },
			archive: { label: messages.message("placesArchive") },
			restore: { label: messages.message("placesRestore") },
			move: { label: messages.message("placesMove") },
			preview_move: {
				label: messages.message("placesPreviewMove"),
				line: messages.message("placesPreviewMoveLine"),
			},
			ask: { label: messages.message("placesAsk") },
			ask_role: { label: messages.message("placesAskRole"), line: messages.message("placesAskRoleLine") },
			request: { label: messages.message("placesRequest") },
			request_schema: { label: messages.message("placesRequestSchema") },
			requests: { label: messages.message("placesRequests") },
			withdraw: { label: messages.message("placesWithdraw") },
		},
	});
	toolCard(self, OPEN_TOOL, OPEN_CARD);
	toolCard(self, RENAME_TOOL, RENAME_CARD);
	toolCard(self, REMOVE_TOOL, REMOVE_CARD);
	toolCard(self, ARCHIVE_TOOL, ARCHIVE_CARD);
	toolCard(self, RESTORE_TOOL, RESTORE_CARD);
	toolCard(self, MOVE_TOOL, MOVE_CARD);
});
