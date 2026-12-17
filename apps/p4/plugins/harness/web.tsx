// The harness plugin on the page: its tool cards in the transcript and their texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { toolCard } from "@earendil-works/p4/v1/web/transcript";
import { ARCHIVE_CARD, ARCHIVE_TOOL, RESTORE_CARD, RESTORE_TOOL } from "./archive-card.ts";
import { HANDOFF_CARD } from "./handoff-card.ts";
import { messages } from "./messages.ts";
import { MOVE_CARD, MOVE_TOOL } from "./move-card.ts";
import { OPEN_CARD } from "./open-card.tsx";
import { OPEN_TOOL } from "./open-shown.ts";
import { HISTORY_HANDOFF_TOOL } from "./own.ts";
import { REMOVE_CARD, REMOVE_TOOL } from "./remove-card.ts";
import { RENAME_CARD, RENAME_TOOL } from "./rename-card.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	toolCard(self, HISTORY_HANDOFF_TOOL, HANDOFF_CARD);
	toolCard(self, OPEN_TOOL, OPEN_CARD);
	toolCard(self, RENAME_TOOL, RENAME_CARD);
	toolCard(self, REMOVE_TOOL, REMOVE_CARD);
	toolCard(self, ARCHIVE_TOOL, ARCHIVE_CARD);
	toolCard(self, RESTORE_TOOL, RESTORE_CARD);
	toolCard(self, MOVE_TOOL, MOVE_CARD);
});
