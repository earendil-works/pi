// The transcript plugin's web facet: the components behind its contract's tokens (`/v1/web/transcript`).
// What its parts share for the page's life lives here, in the facet (a reload of the plugin starts it over): the
// models of the held conversations and the visits' reveals.

import { collectedByKey, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Components,
	CompressIcon,
	componentOf,
	MoveUpIcon,
	pageHold,
	StepsIcon,
	workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { PathChipPart } from "./answer-chips.tsx";
import { AttachDropZone } from "./attach-drop.tsx";
import { CODEMODE_TOOL } from "./cards.ts";
import { codemodeWords } from "./codemode-card.ts";
import { InColumn } from "./column.tsx";
import { compactCompletion } from "./compact-completion.tsx";
import { MessageComposer } from "./composer.tsx";
import { ComposerFooterImpl } from "./composer-footer.tsx";
import { composerKeys } from "./composer-keys.ts";
import { composerParts } from "./composer-parts.ts";
import { type ContextSpot, contextRoute, NotePane, SummaryPane } from "./context-route.ts";
import { ContextTabName, ContextView } from "./context-view.tsx";
import { SessionView } from "./contract.ts";
import {
	AnswerFoot,
	AttachDrop,
	Composer,
	ComposerFooterView,
	ComposerParts,
	type EntryRendererEntry,
	EntryRenderers,
	MessageMention,
	PathChip,
	RunLine,
	SenderLine,
	SessionCommands,
	SessionComposer,
	type SessionComposerProps,
	SessionParts,
	type SidePartProps,
	StepsPane,
	type StepsSpot,
	sidePart,
	ThingItem,
	type ToolCardEntry,
	ToolCards,
	Transcript,
	TranscriptColumn,
	TranscriptDock,
	type TranscriptProps,
	toolCard,
	WorkingMark,
} from "./contract.web.ts";
import { ConversationModels } from "./conversation-model.ts";
import { DetailLevel } from "./detail.ts";
import { DetailPicker } from "./detail-picker.tsx";
import { TranscriptDockView } from "./dock.tsx";
import { HandedSendsHold } from "./handed-sends.tsx";
import { FRAMES } from "./live-store.ts";
import { MessageMentionPart } from "./mention-chip.tsx";
import { DetailCommandHold, menuCommands } from "./menu-commands.tsx";
import { MessageSenderLine } from "./message-sender.tsx";
import { messages } from "./messages.ts";
import { requestEntries } from "./request-entries.tsx";
import { AnswerFootImpl } from "./rows/answer-foot.tsx";
import { BuiltInRunLine } from "./rows/run-row.tsx";
import { WorkingMarkView } from "./rows/working-mark.tsx";
import { ScriptDetail } from "./script-detail.tsx";
import { SessionCommandsView } from "./session-commands.tsx";
import { SessionComposerView } from "./session-composer.tsx";
import { composedSessionParts } from "./session-parts.ts";
import { SessionScreen, sessionRoute } from "./session-view.tsx";
import { stepsRoute } from "./steps-route.ts";
import { StepsView } from "./steps-view.tsx";
import { ThingItemPart } from "./thing-item.tsx";
import { type TranscriptParts, TranscriptView } from "./transcript-view.tsx";

export default defineFacet((host, self) => {
	host.serve(EntryRenderers, {
		compose: (table, { report }) => collectedByKey<EntryRendererEntry>(table, (entry) => entry.kind, report),
	});
	host.serve(ToolCards, {
		compose: (table, { report }) => collectedByKey<ToolCardEntry>(table, (entry) => entry.tool, report),
	});
	host.serve(SessionParts, { compose: (table, { report }) => composedSessionParts(table, report) });
	host.serve(ComposerParts, { compose: (table, { report }) => composerParts(table, report) });
	const models = new ConversationModels(FRAMES);
	const parts: TranscriptParts = {
		models,
		visits: new Map(),
	};
	self.contribute(Components, [
		componentOf(Transcript, (props: TranscriptProps) => <TranscriptView {...props} parts={parts} />),
		componentOf(SessionComposer, (props: SessionComposerProps) => <SessionComposerView {...props} models={models} />),
		componentOf(Composer, MessageComposer),
		componentOf(ComposerFooterView, ComposerFooterImpl),
		componentOf(AnswerFoot, AnswerFootImpl),
		componentOf(TranscriptColumn, InColumn),
		componentOf(TranscriptDock, TranscriptDockView),
		componentOf(SenderLine, MessageSenderLine),
		componentOf(RunLine, BuiltInRunLine),
		componentOf(WorkingMark, WorkingMarkView),
		componentOf(AttachDrop, AttachDropZone),
		componentOf(SessionCommands, SessionCommandsView),
		componentOf(PathChip, PathChipPart),
		componentOf(ThingItem, ThingItemPart),
		componentOf(MessageMention, MessageMentionPart),
	]);
	toolCard(self, CODEMODE_TOOL, { ...codemodeWords, detail: ScriptDetail });
	requestEntries(self);
	self.contribute(SessionParts, [
		sidePart({
			token: StepsPane,
			title: messages.message("stepsTitle"),
			icon: StepsIcon,
			component: (props: SidePartProps<StepsSpot | undefined>) => <StepsView {...props} models={models} />,
			route: stepsRoute,
			opens: "open",
			// Drawing it again reads the steps anew and drops the scroll and what is open: kept mounted while another view
			// shows.
			keepMounted: true,
		}),
		sidePart({
			token: SummaryPane,
			tabName: (props) => <ContextTabName {...props} title="summaryTab" />,
			title: messages.message("compactionSummary"),
			icon: CompressIcon,
			component: (props: SidePartProps<ContextSpot | undefined>) => (
				<ContextView {...props} kind="pi.compaction" models={models} />
			),
			route: contextRoute,
			opens: "open",
			tabs: "each",
		}),
		sidePart({
			token: NotePane,
			tabName: (props) => <ContextTabName {...props} title="handoffTab" />,
			title: messages.message("handoffNote"),
			icon: MoveUpIcon,
			component: (props: SidePartProps<ContextSpot | undefined>) => (
				<ContextView {...props} kind="pi.reset" models={models} />
			),
			route: contextRoute,
			opens: "open",
			tabs: "each",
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
	composerKeys(self);
	menuCommands(self);
	compactCompletion(self);
	pageHold(self, DetailCommandHold);
	// The sends handed over to the sessions they made, sent by the page: a send goes on when its composer goes.
	pageHold(self, HandedSendsHold);
	preferenceView(self, {
		preference: DetailLevel,
		title: messages.message("detail"),
		group: messages.message("detailGroup"),
		description: messages.message("detailHint"),
		component: DetailPicker,
	});
});
