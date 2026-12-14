// The transcript plugin's web facet: the components behind its contract's tokens (`/v1/web/transcript`) (`Transcript`,
// `SessionComposer`, `Composer`, `SenderLine`, `AttachDrop`, `PathChip`), code mode's tool card, the steps view
// (`StepsPane`, its own side entry of a session view: a run's steps, opened by a press on its line), the registries of
// its extension points (`EntryRenderers`, `ToolCards`, `ComposerParts`: one entry per entry kind, tool name and part,
// the first by plugin name, a second reported), the registry of what plugins add to a session view (`SessionParts`, in
// plugin order, each part once), the session's own view (`pi.transcript.session`, on sessions only), the detail level's
// editor on /me (`DetailPicker`), and its texts. What its parts share for the page's life lives here, in the facet (a
// reload of the plugin starts it over): the models of the held conversations, the measured heights of the 8
// conversations shown last, the rows' estimator.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { Components, componentOf, ForumIcon, pluginTitle, StepsIcon, workspaceView } from "@earendil-works/p4/v1/web";
import { preferenceView } from "@earendil-works/p4/v1/web/preferences";
import { PathChipPart } from "./answer-chips.tsx";
import { AttachDropZone } from "./attach-drop.tsx";
import { CODEMODE_TOOL } from "./cards.ts";
import { codemodeWords } from "./codemode-card.ts";
import { MessageComposer } from "./composer.tsx";
import { composerParts } from "./composer-parts.ts";
import { SessionView } from "./contract.ts";
import {
	AttachDrop,
	Composer,
	ComposerParts,
	type EntryRendererEntry,
	EntryRenderers,
	PathChip,
	SenderLine,
	SessionComposer,
	type SessionComposerProps,
	SessionParts,
	type SidePartProps,
	StepsPane,
	type StepsSpot,
	sidePart,
	type ToolCardEntry,
	ToolCards,
	Transcript,
	type TranscriptProps,
	toolCard,
} from "./contract.web.ts";
import { ConversationModels } from "./conversation-model.ts";
import { DetailLevel } from "./detail.ts";
import { DetailPicker } from "./detail-picker.tsx";
import { RowEstimator } from "./list/estimate.ts";
import { KeptHeights } from "./list/heights.ts";
import { FRAMES } from "./live-store.ts";
import { MessageSenderLine } from "./message-sender.tsx";
import { messages } from "./messages.ts";
import { transcriptPlugin } from "./plugin.ts";
import { ScriptDetail } from "./script-detail.tsx";
import { SessionComposerView } from "./session-composer.tsx";
import { composedSessionParts } from "./session-parts.ts";
import { SessionScreen, sessionRoute } from "./session-view.tsx";
import { stepsRoute } from "./steps-route.ts";
import { StepsView } from "./steps-view.tsx";
import { type TranscriptParts, TranscriptView } from "./transcript-view.tsx";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: transcriptPlugin.name, title: messages.message("plugin"), icon: ForumIcon });
	host.serve(EntryRenderers, {
		compose: (table, { report }) => collectedByKey<EntryRendererEntry>(table, (entry) => entry.kind, report),
	});
	host.serve(ToolCards, {
		compose: (table, { report }) => collectedByKey<ToolCardEntry>(table, (entry) => entry.tool, report),
	});
	host.serve(SessionParts, { compose: (table, { report }) => composedSessionParts(table, report) });
	host.serve(ComposerParts, { compose: (table, { report }) => composerParts(table, report) });
	const models = new ConversationModels(FRAMES);
	const parts: TranscriptParts = { models, heights: new KeptHeights(), estimator: new RowEstimator() };
	self.contribute(Components, [
		componentOf(Transcript, (props: TranscriptProps) => <TranscriptView {...props} parts={parts} />),
		componentOf(SessionComposer, (props: SessionComposerProps) => <SessionComposerView {...props} models={models} />),
		componentOf(Composer, MessageComposer),
		componentOf(SenderLine, MessageSenderLine),
		componentOf(AttachDrop, AttachDropZone),
		componentOf(PathChip, PathChipPart),
	]);
	toolCard(self, CODEMODE_TOOL, { ...codemodeWords, detail: ScriptDetail });
	self.contribute(SessionParts, [
		sidePart({
			token: StepsPane,
			title: messages.message("stepsTitle"),
			icon: StepsIcon,
			component: (props: SidePartProps<StepsSpot | undefined>) => <StepsView {...props} models={models} />,
			route: stepsRoute,
			opens: "open",
		}),
	]);
	workspaceView(self, {
		id: SessionView,
		title: messages.message("sessionView"),
		component: SessionScreen,
		route: sessionRoute,
		kinds: [SessionWorkspace],
	});
	self.contribute(Translations, messages.translations);
	preferenceView(self, { preference: DetailLevel, title: messages.message("detail"), component: DetailPicker });
});
