// The transcript plugin's contract for web facets (`@earendil-works/pi-roam/v1/web/transcript`, target §18, §19).
// Each page component has its own token, so an app swaps each alone. An entry renderer's data is typed by Durable's
// `defineEntry`, never checked. One entry per entry kind, tool name and part: the first by plugin name wins, a second
// is reported. Tokens, types and registrations only (and the few lines by which `sidePart` hosts an entry): each
// importing plugin bundles a copy, its contexts shared through `namedContext`.

import type { ComposerSuggestionTrigger } from "@earendil-works/elanor-react";
import type { EntryId } from "@earendil-works/pi-durable";
import type {
	Context,
	Entry,
	EpochMs,
	FacetSelf,
	JsonObject,
	JsonValue,
	MessageData,
	SessionId,
	TableItem,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { collect } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor, Location } from "@earendil-works/pi-roam/v1/harness";
import type {
	MentionAvailability,
	MentionScope,
	MentionTypeName,
	MentionWhere,
} from "@earendil-works/pi-roam/v1/mentions";
import type { ImageReference, SendPart, SendTo, WhenBusy } from "@earendil-works/pi-roam/v1/sessions";
import {
	type EntryRecord,
	namedContext,
	type OnPiece,
	type RouteShape,
	type SidePartToken,
	useHostedRoute,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import type { Found, MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import {
	type ComponentType,
	createElement,
	type ReactNode,
	type Ref,
	type RefCallback,
	type RefObject,
	useContext,
} from "react";
import { transcriptPlugin } from "./plugin.ts";
import { transcriptWeb } from "./web-plugin.ts";

// What the session's composer holds first, held ahead by a screen or a press before it mounts.
export { preHoldSessionComposer } from "./composer-ahead.ts";
// A session marked read up to the newest answer a view shows (the reader's `ReadAt`; the mark only rises).
export { useMarkRead } from "./mark-read.ts";
// The same optimistic model pick wherever a view can change a conversation's model.
export { type ModelSetter, useModelChoice } from "./model-choice.ts";

/**
 * What a transcript shows and reports: a session's conversation, and `onShown`, called with the newest answer's time
 * (its model message's) whenever a newer answer than the last reported has been on screen with the page visible. With
 * `onQuote`, each answer has a Quote action that hands its Markdown to the host (which quotes it into its composer
 * through `ComposerHandle.quote`, in the press's handler). With `onPickModel`, a run that ended for want of a model
 * (its model not available any more, or none chosen) offers Pick a model, which calls it (the host opens its
 * composer's model picker, `SessionComposerHandle.pickModel`); nothing switches the model by itself.
 */
export type TranscriptProps = {
	readonly session: SessionId;
	/**
	 * The conversation shown; `undefined` while it is not known yet (a session's main one before A answers): loading.
	 */
	readonly conversation: ConversationKey | undefined;
	/** Reveal this committed entry once in the named conversation, or say it is unavailable. */
	readonly revealEntry?: EntryId | undefined;
	/** Where the exact entry is revealed (`main` by default); moving it to a different pane places it anew. */
	readonly revealPlacement?: "main" | "side";
	readonly onShown?: (answeredAt: EpochMs) => void;
	readonly onQuote?: (quote: Quote) => void;
	readonly onPickModel?: () => void;
};

/** A conversation's transcript: the rows only, with tool cards and entry renderers (the transcript plugin's). */
export const Transcript = transcriptWeb.component<TranscriptProps>("transcript");

/** A committed transcript entry and the caller's rendering of the link to it. */
export type TranscriptEntryLinkProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly entry: EntryId;
	readonly children: (href: string) => ReactNode;
};

/**
 * One provider serves the whole page. Coding supplies the default. To replace it, contribute
 * `componentOf(TranscriptEntryLink, MyLink, { replaces: true })` to `Components`.
 *
 * The caller supplies only committed entries visible to the reader and draws the link. For every such entry,
 * the provider must return `children(href)` synchronously, building the URL from the IDs without fetching data.
 * Search counts each hit and the Inbox offers an action before the link renders, so never skip individual entries.
 * With no provider the token renders nothing. Check `useComponent(TranscriptEntryLink)` before offering an action
 * that requires links.
 */
export const TranscriptEntryLink = transcriptWeb.component<TranscriptEntryLinkProps>("entry-link");

/**
 * What the session's composer takes: the conversation it writes to, and `ref`, which receives the composer's handle
 * (to quote into it, to open its model picker).
 */
export type SessionComposerProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly ref?: Ref<SessionComposerHandle> | undefined;
};

/** What `SessionCommands` takes: the session, and the conversation the view is bound to. */
export type SessionCommandsProps = { readonly session: SessionId; readonly conversation: ConversationKey };

/**
 * The command menu's commands of a session view's side entries (`sidePart`'s `commands`: Browse files, Open terminal,
 * New terminal), for a host with a side area: placed inside its `SessionSideProvider`, their handlers sit in the host's
 * command scope and act on its area. Draws nothing; nothing outside an area (`useSessionSide()` none).
 */
export const SessionCommands = transcriptWeb.component<SessionCommandsProps>("session-commands");

/** What a placing view can do with the session's composer it placed: the field's handle, and its model picker. */
export type SessionComposerHandle = ComposerHandle & {
	/** Opens the footer's model list, as a press of its trigger does; nothing while the reader can't change it. */
	readonly pickModel: () => void;
};

/**
 * The composer wired to the conversation's `submit` and `abort`, with the model and thinking pickers of the session's
 * agent in its footer (a holder of Configure picks; anyone else sees them disabled); nothing for a reader without
 * Send.
 */
export const SessionComposer = transcriptWeb.component<SessionComposerProps>("session-composer");

/**
 * What the session composer's footer row shows, each part its own element: `pickers` (the model and thinking pickers,
 * or the choice as text for a reader who may not change it), `location` (where the conversation works: the sessions
 * plugin's `SessionLocation` as a computer icon, a press moving it for a holder of Configure), `figures` (the context's
 * use and the session's cost), and `BuiltIn`, the built-in row, for a replacement to fall back on.
 */
export type ComposerFooterViewProps = {
	readonly pickers: ReactNode;
	readonly location: ReactNode;
	readonly figures: ReactNode;
	readonly BuiltIn: ComponentType<ComposerFooterViewProps>;
};

/**
 * The session composer's footer row (the built-in: the pickers at its start, the location and the figures at its end).
 * A replacement draws the parts it wants where it wants them, or renders `BuiltIn` with a part left out
 * (`<BuiltIn {...props} location={null} />`).
 */
export const ComposerFooterView = transcriptWeb.component<ComposerFooterViewProps>("composer-footer-view");

/**
 * What an answer's foot gets, the whole row under a finished answer: the data to draw it from (`answer`: its key and
 * its Markdown as the agent wrote it, mentions in their written form, what Copy copies; `time`: when it was answered,
 * `dateTime` for a `<time>` and `label` in the reader's words, `null` where an entry has none; `quote`: quotes it into
 * the host's composer, `null` where the host offers no quoting; `arrived`: it was written in while it showed, so the
 * built-in foot fades in after its last letter), the built-in pieces drawn from that data (`copy`, Elanor's copy button
 * with its tooltip; `quoteButton`; `timeNode`), and `BuiltIn`, the built-in foot. The foot's element, its spacing
 * from the text above and its layout are its own: nothing around it adds any.
 */
export type AnswerFootProps = {
	readonly answer: { readonly key: string; readonly markdown: string };
	readonly time: { readonly dateTime: string; readonly label: string } | null;
	readonly quote: (() => void) | null;
	readonly arrived: boolean;
	readonly copy: ReactNode;
	readonly quoteButton: ReactNode | null;
	readonly timeNode: ReactNode | null;
	readonly BuiltIn: ComponentType<AnswerFootProps>;
};

/**
 * The row under a finished answer in every transcript (the built-in: tight under the text, Copy and Quote small and
 * dimmed until used, the time right after them, fading in after a written-in answer's last letter). A replacement
 * draws the whole row: from the data, from the pieces, or `BuiltIn` with a piece left out
 * (`<BuiltIn {...props} quoteButton={null} />`).
 */
export const AnswerFoot = transcriptWeb.component<AnswerFootProps>("answer-foot");

/**
 * What the composer is placed with. Layout for the placing view: the composer fills its place, its field's frame on
 * the place's edges, as Elanor's composer lines up with the content around it. `--transcript-composer-hang: 1`
 * (inherited) on a place with room at its sides hangs the field out of it by its text inset (Elanor's `--composer-hang`
 * set to its `--composer-text-inset`, 16px), so its text and the footer's line up with the content around it; the
 * conversation's column (`TranscriptColumn`) sets it in a wide view, and a conversation's view places the composer in
 * `TranscriptDock`, in that column. Attributes for the placing view's own rules: `data-composer` on the panel,
 * `data-composer-field` on the field (the frame around the text and its buttons) and `data-composer-footer` on the row
 * below it. On a device worked by touch alone, with the field focused and the on-screen keyboard up (the viewport
 * shorter by it; the panel then carries `data-keyboard-up`): the footer hides (but for the composer's parts' buttons in it, pressed while writing),
 * and `TranscriptDock` leaves out its room below it, so the field stands 6px above the keyboard (the 6px the composer
 * keeps above and below itself). A press of a control inside the composer (a part's button, a notice's ×, Retry or
 * action) keeps the focus in the text, so the keyboard stays up and nothing moves under the tap (a notice's text still
 * selects); both come back at once when the field loses the focus or the keyboard goes down (Android's Back keeps the
 * focus in the field).
 */
export type ComposerProps = {
	/**
	 * The draft's key, chosen by the placing view: a conversation's (`<session>/<conversation>`) or a key of its own
	 * (a new-session screen's). The draft is per person and device, and a page load keeps it.
	 */
	readonly draft: string;
	/**
	 * Where the composer writes: its workspace (a session's own inside one), and in a session its id and conversation.
	 * The completions look there (`@`: its people, its agent, its things), and in the places its chips add.
	 */
	readonly where: MentionWhere;
	/**
	 * Where work happens in `where`'s workspace, given by a host that chose it before a session exists (the start
	 * screen's pill; `null`: This device's home): the completions' files there. Left out: the workspace's own settings.
	 */
	readonly location?: Location | null | undefined;
	/**
	 * The slots of `ComposerParts` it takes: by default all, in a session and on a new-session screen alike (each part
	 * decides from `where` whether it works there); an app's own composer picks. Outside a session,
	 * taking `attach` holds files as pending chips until the send, which hands them over with the message to the session
	 * it makes (`HandOver`): a new-session screen's.
	 */
	readonly slots?: readonly ComposerPart["slot"][] | undefined;
	/** The empty field's words: by default "Message Pi…" (a subagent's composer names it). */
	readonly placeholder?: string | undefined;
	/**
	 * Sends the message: its words and mentions in order (a long paste and a quoted answer as their text), and how it
	 * goes (`SendHow`): Send and Enter steer, Alt+Enter queues it as a follow-up, and in a session (`where.session`)
	 * Send's menu (a right click, a long press) offers both; with `chat`, to the people while chat mode is on, else to
	 * the agent, and Send to Pi / Send to people (Mod+Enter, and Send's menu) the other way. The field empties at once; a rejected
	 * send comes back before what was written since (several in the order they were sent), with the reason above the
	 * field. Until it settles the message lives only in the page (a page load before then loses it). A message holding
	 * files still uploading leaves the field too, and is sent once they landed, as their mentions (one failing puts it
	 * back); one holding a failed upload is not sent. While it waits for its files, the composer says so above the
	 * field with their progress. Outside a session (no `where.session`: a new-session screen), every send comes with
	 * `handOver`: the host makes the session and hands the message over to it (`HandOver`), with its held files (see
	 * `slots`; `parts` name each by its name); a refusal before the handover puts it back here, its files held again,
	 * and an answer without one counts as sent (its held files let go). Read at send time: a new function each render
	 * is fine.
	 */
	readonly send: (parts: readonly SendPart[], how: SendHow, context: Context, handOver?: HandOver) => Promise<unknown>;
	/**
	 * Given while the agent works and the person may stop it: Stop replaces Send while the field is empty, and Escape
	 * stops then (not while something is written). Read when pressed, as `send`.
	 */
	readonly stop?: ((context: Context) => Promise<unknown>) | undefined;
	/**
	 * Whether the session's agent may read each mention now (`Mentions.check`): given where a session's worker is held
	 * already (the session's composer), so asking never starts one. The composer asks 300 ms after its set of mentions
	 * changes (about the subjects in the draft it has no answer for yet), on focus and when `check` arrives or changes
	 * (about every one), and marks a chip the agent can't read. Read when asked, as `send`.
	 */
	readonly check?:
		| ((
				mentions: readonly { readonly type: MentionTypeName; readonly subject: unknown }[],
				context: Context,
		  ) => Promise<readonly MentionAvailability[]>)
		| undefined;
	/**
	 * An event notice from the placing view (a refused model pick), shown above the field after `header` and before the
	 * draft's notices; its × and the next send call `onClose` (read when called: a new function renders nothing).
	 */
	readonly notice?: { readonly text: string; readonly onClose: () => void } | undefined;
	/**
	 * What the placing view shows above the field, in Elanor's `Composer.Header` before the composer's own notices: its
	 * notices among it (Elanor's `Notice`s: a state such as no model to answer, a warning without a ×, its action a
	 * `Notice.Action`). A press on a control in it keeps the focus in the text, as in the composer's own. Memoize it: a
	 * new element renders the composer's root again.
	 */
	readonly header?: ReactNode;
	/**
	 * Items for the row below the field that are not sent (model pickers, figures). Memoize it: a new element renders
	 * the composer's root again.
	 */
	readonly footer?: ReactNode;
	/**
	 * Chat mode, the person's own choice in this composer (given only where people can talk to each other: a session's
	 * main conversation): whether it is on, and its switch. A toggle beside Attach shows and switches it (and
	 * Mod+Shift+Enter in the field); while it is on, a send goes to the people (`SendHow.to`).
	 */
	readonly chat?: ComposerChat | undefined;
	/** Receives this composer's own handle (not another composer's of the same draft), to quote into it. */
	readonly ref?: Ref<ComposerHandle> | undefined;
};

/** How a message goes: how it reaches an agent that is working, and whom it goes to (chat mode: `people`). */
export type SendHow = { readonly whenBusy: WhenBusy; readonly to: SendTo };

/** Chat mode in a composer (see `ComposerProps.chat`): whether it is on, and its switch (one function while it stays). */
export type ComposerChat = { readonly on: boolean; readonly toggle: () => void };

/**
 * Hands a send of a composer outside a session over to `session`, the session the send made (`ComposerProps.send`):
 * from then on the page sends it as that session's main conversation's first message, whatever shows, and the message
 * has left the composer for good. It shows in that conversation's transcript while on its way; its held files upload
 * into that session (where the conversation works) as soon as its main conversation is known, beside its worker's
 * start, their progress and failures that conversation's composer's; a send its composer makes meanwhile goes after
 * it; a failure puts it back into that conversation's draft with why (back into this composer while the session's
 * main conversation isn't known: the session gone, its hold failed). Only the first call counts.
 */
export type HandOver = (session: SessionId) => void;

/** What a placing view can do with the composer it placed. */
export type ComposerHandle = {
	/**
	 * Inserts `quote` at the caret (at the end if the text never had one) and focuses the text after it, also on a
	 * touch screen, as the person asked to reply. Call it in the press's handler: iOS raises the keyboard only for a
	 * focus made there.
	 */
	readonly quote: (quote: Quote) => void;
	/**
	 * Attaches `files` at the caret (after any selected text), as a paste of them would: in a session each uploaded at
	 * once, its chip there meanwhile; outside one held as a pending chip until the send (`ComposerProps.slots`).
	 * `undefined` while the composer can't attach here (no `attach` part, or in a session none that reports one for its
	 * place): a drop zone around it (`AttachDrop`) then shows nothing.
	 */
	readonly attach?: ((files: readonly File[]) => void) | undefined;
	/**
	 * Inserts `value` at the caret (after any selected text), as a composer button's `insert` does (a person's insert,
	 * spaced where the text needs it), and focuses the text after it, but on a touch screen: mentions dropped on the
	 * view (`AttachDrop`).
	 */
	readonly insert: (value: string | readonly ComposerSegment[]) => void;
	/**
	 * Replaces the draft's whole content with `text` (the empty text empties it), the caret at its end, and focuses the
	 * text, but on a touch screen: a prompt a guide puts in the box for the person to send (the onboarding tour's).
	 */
	readonly fill: (text: string) => void;
};

/**
 * What a drop zone takes: the composer the files and mentions go to (its handle, read when they are dragged over),
 * and what it covers: the conversation's view, its transcript and its composer.
 */
export type AttachDropProps = {
	readonly to: RefObject<ComposerHandle | null>;
	readonly children: ReactNode;
};

/**
 * The conversation's view as a drop zone for files (Max's Composer spec, "Files dragged over the view"): while files
 * are dragged over it and its composer can attach (`ComposerHandle.attach`), a scrim over it with "Drop files to
 * attach" in a dashed outline; dropped, they go to the composer at its caret (dropped on the field, Elanor's own drop
 * takes them). Mentions dragged from this page's origin (`dragMentions`, a file's row in the Files pane, a row of the
 * coding rail) show "Drop to mention" the same way and go in as chips at the caret, also dropped on the field. Dragged
 * text shows nothing. It lays its children out as a column filling its place (`data-attach-drop`).
 */
export const AttachDrop = transcriptWeb.component<AttachDropProps>("attach-drop");

/** What stands in the conversation's column. */
export type TranscriptColumnProps = {
	readonly children: ReactNode;
};

/**
 * The conversation's column (Max's Transcript spec, "Column"): `children` at most the medium content width plus the
 * column's padding (832px), centred in their place, padded 12px at each side, 32px where the place is wider than 42rem.
 * The transcript's rows and its dock stand in it; a plugin stands what must line up with them there (the coding app's
 * start composer, so its composer stands where a session's does). Where wide, it sets `--transcript-composer-hang`, so
 * a `Composer` in it hangs its field out by its text inset (its text and the footer's on the keylines), and
 * `--transcript-composer-hang-inset`, the length that field hangs out by: what stands beside the composer and should
 * line up with the field's edges takes `margin-inline: calc(-1 * var(--transcript-composer-hang-inset, 0px))` (none
 * where narrow); a place that sets `--transcript-composer-hang` itself hangs the field but not what stands beside it.
 * It fills its place's width: its host is an inline-size container, so a place sized to its content gives it none.
 */
export const TranscriptColumn = transcriptWeb.component<TranscriptColumnProps>("transcript-column");

/** What goes below a conversation's transcript in its dock: its subagents' bar and its composer. */
export type TranscriptDockProps = {
	readonly children: ReactNode;
};

/**
 * The transcript's dock: the area below the transcript's list that holds `children` (Max's Transcript spec, "Dock"), in
 * the conversation's column (`TranscriptColumn`), so `children` stand on the rows' keylines; in a wide view the
 * composer's field hangs out of it by its text inset (`--transcript-composer-hang`). Its foot is the room below the
 * composer to the window's bottom edge (16px; 24px in a narrow view on a touch screen; the bottom safe area an app's
 * host gives and 6px where that is more; none with an on-screen keyboard up, the field then 6px above it): it carries
 * the chrome's `data-main-foot`, so the host leaves out its own bottom padding. A conversation's view puts it last,
 * after the transcript.
 */
export const TranscriptDock = transcriptWeb.component<TranscriptDockProps>("transcript-dock");

/** What a placing view quotes into the composer (`ComposerHandle.quote`). */
export type Quote =
	/** Markdown quoted in the text (a selection, its code fenced; a note): on its own line, then a new paragraph. */
	| { readonly kind: "text"; readonly markdown: string }
	/**
	 * A whole answer, named by `key`: in the text when short (the composer's rule), else as a quote chip, once per
	 * `key`.
	 */
	| { readonly kind: "answer"; readonly key: string; readonly markdown: string };

/**
 * The composer (see `ComposerProps`), on Elanor's `Composer`: words and chips (mentions of every mention type, long
 * pastes, quoted answers) in one field, with the parts of `ComposerParts`.
 */
export const Composer = transcriptWeb.component<ComposerProps>("composer");

/**
 * Who sent a message that is not the reader's: a person (`name` `undefined` for one a transcript doesn't know: another
 * plugin's message without a renderer), a subagent with what its message is, another agent (another session's agent
 * by its session's name; the session's own, which a transcript names no further: a `pi.user` input is Durable's own),
 * or a plugin's code speaking for no person (a webhook's news), by the name it signs with.
 */
export type MessageSender =
	| { readonly kind: "person"; readonly name: string | undefined }
	| {
			readonly kind: "subagent";
			readonly name: string;
			/** Its conversation: what a press on the sender line opens, where the host opens conversations. */
			readonly conversation: ConversationKey;
			/**
			 * A report's outcome (its answer, its failure, a person's Stop); absent for a message an agent of this
			 * session sent while it works (the main agent's to a subagent, a subagent's to the main agent or a
			 * sibling).
			 */
			readonly outcome?: "answered" | "failed" | "stopped";
	  }
	| { readonly kind: "agent"; readonly title: string | undefined }
	| { readonly kind: "plugin"; readonly name: string };

/** What `WorkingMark` shows: an agent at work (`working`: the comet runs) or at rest (the same cell, still and grey). */
export type WorkingMarkProps = { readonly working: boolean; readonly className?: string };

/**
 * The sign of a working agent, as an icon's size: pi's braille comet, a six-dot cell whose head runs clockwise; at rest
 * the same cell still, so a mark that starts and stops never changes its place or size. The transcript's running line
 * starts with it; a token, so every place drawing an agent's work draws it alike. Decorative: its words say the state.
 */
export const WorkingMark = transcriptWeb.component<WorkingMarkProps>("working-mark");

/**
 * One step of a run, named by `step`, the same while it is written and once it is stored (a `StepsSpot`'s `step`, and
 * its `run` by the run's first step): a call as its card gets it, live while it runs; a thought or
 * (at detail 1) a note as its words. `streaming`: it is still being written (a call: its arguments).
 */
export type RunStep =
	| { readonly kind: "call"; readonly step: string; readonly call: ToolCall; readonly streaming: boolean }
	| { readonly kind: "thought" | "note"; readonly step: string; readonly text: string; readonly streaming: boolean };

/**
 * A run of the agent's work between two texts: whether the agent works on it now, its steps so far in order (a step's
 * object stays while nothing of it changes), when its first began and its newest ended (while the agent works, the newest
 * one's time so far); neither before its first step.
 */
export type Run = {
	readonly working: boolean;
	readonly steps: readonly RunStep[];
	readonly startedAt: EpochMs | undefined;
	readonly endedAt: EpochMs | undefined;
};

/** A run to follow, as `useSyncExternalStore(run.subscribe, run.get)` takes it: at most one change per frame. */
export type RunSource = {
	readonly subscribe: (listener: () => void) => () => void;
	readonly get: () => Run;
};

/** What `RunLine` is placed with. */
export type RunLineProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly run: RunSource;
	/**
	 * Put it on the outermost element you draw: by it the transcript marks an answer of only thinking read, and fades a
	 * waiting line into the answer that takes its place. The line in `children` does both for itself.
	 */
	readonly root: RefCallback<HTMLElement>;
	/** The built-in line, which opens the steps view. */
	readonly children: ReactNode;
};

/**
 * A run's line in the transcript. Built in, it is its `children`; a plugin that draws runs its own way (its steps
 * unfolded in place, say) replaces it and draws `run`, or `children` where it has nothing of its own to show. Keep
 * `children` at one place in what it draws: a line mounted anew no longer rolls. The reader's detail level decides what
 * a run holds: at 3 no stored thoughts (rows of their own), at 4 no stored calls either; one still being written is a
 * step of the run until it is stored.
 */
export const RunLine = transcriptWeb.component<RunLineProps>("run-line");

/**
 * What `RunHead` is placed with. `after`: the entry the run follows (a message to the agent, the answer that ended the
 * run before, a reset or a handoff), none at the conversation's start. In a fork, a run after an entry older than the
 * fork is its origin's.
 */
export type RunHeadProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly after: EntryId | undefined;
};

/**
 * The place above a run of the agent, all it does and says from a message to its answer (`RunLine` draws the parts of it
 * between two texts): a row of its own before the first of it, live and loaded alike. A message the agent takes while it
 * works starts a new head too, though its run goes on. None is built in: without a plugin's there is no such row; one
 * that draws nothing above a run leaves no gap. A run whose start isn't loaded has none. One plugin fills it: a second
 * one's is reported.
 */
export const RunHead = transcriptWeb.component<RunHeadProps>("run-head");

/** What `SenderLine` is placed with, in a `Message.Bubble` before its pictures and text. */
export type SenderLineProps = { readonly sender: MessageSender };

/**
 * Who sent a message that is not the reader's (`Message.Sender`): a person's name; a robot as tall as the letters, then
 * an agent's name. The transcript's own rows place it first in every message not the reader's, from the input entry's
 * author; a token, so every transcript draws senders alike.
 */
export const SenderLine = transcriptWeb.component<SenderLineProps>("sender-line");

/**
 * What `MessageFoot` is placed with: a stored message by its entry, whoever sent it: to the agent (a person's, another
 * agent's, a plugin's), or said to the people here (chat mode). `author`: who sent it, a chat message's its person; the
 * stored value, one object for the entry's life. `undefined` for a message Pi Roam wrote no author of: Durable's own (a
 * hook that has the agent go on) and one of another plugin's entry kind, whose data only that plugin reads.
 */
export type MessageFootProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly entry: EntryId;
	readonly author: InputAuthor | undefined;
};

/**
 * The place under a stored message's bubble, empty as built in: a plugin fills it (what the message cost, say). What it
 * draws stands on the bubble's side, as wide as it is (`align-self: stretch` for the row's whole width), and brings its
 * own spacing. None under a message queued or on its way. One plugin fills it: a second one's is reported.
 */
export const MessageFoot = transcriptWeb.component<MessageFootProps>("message-foot");

/** What `PathChip` is placed with: a path a tool was given or an answer wrote, and its words (left out: the path). */
export type PathChipProps = { readonly path: string; readonly label?: string };

/**
 * A path drawn as an answer draws it (section 18, "An answer's mentions"): the chip of what the conversation's path
 * reader finds it names (a file's or a folder's, opening the Files pane beside the conversation at it), its words as plain text while it is
 * read, where it names nothing and outside a transcript. A tool card's result names its file with it (the write
 * tool's).
 */
export const PathChip = transcriptWeb.component<PathChipProps>("path-chip");

/**
 * What `ThingItem` is placed with: the session the transcript shows (where a thing coming down to it is seen from), the
 * thing, what a call did to it as its card's description says it once the reader sees it (`said`, "Shown", "Made"),
 * and its title for a reader who may not see it (`unseen`, "Showed something", "Made something").
 */
export type ThingItemProps = {
	readonly session: WorkspaceId;
	readonly thing: ThingId;
	readonly said: string;
	readonly unseen: string;
};

/**
 * A thing a tool call made or acted on as an item card (Elanor's `FileCard`): its kind's icon, its name as the reader
 * sees it (a press opens it) and Open, in the session area around the transcript where there is one, else links to it;
 * `unseen` and "Not available" for a reader not let in on it. The thing is located as the reader: where it lives, and
 * from the session only where that refuses. A card's `item` draws it (the agents' `open`, a kind's `make`).
 */
export const ThingItem = transcriptWeb.component<ThingItemProps>("thing-item");

/** What `MessageMention` is placed with: a mention's type, its subject (checked against the type's schema) and label. */
export type MessageMentionProps = {
	readonly type: MentionTypeName;
	readonly subject: JsonValue;
	readonly label: string;
};

/**
 * A mention drawn as a message's words draw it (section 18): the chip of its type, opening what it names as a sent
 * message's chip does, inside a transcript; its words (`@<label>`) outside one, and for a type the page doesn't have or
 * a subject its schema refuses. An entry renderer names a thing or a file with it (an HTML page's send names its page).
 */
export const MessageMention = transcriptWeb.component<MessageMentionProps>("message-mention");

/**
 * What an entry renderer gets: the entry's kind and its data typed by its entry kind (a drawn input's: the plugin's own,
 * its author apart), the entry as Durable placed it (`committed`; `undefined` while a drawn input is queued: it has no
 * id, time or model message yet), and where it is.
 */
export type EntryRendererProps<D extends JsonValue> = {
	readonly entry: { readonly kind: string; readonly data: D };
	readonly committed: EntryRecord | undefined;
	readonly session: SessionId;
	readonly conversation: ConversationKey;
};

/** One entry kind's renderer, as `EntryRenderers` keeps it. */
export type EntryRendererEntry = {
	readonly kind: string;
	readonly component: ComponentType<EntryRendererProps<JsonValue>>;
};

/** Every entry kind's renderer, by kind (the first by plugin name wins a kind; a second is reported). */
export const EntryRenderers = transcriptPlugin.registry<
	readonly EntryRendererEntry[],
	ReadonlyMap<string, TableItem<EntryRendererEntry>>
>("entry-renderers", { version: 1 });

/**
 * Draws the entries of `entry`'s kind with `Render` in every transcript (its data typed by the kind, never checked).
 */
export function entryRenderer<D extends JsonValue>(
	self: FacetSelf,
	entry: Entry<D>,
	Render: ComponentType<EntryRendererProps<D>>,
): void {
	// A renderer is picked by its entry's kind, which types its data (Durable's `defineEntry<D>`): the registry keeps
	// it erased.
	collect(self, EntryRenderers, [{ kind: entry.kind, component: Render as EntryRendererEntry["component"] }]);
}

/** A tool call's state: live from Durable's slots, then from its result entry. */
export type CallStatus = "pending" | "running" | "parked" | "done" | "error" | "interrupted" | "cancelled";

/**
 * A call's arguments: whole, or only a cut text (a settled script keeps its nested calls' arguments cut): never a JSON
 * object, as the whole arguments are whenever they parse as one.
 */
export type CardArgs =
	| { readonly kind: "object"; readonly value: JsonObject }
	| { readonly kind: "cut"; readonly text: string };

/** What `describe`, `running` and `failure` get, for a call and for a script's nested call alike. */
export type CardCall = {
	readonly name: string;
	readonly args: CardArgs;
	readonly status: CallStatus;
	/** The session's id: `useThing(Kind, call.session, thing)` in a card. */
	readonly session: SessionId;
	/**
	 * A settled script's call: what it acted on, as its tool's `subject()` kept it from the call's final arguments (a file
	 * tool's `{ path }`, authoritative over `args`, which are the script's request and may be cut); `null` when the
	 * script's list kept none (a tool without one, a script whose stored list has no subjects). Absent for any other
	 * call: a call of the run, whose `args` are the model's request, and a running script's call, whose `args` are those
	 * it runs with.
	 */
	readonly subject?: JsonObject | null;
};

/** An image a call's result shows: a reference, its bytes loaded when drawn. */
export type ShownImage = ImageReference;

/** A diagnostic a tool recorded (Durable's): its severity, text and code. */
export type ToolDiagnostic = {
	readonly severity: "info" | "warn" | "error";
	readonly message: string;
	readonly code?: string;
};

/**
 * A call as its card's `Item` gets it, a script's or the run's: its card's fields, its output (none for a settled
 * script's call: it keeps none of its calls' output), its live `details` and its error.
 */
export type ItemCall = CardCall & {
	readonly output?: string;
	readonly details?: JsonValue;
	readonly error?: string;
};

/** A script's nested call, as its card shows it. */
export type NestedCall = CardCall & {
	/** Its call's id (Durable's, within its script's call). */
	readonly toolCall: string;
	readonly depth: number;
	readonly output?: string;
	/** Live `details()` while its script runs (a settled script keeps none of its calls' details). */
	readonly details?: JsonValue;
	readonly error?: string;
	readonly durationMs?: number;
};

/** A model's tool call as its card gets it. */
export type ToolCall = CardCall & {
	/** The model's tool call id (pi-ai's). */
	readonly toolCall: string;
	/** Its slot sleeps: a hook's `sleep`, a durable wait. */
	readonly parked?: true;
	/**
	 * Running output, then the result's text: the tool's own, without the diagnostics Durable appends for the model
	 * (they are `diagnostics`).
	 */
	readonly output: string;
	/** Live `details()`, then the result's. */
	readonly details?: JsonValue;
	readonly images: readonly ShownImage[];
	readonly diagnostics: readonly ToolDiagnostic[];
	/** A script's nested calls. */
	readonly calls?: readonly NestedCall[];
	readonly durationMs?: number;
};

/**
 * A card's words for a call: what kind of action (its icon), its verb, what it acts on (a command or a search in the code
 * typeface, else words) and a quiet extra after a middle dot ("12 calls").
 *
 * The verb is the whole line in the reader's language: a verb message given the object as a parameter places it where
 * its language puts it (`messages.message("cardRan", command)` with `object: command`; English "Ran npm test",
 * Japanese "npm test を実行"), and the object is styled there, in place. A verb not given the object (none among its
 * parameters, or its text leaves it out) is followed by the object after a space ("Ran" then "npm test"). A card whose
 * object may be missing gives a verb message of its own for each case ("Edited notes.md" and "Edited"), so no language
 * is left with words that wait for an object.
 */
export type Label = {
	readonly kind: "command" | "search" | "read" | "edit" | "script" | "agent" | "file" | "tool";
	/** The line's words; the object among its parameters places it (see `Label`). */
	readonly verb: MessageData;
	/** What the call acts on, as its verb's parameter it is: drawn in the code typeface for `command` and `search`. */
	readonly object?: string;
	readonly extra?: MessageData;
};

/** Code in a step's detail: its text, and the language it is in (`bash`, `javascript`, `json`) when it is one. */
export type StepCode = { readonly code: string; readonly language?: string };

/**
 * A tool's card in the transcript: its words on a run's line and in the steps view, its result for the reader, and what
 * its step shows opened in the steps view, each optional.
 */
export type ToolCard = {
	/** The call's words in the past tense ("Ran npm test"). */
	describe?(call: CardCall): Label;
	/** Its words while it runs ("Running npm test"); left out: `describe`'s. */
	running?(call: CardCall): Label;
	/**
	 * Its step's second line in the steps view: what came of it (a command's last line, why it failed) or what it was
	 * given (a file's path). A string shows as it is (a path, an output line), a message in the reader's language
	 * ("Image", "Lines 3–20"). Left out: why it failed, else its input's first line when the card gives the input.
	 */
	description?(call: ToolCall): MessageData | string | undefined;
	/** A short word for how it failed: "exit 1". */
	failure?(call: ToolCall): MessageData | undefined;
	/**
	 * The file the call acted on, as the tool was given it (full, or relative to where the conversation works; a read's,
	 * an edit's): its opened step starts with the file's chip (`PathChip`, opening the File pane), and its images are
	 * that file's (a read of a picture), so the picture viewer opens the file too. Left out or `undefined`: none.
	 */
	file?(call: ToolCall): string | undefined;
	/**
	 * Its calls' part of the run's summary: "Wrote 2 notes". `place` is where the part stands among the run's parts,
	 * joined by the transcript's message in the reader's language: `first`, or `later` after another; the transcript
	 * never changes a part's case, so a language whose words change with the place (English: "Ran 4 commands, edited 2
	 * files") says so in its message, given the place as a parameter (`messages.message("wroteNotes", count, place)`).
	 */
	summary?(count: number, place: "first" | "later"): { message: MessageData; count: number };
	/**
	 * Whether the call made something for the reader, shown by `Result` in place, right after the call (the run's line
	 * splits around it); left out: whenever the card has a `Result`. Nothing shows after a turn's answer.
	 */
	hasResult?(call: ToolCall): boolean;
	result?: ComponentType<{ call: ToolCall; inline: boolean }>;
	/**
	 * What the call was given, as code, in its step in the steps view (a command, a script, a file's new content);
	 * `null`: nothing worth showing (a read, whose path is its description). Left out: its arguments as JSON. Not
	 * asked for arguments kept only cut (a settled script's long call): their cut text shows instead.
	 */
	input?(call: ToolCall): StepCode | null;
	/**
	 * The language its text output is in, colored in its step (a read's: its file's, `codeLanguage`); left out or
	 * `undefined`: plain. Not for a failure's error.
	 */
	outputLanguage?(call: ToolCall): string | undefined;
	/**
	 * What its step shows below its input in place of its output (a script's calls). Also drawn for a script's call of
	 * the tool whose arguments are whole and whose card has no `CallDetail`, given as a call of the run: no diagnostics
	 * or images, `details` only while it runs, its error as its output once it failed.
	 */
	detail?: ComponentType<{ call: ToolCall }>;
	/** When a script calls it. */
	callDetail?: ComponentType<{ call: NestedCall }>;
	/**
	 * Its calls also show as rows of their own, for a call people should see without opening anything: a script's call
	 * right after the script's card (besides its place in the script's detail), a top-level call outside its turn's
	 * activity row: once done its `Item` alone, else (running, failed, no `Item`) the call's line as the steps view
	 * shows it. `true` for every call of the tool; a test of a call's arguments for some (a subagent's spawn, not its
	 * other actions).
	 */
	standalone?: true | ((args: CardArgs) => boolean);
	/**
	 * A done `standalone` call's row (Elanor's `FileCard`): what the call made or acted on (the thing shown, the
	 * terminal, the forward, the plugin, the server), saying what happened, with its Open. Only that row draws it: its
	 * step in the steps view keeps `detail` and `CallDetail`.
	 */
	item?: ComponentType<{ call: ItemCall }>;
	/**
	 * Called once for each call of the tool, top-level or a script's, that ends without error while a transcript of its
	 * conversation is shown that saw it running: never for calls already over when the transcript came, so a reload
	 * calls nothing. `side` is the side pane of the session frame around the transcript (`useSessionSide`). An extension
	 * point: no built-in card uses it now (the agents' `open` reaches every page viewing the session by an event).
	 */
	arrived?(call: ArrivedCall, at: { readonly side: SessionSide | undefined }): void;
};

/**
 * A call that ended while its transcript was shown (`ToolCard.arrived`): its arguments, its last `details()` as the
 * transcript saw them (a script's call may end in the same moment as its script, whose result keeps none: then the
 * last ones seen, or none).
 */
export type ArrivedCall = {
	readonly name: string;
	readonly session: SessionId;
	readonly args: JsonObject;
	readonly details: JsonValue | undefined;
};

/** One tool's card, as `ToolCards` keeps it. */
export type ToolCardEntry = { readonly tool: string; readonly card: ToolCard };

/** Every tool's card, by tool name (the first by plugin name wins a name; a second is reported). */
export const ToolCards = transcriptPlugin.registry<
	readonly ToolCardEntry[],
	ReadonlyMap<string, TableItem<ToolCardEntry>>
>("tool-cards", { version: 1 });

/** Gives tool `tool`'s calls the card `card` in every transcript. */
export function toolCard(self: FacetSelf, tool: string, card: ToolCard): void {
	collect(self, ToolCards, [{ tool, card }]);
}

/**
 * What a header item of `SessionParts` gets: the session it shows in, and the conversation the view is bound to (the
 * main one, or a subagent's: what the item acts on, such as the folder it works in).
 */
export type SessionPartProps = { readonly session: SessionId; readonly conversation: ConversationKey };

/**
 * What a side entry's component gets: the session, the conversation the view is bound to (the main one, or a
 * subagent's), and its own piece of the address (after `~side/<part>`).
 */
export type SidePartProps<V> = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly route: ViewRoute<V>;
};

/**
 * What a host renders a side entry with: the session, the conversation the view is bound to, the entry's piece as
 * segments, and where its moves go.
 */
type SideHostProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
};

/**
 * One part a plugin adds to a session view, by its preferred placement: an item in its header, or an entry of its side
 * area (`title` and `Icon` name it in the area's "+" menu and on its tab). `part` is a name the plugin makes, unique
 * across plugins: a side entry's is its token's, which the address carries. A side entry is made by `sidePart`: its
 * `component` parses the piece with the entry's own shape and hands the entry the route, `pieceOf` formats a value of
 * the token's type into a piece, so a host passes segments and never a value, `placement` says where it opens the first
 * time (but where the person adds it to a group, `opens`), `tabs` whether it is one tab or a tab per piece, each
 * titled by `tabTitle` where that names it, and `keepMounted` whether a pane grid keeps it mounted while hidden.
 */
export type SessionPart =
	| { readonly slot: "header"; readonly part: string; readonly component: ComponentType<SessionPartProps> }
	| {
			readonly slot: "side";
			readonly part: string;
			readonly title: MessageData;
			readonly icon: ComponentType;
			readonly component: ComponentType<SideHostProps>;
			/** The piece of `value`, a value of the entry's token's type (`useSessionSide().open` passes one). */
			readonly pieceOf: (value: unknown) => readonly string[];
			/** Where the entry opens the first time (see `SidePlacement`). */
			readonly placement: SidePlacement;
			/** How the person opens it: from the area's "+" `menu`, or only by what opens it (`useSessionSide().open`). */
			readonly opens: SideOpens;
			/** One tab for the entry, or a tab per piece (see `SideTabs`). */
			readonly tabs: SideTabs;
			/** The title of the entry's tab at `piece`: its own (an open file's name), `undefined` for the entry's `title`. */
			readonly tabTitle: (piece: readonly string[]) => string | undefined;
			/** Whether a pane grid keeps it mounted, hidden, while another view shows (see `SideEntry`'s `keepMounted`). */
			readonly keepMounted: boolean;
			/** The tab's name from what the page holds, reported as it changes (see `SideEntry`'s `tabName`). */
			readonly tabName?: ComponentType<SideTabNameHostProps> | undefined;
			/** The entry's command menu handlers, which a host with a side area mounts (`SessionCommands`). */
			readonly commands?: ComponentType<SideCommandsHostProps> | undefined;
	  };

/**
 * What a side entry's commands get (`sidePart`'s `commands`): the session, the conversation the view is bound to, and
 * `open`, which opens the entry in that view's area at `value` (none: where it was, else its start).
 */
export type SideCommandsProps<V> = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly open: (value?: V, options?: SideOpenOptions) => void;
};

/** What a side entry's `tabName` gets: the session, the tab's value, and where to report the name it finds. */
export type SideTabNameProps<V> = {
	readonly session: SessionId;
	readonly value: V;
	readonly onName: (name: string | undefined) => void;
};

/** What a host renders a side entry's `tabName` with: as `SideTabNameProps`, the tab's piece in place of its value. */
type SideTabNameHostProps = {
	readonly session: SessionId;
	readonly piece: readonly string[];
	readonly onName: (name: string | undefined) => void;
};

/** What a host renders a side entry's commands with: as `SideCommandsProps`, the area's opener in place of `open`. */
type SideCommandsHostProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly side: SessionSide;
};

/**
 * How many tabs a side entry has: `one`, its piece moving inside it (the Files pane at its folder), or `each`, a tab per
 * piece (an open file: every file opened is a tab of its own, and opening one already open shows its tab).
 */
export type SideTabs = "one" | "each";

/**
 * How a side entry opens: from the "+" `menu` of the session's area (the Files pane, the terminals), or only by `open`
 * (`useSessionSide().open`: an open file, which the Files pane or a link opens; the menu would open it at nothing).
 */
export type SideOpens = "menu" | "open";

/**
 * Where a side entry opens when it isn't open yet: `beside` the transcript (with the views opened before it), `below`
 * it (a split under the transcript, a terminal's place), or `grouped` (with the entry's other tabs, else in a group of
 * its own split off right beside the transcript: an open file's place, files together next to the chat, the Files pane
 * staying in sight). An entry the person adds from a group's "+" menu goes into that group as a tab; from the
 * transcript's group it is placed from there (`beside` joins the group right of it, if there is one). Where the person
 * moves it afterwards is kept.
 */
export type SidePlacement = "beside" | "below" | "grouped";

/**
 * A side entry as a plugin gives it: its token, its name and icon, its component over the token's value, where it
 * opens (left out: `beside`) and how (left out: `menu`), its tabs (left out: `one`), a tab's own title for a value
 * (left out: always `title`) and whether it stays mounted while hidden (left out: no).
 */
type SideEntry<V> = {
	readonly token: SidePartToken<V>;
	readonly title: MessageData;
	readonly icon: ComponentType;
	readonly component: ComponentType<SidePartProps<V>>;
	readonly placement?: SidePlacement;
	readonly opens?: SideOpens;
	readonly tabs?: SideTabs;
	readonly tabTitle?: (value: V) => string | undefined;
	/**
	 * Whether a pane grid keeps it mounted, hidden, while another view of its group shows (left out: unmounted, mounted
	 * anew when it is back): for an entry costly to draw again (the Changes pane, which reads the repository as it
	 * mounts), at the cost of what it costs while hidden, per open tab.
	 */
	readonly keepMounted?: boolean;
	/**
	 * A tab's name where it comes from what the page holds (a subagent's, from the session's agent thing), reported to
	 * `onName` as it changes (`undefined`: none yet, the `tabTitle` or `title` meanwhile): a component drawing nothing,
	 * mounted beside the tab while it is open. Over `tabTitle` once it reports.
	 */
	readonly tabName?: ComponentType<SideTabNameProps<V>>;
	/**
	 * Its command menu handlers (Browse files, Open terminal), mounted while a view with a side area shows the session
	 * (`SessionCommands`): a component drawing nothing, calling `useCommand`.
	 */
	readonly commands?: ComponentType<SideCommandsProps<V>>;
};

/**
 * A side entry of `SessionParts`: its token, and a component with the shape of its piece (`route`, a `RouteShape` of
 * the token's value); with no shape (no segments of its own), a token of `undefined`.
 */
export function sidePart<V>(entry: SideEntry<V> & { readonly route: RouteShape<V> }): SessionPart;
export function sidePart(
	entry: Omit<SideEntry<undefined>, "tabName"> & { readonly route?: undefined; readonly tabName?: undefined },
): SessionPart;
export function sidePart<V>(entry: SideEntry<V> & { readonly route?: RouteShape<V> }): SessionPart {
	const { component: Entry, route: shape, commands: Commands, tabName: TabName, token } = entry;
	// The entry's route is parsed here, with its own shape, so its one `V` never leaves this function; an entry has no
	// shape only where `V` is `undefined` (the overloads).
	const Hosted = ({ session, conversation, piece, onPiece }: SideHostProps) =>
		createElement(Entry, {
			session,
			conversation,
			route: useHostedRoute(shape, piece, onPiece) as ViewRoute<V>,
		});
	// Its commands open it through the area's opener, typed by this entry's own token.
	const HostedCommands =
		Commands === undefined
			? undefined
			: ({ session, conversation, side }: SideCommandsHostProps) =>
					createElement(Commands, {
						session,
						conversation,
						open: (value?: V, options?: SideOpenOptions) => side.open(token, value, options),
					});
	return {
		slot: "side",
		part: entry.token.part,
		title: entry.title,
		icon: entry.icon,
		component: Hosted,
		// A value `open` passes is typed by this entry's own token: the same `V` as `shape`'s.
		pieceOf: (value) => (shape === undefined ? [] : shape.format(value as V)),
		placement: entry.placement ?? "beside",
		opens: entry.opens ?? "menu",
		tabs: entry.tabs ?? "one",
		keepMounted: entry.keepMounted ?? false,
		tabTitle: (piece) => {
			const title = entry.tabTitle;
			if (title === undefined || shape === undefined) return undefined;
			const parsed = shape.parse(piece);
			return parsed === undefined ? undefined : title(parsed.value);
		},
		commands: HostedCommands,
		// Its tab's name over the piece, parsed with the entry's own shape as its component's route is; none for a piece
		// the shape refuses (the host's title stays).
		tabName:
			TabName === undefined || shape === undefined
				? undefined
				: ({ session, piece, onName }: SideTabNameHostProps) => {
						const parsed = shape.parse(piece);
						return parsed === undefined ? null : createElement(TabName, { session, value: parsed.value, onName });
					},
	};
}

/**
 * A run of a conversation's work in the steps view: the conversation, the run by one of its steps' ids (its first, or
 * the call pressed where calls are rows of their own; a tool call's id, or `t:<time>` for a thought), and the step
 * opened in it (none: the view at the run's end).
 */
export type StepsSpot = { readonly conversation: ConversationKey; readonly run: string; readonly step?: string };

/**
 * The steps view, the transcript's own side entry of `SessionParts`: one run of the agent's work step by step on a
 * timeline, each step opening to its input and output. A press on the run's line opens it there (Elanor's Ticker spec,
 * "Opening the steps").
 */
export const StepsPane = transcriptWeb.sidePart<StepsSpot | undefined>("steps");

/**
 * Every plugin's session parts, in plugin order (by plugin name); a `part` contributed twice keeps the first, the
 * second reported. Each app that shows a session picks from it as it decides: the coding app's session frame shows
 * every header item and every side entry as a view of the session's area, those `opens: "menu"` in its "+" menu.
 */
export const SessionParts = transcriptPlugin.registry<readonly SessionPart[], readonly SessionPart[]>("session-parts", {
	version: 1,
});

/**
 * How a view opens: `focus` (the default) makes it the focused view, named by the address (a history step); `false`
 * leaves the focus and the address alone: the view is placed, active only in a pane other than the focused one, and
 * marked unseen until it is first shown (the phone's strip: a dot). `pending` opens it as the area's pending tab (its
 * title in italics, as a code editor's preview tab): the next pending open takes its place, in place (no step when the
 * pending tab is the one shown), until the person keeps it (a double-click on its tab, a double tap on its chip) or it
 * is opened without `pending`. The area is the person's own on this device, so the pending tab is too.
 */
export type SideOpenOptions = { readonly focus?: boolean; readonly pending?: boolean };

/**
 * What a session area offers what it shows: its key, and open a view in it, a side entry by its token at `value` (none:
 * where it was, else its start), or a thing by its id (seen where it lives, `ThingPlace`, where the reader's `Locate`
 * there lets them in; else from the session where its `Locate` does; a hidden row never counts). A view open already
 * stays where it is; else it goes as a tab into the pane that last took a view other than the transcript, else beside
 * the transcript (a split to its right the first time).
 */
export type SessionSide = {
	/**
	 * The area's key, made by its host once per area and kept for its life: page state of one area keys by it (the steps
	 * marker: a run's line is pressed only where this area's steps view shows it).
	 */
	readonly area: string;
	open<V>(entry: SidePartToken<V>, value?: V, options?: SideOpenOptions): void;
	open(thing: ThingId, options?: SideOpenOptions): void;
};

/**
 * The session area's opener around a component; none outside one. Named: every plugin bundles its own copy of this
 * contract, and the provider (the coding app's frame) and its readers (tool cards, panes) must share one context.
 */
const SessionSideContext = namedContext<SessionSide | undefined>(transcriptPlugin.id("session-side"), undefined);

/** Provides a session area's opener to what it shows (the frame that draws the area). */
export const SessionSideProvider = SessionSideContext.Provider;

/**
 * The session area around the caller (a tool card's "open beside", the agent's `open`): `undefined` outside one, where
 * a session shows without an area (its own view, a hosted view), so the caller offers no opening.
 */
export function useSessionSide(): SessionSide | undefined {
	return useContext(SessionSideContext);
}

/**
 * Opens a subagent's conversation in its tab of the host's area (the subagents plugin's `SubagentPane`), the one way a
 * subagent is viewed; the main conversation's focuses the host's transcript.
 */
export type OpenConversation = (conversation: ConversationKey) => void;

/** The host's conversation opener around a component; none outside one (named, as `SessionSideContext`). */
const OpenConversationContext = namedContext<OpenConversation | undefined>(
	transcriptPlugin.id("open-conversation"),
	undefined,
);

/** Provides the host's conversation opener to what it shows (the transcript's rows and cards, the bar above it). */
export const OpenConversationProvider = OpenConversationContext.Provider;

/**
 * The conversation opener of the host around the caller (a subagent's tool card, the subagents' bar and list):
 * `undefined` outside a host with an area for subagents' tabs (the session's own view has none), so the caller offers
 * no opening.
 */
export function useOpenConversation(): OpenConversation | undefined {
	return useContext(OpenConversationContext);
}

/** What a composer part may insert at the caret: words, and mentions as chips. */
export type ComposerSegment = string | MentionChip;

/** What a composer button is drawn with: where the composer writes, and what it can do there. */
export type ComposerButtonProps = {
	readonly where: MentionWhere;
	/** Inserts `value` at the caret, as a person's insert. */
	readonly insert: (value: string | readonly ComposerSegment[]) => void;
	/** Puts the focus back in the text, at the caret. */
	readonly focus: () => void;
};

/**
 * How a file attached in the composer uploads where the composer's conversation works (an `attach` part's report; a
 * composer outside a session holds its files and hands them over at its send, to the session it made: `HandOver`):
 * `upload` sends `file`, calling `progress` with the bytes sent so far, and answers the mention the file's chip becomes
 * once it landed, or why it failed (`UploadFailure`); it rejects only once `signal` aborts it (the chip removed), and an
 * aborted upload never lands.
 */
export type Attach = {
	readonly upload: (file: File, progress: (sent: number) => void, signal: AbortSignal) => Promise<AttachResult>;
};

/** How an upload of `Attach` ended: landed as a mention (its label the person's name of the file), or failed. */
export type AttachResult =
	| { readonly kind: "landed"; readonly mention: Omit<MentionChip, "id"> }
	| { readonly kind: "failed"; readonly why: UploadFailure };

/**
 * Why an upload failed, as the composer says it (its notice, its chip's tooltip): a message of the attaching plugin
 * saying the whole sentence, the file's name among its values ("report.pdf didn't upload: the connection was lost."),
 * so each language orders the words itself; or a text in the reader's words from elsewhere (a refused call's error),
 * which the composer puts into a sentence of its own with the file's name.
 */
export type UploadFailure = MessageData | string;

/**
 * How files attach where an `attach` part is rendered: not known yet, through `attach`, or not at all, with why in the
 * reader's words, as a sentence ("There is no machine to upload to."): a send handed over to upload there comes back
 * without its files, saying it.
 */
export type AttachReport =
	| { readonly kind: "loading" }
	| { readonly kind: "attach"; readonly attach: Attach }
	| { readonly kind: "none"; readonly why: string };

/**
 * What an `attach` part's component is rendered with, inside the composer while it shows (and where a send outside a
 * session uploads its handed files: `HandOver`): where the composer writes, and where the part reports how files attach
 * there (`none` outside a session, with no machine, without Use). `report` keeps its identity.
 */
export type AttacherProps = {
	readonly where: MentionWhere;
	readonly report: (report: AttachReport) => void;
};

/**
 * What a plain completion's source is rendered with: the query typed after its trigger, where, the composer's own place
 * (`scope`: on a start screen, where the new session will work), and its report.
 */
export type TextSourceProps = {
	readonly query: string;
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	/**
	 * Called per query; a later report for the same query replaces the earlier. Keeps its identity. `Found`'s report
	 * (its `error`: why the search failed, said instead of "Nothing found"), with plain items.
	 */
	readonly report: (
		found: Pick<Found<JsonValue>, "query" | "done" | "error"> & { readonly items: readonly TextItem[] },
	) => void;
};

/** A plain completion: what the list shows of it, its rank (`rankLabel`'s scale), and the text a pick inserts. */
export type TextItem = {
	readonly key: string;
	readonly label: string;
	readonly hint?: string;
	readonly score: number;
	readonly insert: string;
};

/**
 * One contribution to the composer, by the slot it prefers: a button beside Send (`controls`: voice), one in the row
 * below the field (`footer`), one in the row of chips under the composer's frame (`below`: centred, wrapping, all of
 * them at every width; a new session's Show me around, its ideas), completions at a typed trigger (`suggestions`):
 * mention chips of every mention type or of the named ones, or plain text from a source of its own; or how files from
 * the browser attach (`attach`: pasted, dropped or picked with the composer's Attach button, uploaded at once in a
 * session, at the send outside one, the first part in plugin order that reports an `Attach` taking them). Every entry
 * of a slot is used, in plugin order; a composer takes the slots it has room for. The entries of one trigger character
 * merge into one list (its groups in plugin order); one whose character an earlier entry took with another `position`
 * or `spaces` is reported and left out.
 */
export type ComposerPart =
	| { readonly slot: "controls"; readonly part: string; readonly component: ComponentType<ComposerButtonProps> }
	| { readonly slot: "footer"; readonly part: string; readonly component: ComponentType<ComposerButtonProps> }
	| { readonly slot: "below"; readonly part: string; readonly component: ComponentType<ComposerButtonProps> }
	| { readonly slot: "attach"; readonly part: string; readonly component: ComponentType<AttacherProps> }
	| {
			readonly slot: "suggestions";
			readonly part: string;
			readonly trigger: ComposerSuggestionTrigger;
			readonly completes:
				| { readonly kind: "mentions"; readonly types: "all" | readonly MentionTypeName[] }
				| { readonly kind: "text"; readonly title: MessageData; readonly source: ComponentType<TextSourceProps> };
	  };

/** Every plugin's composer parts, by part name in plugin order (the first wins a name; a second is reported). */
export const ComposerParts = transcriptPlugin.registry<
	readonly ComposerPart[],
	ReadonlyMap<string, TableItem<ComposerPart>>
>("composer-parts", { version: 1 });

/** Contributes `part` to every composer that takes its slot. */
export function composerPart(self: FacetSelf, part: ComposerPart): void {
	collect(self, ComposerParts, [part]);
}
