// The Session Info pane's piece of the address (`~side/pi.debug.session-info/<section>[/<conversation>]`): the section
// shown and the conversation it shows, so a reload lands on them and Back returns to the section shown before.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { INFO_SECTIONS, type InfoSection, type InfoSpot } from "./contract.web.ts";

/** The pane's start: its overview, of the conversation the view is bound to. */
export const INFO_START: InfoSpot = { section: "overview" };

/** The pane's route shape: a section, then a conversation's key; none at all is the start. */
export const infoRoute: RouteShape<InfoSpot> = {
	parse: (segments) => {
		const [section, conversation, ...rest] = segments;
		if (section === undefined) return { value: INFO_START, inner: [] };
		// Segments of the address: a trust boundary, checked before they are taken as a section and a key.
		if (rest.length > 0 || !isSection(section)) return undefined;
		if (conversation === undefined) return { value: { section }, inner: [] };
		if (checkValue(ConversationKey, conversation) !== undefined) return undefined;
		return { value: { section, conversation: conversation as ConversationKey }, inner: [] };
	},
	format: ({ section, conversation }) => {
		if (conversation !== undefined) return [section, conversation];
		return section === INFO_START.section ? [] : [section];
	},
};

/** Whether `segment` names a section of the pane. */
function isSection(segment: string): segment is InfoSection {
	return (INFO_SECTIONS as readonly string[]).includes(segment);
}
