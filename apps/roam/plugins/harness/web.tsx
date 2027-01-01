// The harness plugin on the page: its tool cards in the transcript and their texts, the agent tools' heading in a
// place's Settings, code mode's Settings part and make step, and the places and things tools' page.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	CodeIcon,
	Components,
	componentOf,
	FolderIcon,
	interfaceHeading,
	SmartToyIcon,
	thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { AgentTools } from "./agent-tools-interface.ts";
import { ARCHIVE_CARD, ARCHIVE_TOOL, RESTORE_CARD, RESTORE_TOOL } from "./archive-card.ts";
import { CodemodeKind } from "./codemode-kind.ts";
import { CodemodeMake, CodemodeSettings } from "./codemode-settings.tsx";
import {
	ADD_MEMBER_CARD,
	ADD_MEMBER_TOOL,
	MAKE_GROUP_CARD,
	MAKE_GROUP_TOOL,
	REMOVE_GROUP_CARD,
	REMOVE_GROUP_TOOL,
	REMOVE_MEMBER_CARD,
	REMOVE_MEMBER_TOOL,
	RENAME_GROUP_CARD,
	RENAME_GROUP_TOOL,
} from "./group-cards.ts";
import { HIDE_CARD, HIDE_TOOL, SHOW_THINGS_CARD, SHOW_THINGS_TOOL } from "./hide-cards.ts";
import { INVITE_CARD, INVITE_TOOL, REVOKE_INVITE_CARD, REVOKE_INVITE_TOOL } from "./invite-cards.ts";
import { LimitRowView } from "./limit-row.tsx";
import { ManageDraftView, ManageRowView, ManageSettingView } from "./manage-row.tsx";
import { messages } from "./messages.ts";
import { MOVE_CARD, MOVE_TOOL } from "./move-card.ts";
import { OPEN_CARD } from "./open-card.tsx";
import { OPEN_TOOL } from "./open-shown.ts";
import { PLACES_SWITCHES, PlacesToolsKind } from "./places-kind.ts";
import { REMOVE_CARD, REMOVE_TOOL } from "./remove-card.ts";
import { RENAME_CARD, RENAME_TOOL } from "./rename-card.ts";
import { LimitRow, ManageDraft, ManageRow, ManageSetting } from "./row-tokens.ts";
import {
	SET_PRIVATE_CARD,
	SET_PRIVATE_TOOL,
	SET_ROLE_CARD,
	SET_ROLE_EXTRA_CARD,
	SET_ROLE_EXTRA_TOOL,
	SET_ROLE_TOOL,
	UNSET_ROLE_CARD,
	UNSET_ROLE_TOOL,
} from "./share-cards.ts";
import { switchesPage } from "./tool-switches-page.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [
		componentOf(LimitRow, LimitRowView),
		componentOf(ManageRow, ManageRowView),
		componentOf(ManageSetting, ManageSettingView),
		componentOf(ManageDraft, ManageDraftView),
	]);
	// Every kind giving the agents tools is configuration, shared through its place: no Share on its face.
	interfaceHeading(self, AgentTools, {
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
			things: { heading: messages.message("placesFind"), label: messages.message("placesThings") },
			workspaces: { label: messages.message("placesWorkspaces") },
			open: { label: messages.message("placesOpen"), line: messages.message("placesOpenLine") },
			rename: {
				heading: messages.message("placesOrganize"),
				label: messages.message("placesRename"),
				line: messages.message("placesRenameLine"),
			},
			remove: { label: messages.message("placesRemove"), line: messages.message("placesRemoveLine") },
			archive: { label: messages.message("placesArchive") },
			restore: { label: messages.message("placesRestore") },
			archived: { label: messages.message("placesArchived") },
			move: { label: messages.message("placesMove") },
			preview_move: {
				label: messages.message("placesPreviewMove"),
				line: messages.message("placesPreviewMoveLine"),
			},
			hide: { label: messages.message("placesHide"), line: messages.message("placesHideLine") },
			show_things: { label: messages.message("placesShowThings"), line: messages.message("placesShowThingsLine") },
			roles: { heading: messages.message("placesAccess"), label: messages.message("placesRoles") },
			candidates: { label: messages.message("placesCandidates") },
			set_role: { label: messages.message("placesSetRole"), line: messages.message("placesSetRoleLine") },
			set_role_extra: { label: messages.message("placesSetRoleExtra") },
			unset_role: { label: messages.message("placesUnsetRole") },
			set_private: {
				label: messages.message("placesSetPrivate"),
				line: messages.message("placesSetPrivateLine"),
			},
			preview_private: {
				label: messages.message("placesPreviewPrivate"),
				line: messages.message("placesPreviewPrivateLine"),
			},
			invite: {
				heading: messages.message("placesLinks"),
				label: messages.message("placesInvite"),
				line: messages.message("placesInviteLine"),
			},
			preview_invite: {
				label: messages.message("placesPreviewInvite"),
				line: messages.message("placesPreviewInviteLine"),
			},
			invites: { label: messages.message("placesInvites") },
			invite_link: { label: messages.message("placesInviteLink") },
			revoke_invite: { label: messages.message("placesRevokeInvite") },
			groups: { heading: messages.message("placesMembership"), label: messages.message("placesGroups") },
			group: { label: messages.message("placesGroup") },
			make_group: { label: messages.message("placesMakeGroup") },
			rename_group: { label: messages.message("placesRenameGroup") },
			remove_group: {
				label: messages.message("placesRemoveGroup"),
				line: messages.message("placesRemoveGroupLine"),
			},
			add_member: { label: messages.message("placesAddMember") },
			remove_member: { label: messages.message("placesRemoveMember") },
			ask: { heading: messages.message("placesQuestions"), label: messages.message("placesAsk") },
			ask_elevation: {
				label: messages.message("placesAskElevation"),
				line: messages.message("placesAskElevationLine"),
			},
			drop_elevation: { label: messages.message("placesDropElevation") },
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
	toolCard(self, HIDE_TOOL, HIDE_CARD);
	toolCard(self, SHOW_THINGS_TOOL, SHOW_THINGS_CARD);
	toolCard(self, SET_ROLE_TOOL, SET_ROLE_CARD);
	toolCard(self, SET_ROLE_EXTRA_TOOL, SET_ROLE_EXTRA_CARD);
	toolCard(self, UNSET_ROLE_TOOL, UNSET_ROLE_CARD);
	toolCard(self, SET_PRIVATE_TOOL, SET_PRIVATE_CARD);
	toolCard(self, INVITE_TOOL, INVITE_CARD);
	toolCard(self, REVOKE_INVITE_TOOL, REVOKE_INVITE_CARD);
	toolCard(self, MAKE_GROUP_TOOL, MAKE_GROUP_CARD);
	toolCard(self, RENAME_GROUP_TOOL, RENAME_GROUP_CARD);
	toolCard(self, REMOVE_GROUP_TOOL, REMOVE_GROUP_CARD);
	toolCard(self, ADD_MEMBER_TOOL, ADD_MEMBER_CARD);
	toolCard(self, REMOVE_MEMBER_TOOL, REMOVE_MEMBER_CARD);
});
