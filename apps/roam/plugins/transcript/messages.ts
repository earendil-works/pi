// The transcript plugin's texts people see, in the reader's language.

import { formatBytes, formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { transcriptPlugin } from "./plugin.ts";

// Module constants: `formatTime` caches its formatter per language and options object.
/** A time of day, 24-hour, as Max's Message spec has it: 14:05. */
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
// The figures' numbers: tokens short (980, 9.3K, 128K, 1.1M), dollars ($0.031, $12.40, $100, $1.2K), a share (99%).
const TOKENS: Intl.NumberFormatOptions = {
	notation: "compact",
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
};
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 0 };
const KILODOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	notation: "compact",
	maximumFractionDigits: 1,
};
const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const FRACTION: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumSignificantDigits: 2 };
const PERCENT: Intl.NumberFormatOptions = { style: "percent" };
const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** `why` ending as a sentence does: a reason given as words gets its full stop, one given as a sentence keeps its own. */
function sentence(why: string): string {
	return /[.!?]$/.test(why) ? why : `${why}.`;
}

/** An amount as exact as it is worth reading: "$12.40", "$0.031", "$0.00". */
function exactDollars(amount: number): string {
	return formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);
}

/** The transcript plugin's texts, by key. */
export const messages = transcriptPlugin.messages({
	en: {
		sessionView: "Conversation",
		denied: "You can't read this conversation.",
		missing: "This conversation isn't here.",
		messageUnavailable: "This message is unavailable.",
		/** Where the composer goes when the session's agent thing isn't there for the reader (no reason given). */
		composerUnavailable: "You can't send to this conversation here.",
		loading: "Loading…",
		loadingConversation: "Loading the conversation…",
		earlier: "Earlier messages",
		loadingEarlier: "Loading earlier messages…",
		start: "Start of conversation",
		gap: "Load more",
		/** A load that failed: the conversation's view, an earlier page, a gap's page; each with Retry. */
		conversationFailed: "Couldn't load the conversation.",
		revealFailed: "Couldn't load this message.",
		findingMessage: "Finding message…",
		earlierFailed: "Couldn't load earlier messages.",
		gapFailed: "Couldn't load these messages.",
		toEnd: "Scroll to the end",
		copyAnswer: "Copy answer",
		copied: "Copied",
		thought: "Thought",
		/** At detail 1, an answer's text that calls follow, a step of its run. */
		note: "Note",
		compacted: "Context compacted",
		handoff: "Context handed off",
		// A settled compaction's or handoff's marker as a button: its words, then what it opens.
		viewSummaryLabel: "Context compacted, view summary",
		viewNoteLabel: "Context handed off, view note",
		compactionSummary: "Compaction summary",
		handoffNote: "Handoff note",
		summaryTab: (entry: number) => `Summary #${entry}`,
		handoffTab: (entry: number) => `Handoff #${entry}`,
		reset: "New context",
		compacting: "Compacting context…",
		/** A running compaction's marker's one control, and its accessible name. */
		cancelCompaction: "Cancel",
		cancelCompactionLabel: "Cancel compaction",
		stopped: "Stopped",
		answerFailed: "The answer failed",
		runFailed: "The run ended without an answer",
		pickModel: "Pick a model",
		/**
		 * A run's summary's part for a tool without its own: its name and count ("Used web_fetch 3 times"); `place`: the
		 * first of the parts, or a later one ("…, used web_fetch").
		 */
		used: (tool: string, count: number, place: "first" | "later") =>
			`${place === "first" ? "Used" : "used"} ${tool}${count === 1 ? "" : ` ${formatNumber(count)} times`}`,
		failures: (count: number) => (count === 1 ? "1 failed" : `${formatNumber(count)} failed`),
		/** A run's line: before its first step, a thought being written, the count of its steps, its time. */
		working: "Working…",
		thinking: "Thinking…",
		steps: (count: number) => (count === 1 ? "1 step" : `${count} steps`),
		/** How long a step's call ran: milliseconds below a second, tenths below ten, then whole seconds and minutes. */
		stepTime: (ms: number) =>
			ms < 1000
				? `${Math.round(ms)}ms`
				: ms < 10_000
					? `${(Math.floor(ms / 100) / 10).toFixed(1)}s`
					: ms < 60_000
						? `${Math.floor(ms / 1000)}s`
						: `${Math.floor(ms / 60_000)}m ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}s`,
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`,
		/**
		 * A run's summary: its parts joined, each as its own message wrote it for its place ("Ran 4 commands" first,
		 * "edited 2 files" later): "Ran 4 commands, edited 2 files".
		 */
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `Running ${tool}`,
		statusParked: "Waiting",
		statusError: "Failed",
		statusInterrupted: "Interrupted",
		statusCancelled: "Canceled",
		ranScript: "Ran a script",
		runningScript: "Running a script",
		questionAsked: "Agent asked a question",
		questionAsking: "Asking a question",
		elevationAsked: "Agent asked for Admin",
		elevationAsking: "Asking for Admin",
		elevationDropped: "Agent gave up Admin",
		elevationDropping: "Giving up Admin",
		elevationEndedPlain: "The agent's Admin ended",
		elevationExpired: (place: string) => `The agent's Admin at ${place} ended: its time ran out`,
		elevationTakenBack: (place: string) => `The agent's Admin at ${place} was taken back`,
		elevationTakenBackBy: (place: string, by: string) => `${by} took back the agent's Admin at ${place}`,
		elevationRemoved: (place: string) => `The agent's Admin at ${place} ended: the place was deleted`,
		thingRequested: "Agent asked for a thing",
		thingRequesting: "Asking for a thing",
		questionReply: "Question reply",
		questionResolved: "Question answered",
		questionDeclined: "Question declined",
		questionExpired: "Question expired",
		questionClosed: "Question closed",
		requestReply: "Request update",
		requestStatusResolved: "Request resolved",
		requestStatusDeclined: "Declined",
		requestStatusExpired: "Expired",
		requestStatusClosed: "Closed",
		// A settlement's words, as the message of the person who settled it: a choice's label, or that it was answered.
		answerYes: "Yes",
		answerNo: "No",
		answerAllow: "Allow",
		settledAnswered: "Answered",
		settledApproved: "Approved",
		/** Code mode's part of a run's summary, first or later among its parts (`used`). */
		ranScripts: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Ran" : "ran"} ${count === 1 ? "a script" : `${formatNumber(count)} scripts`}`,
		scriptCalls: (count: number, failed: number) =>
			`${count === 1 ? "1 call" : `${count} calls`}${failed === 0 ? "" : `, ${failed} failed`}`,
		script: "Script",
		output: "Output",
		/** The steps view: its title, what it says without a run, a step's sections. */
		stepsTitle: "Steps",
		stepsEmpty: "Press a run of the agent's work in the transcript to see its steps.",
		/** A run the steps view's address names that the loaded entries don't hold: further back, or not there. */
		runFurther: "This run is further back in the conversation.",
		loadEarlier: "Load earlier messages",
		runGone: "This run isn't in this conversation.",
		input: "Input",
		error: "Error",
		images: (count: number): string => (count === 1 ? "Image" : "Images"),
		noOutput: "No output.",
		outputNotKept: "This call's output isn't kept after it ends.",
		runningNow: "Running…",
		copy: "Copy",
		/** The detail level in the person's own modal route: its group, its title, what it means and each level's name. */
		detailGroup: "Transcript",
		detail: "Detail level",
		detailHint: "How much of each turn the transcript shows",
		detailLevel: (level: number): string =>
			level === 1 ? "Answers only" : level === 2 ? "Standard" : level === 3 ? "With thinking" : "Every step",
		message: "Message",
		placeholder: "Message Pi…",
		placeholderTo: (name: string) => `Message ${name}…`,
		// The composer's field in chat mode: its messages go to the people here.
		placeholderChat: "Message the people here… @Pi asks Pi",
		// Chat mode's switch beside Attach (`chat-toggle.tsx`): its name, and its tooltip on and off.
		chatMode: "Chat mode",
		chatModeOn: "Chat mode on: messages go to the people here. Mention @Pi to ask Pi.",
		chatModeOff: "Chat mode off: messages go to Pi.",
		// Below a chat message in the transcript: said to the people here, not to Pi.
		chatMessage: "Chat",
		// Above the composer's field while some model is offered here and none is chosen.
		noModelChosen: "No model is chosen",
		// The action of the notice above the composer while no model answers: it opens the model picker.
		chooseModel: "Choose model",
		// Above an archived subagent's composer: a send brings it back.
		restoresSubagent: "Sending restores this subagent",
		send: "Send",
		// Send's menu: how the message reaches an agent that is working (at its next step, or once its run ended).
		steer: "Steer",
		queue: "Queue",
		// Send's menu with chat mode: the message the other way from the mode's.
		sendToPi: "Send to Pi",
		sendToPeople: "Send to people",
		stop: "Stop",
		/** The composer's keys as the keys editor lists them (`composer-keys.ts`). */
		sendCommand: "Send message",
		queueCommand: "Queue message",
		sendOtherCommand: "Send to Pi in chat mode, to people otherwise",
		chatModeCommand: "Turn chat mode on or off",
		stopCommand: "Stop the agent",
		// The command menu's commands (`menu-commands.tsx`).
		stopRun: "Stop run",
		detailCommand: "Detail level…",
		// Compact context… (`menu-commands.tsx`): its page's heading, asking for the query (as Rename session's does),
		// and its one item, the query its instructions (pi's word: `/compact [instructions]`).
		compactCommand: "Compact context…",
		compactTitle: "Custom instructions for the summary (optional)",
		compactNow: "Compact now",
		compactWith: (instructions: string) => `Compact with: ${instructions}`,
		// The composer's own commands in its `/` list (`compact-completion.tsx`): their group, `/compact`'s hint.
		commandsTitle: "Commands",
		// pi's own words for `/compact` in its `/` list.
		compactHint: "[instructions] · Manually compact the session context",
		close: "Close",
		draftNotSaved: "This draft can't be saved on this device: the browser's storage is full or turned off.",
		suggestions: "Suggestions",
		nothingFound: "Nothing found",
		searching: "Searching…",
		// A folder's arrow in the suggestions: a press, or Tab, goes into it instead of mentioning it.
		goInto: "Go into this folder",
		more: "More",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}, ${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}, ${what}: ${warning}`,
		// Said after the words a type's own chip shows, which name it first: what it is.
		mentionOpensAfter: (what: string) => `, ${what}`,
		mentionOpensAfterWarned: (what: string, warning: string) => `, ${what}: ${warning}`,
		unavailable: "Pi can't read this",
		notRead: "Pi couldn't read this",
		pasted: "Pasted",
		pastedText: "pasted text",
		lines: (count: number) => `${count} lines`,
		quoted: "Quoted response:",
		quotedShort: "Quote:",
		quotedResponse: "quoted response",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}, ${description}, selected. Press ${key} to remove it`,
		chipRemoved: (name: string) => `Removed ${name}`,
		quote: "Quote",
		/** A file attached from this browser (`uploads.ts`): its chip's place, its look while it goes, the notices. */
		upload: "Upload",
		uploadedFile: "file",
		attach: "Attach files",
		uploading: (name: string) => `Uploading ${name}`,
		/** A file held until the send (a new session's composer): its size in its chip, and its tooltip. */
		fileSize: (bytes: number) => formatBytes(bytes),
		uploadsAtSend: "Uploads when you send",
		/** A send waiting on its files, above the field, and how far they went. */
		sendingOnce: (files: number) =>
			files === 1 ? "Sending once the file has uploaded" : `Sending once ${formatNumber(files)} files have uploaded`,
		/** Why a send's files didn't upload where it went: nothing there takes files (said alone, as a sentence). */
		attachNothing: "Nothing here takes files.",
		/**
		 * A new session's first message on its way, in its transcript (`handed-sends.tsx`): its files uploading, then sent;
		 * and why it came back unsent.
		 */
		handedUploading: "Uploading files…",
		handedSending: "Sending…",
		handedNotSent: "The session was made, but this message couldn't be sent to it.",
		/**
		 * A failed upload (its notice, its chip's tooltip) whose attaching plugin gave a text from elsewhere, not a
		 * message of its own (`UploadFailure`): `why`, a sentence or words, follows as a sentence of its own.
		 */
		didntUpload: (name: string, why: string) => `${name} didn't upload. ${sentence(why)}`,
		/** The failed uploads' sentences (each `didntUpload` or its plugin's message) as one notice, in their order. */
		uploadsFailed: (sentences: readonly string[]) => sentences.join(" "),
		retry: "Retry",
		/**
		 * A failed upload's Retry once where it went is gone (its part left, another plugin gives a part of that name, or
		 * another part attaches now).
		 */
		uploadGone: (name: string) =>
			`${name} didn't upload: where it was uploading is no longer available here. Attach it again.`,
		/** A send holding uploads the code before a reload of the plugin started, still under way: it didn't go. */
		uploadStranded: (names: readonly string[]) =>
			names.length === 1
				? `Not sent: ${names[0]} started uploading before an update. Send once it has landed, or remove it.`
				: `Not sent: ${LIST.format(names)} started uploading before an update. Send once they have landed, or remove them.`,
		/** A send holding files the code before a reload of the plugin held: this code never had them. */
		uploadUnheld: (names: readonly string[]) =>
			names.length === 1
				? `Not sent: ${names[0]} was attached before an update. Attach it again, or remove it.`
				: `Not sent: ${LIST.format(names)} were attached before an update. Attach them again, or remove them.`,
		leftOut: (names: readonly string[], limit: string) =>
			`${names.length === 1 ? "1 file wasn't" : `${formatNumber(names.length)} files weren't`} attached: ${LIST.format(
				names.map((name) => `${name} is larger than ${limit}`),
			)}.`,
		dropFiles: "Drop files to attach",
		dropMentions: "Drop to mention",
		modelRefused: (name: string, reason: string) => `${name} wasn't chosen: ${reason}`,
		levelRefused: (level: string, reason: string) => `Thinking level ${level} wasn't set: ${reason}`,
		/**
		 * When a message was sent (`message-time.ts`): the time today, Yesterday, the weekday, the day, each with the
		 * time.
		 */
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `Yesterday ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)}, ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)}, ${formatTime(at, CLOCK)}`,
		/** The reader's own message (its `aria-label`). */
		you: "You",
		messageRole: "message",
		someone: "Someone",
		anAgent: "Agent",
		subagentFailed: (name: string) => `${name} · failed`,
		openSubagent: (name: string) => `Open ${name}`,
		subagentStopped: (name: string) => `${name} · stopped`,
		showMore: "Show more",
		showLess: "Show less",
		imageOf: (index: number, count: number) => `Image ${index} of ${count}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		/** A picture whose bytes couldn't be had, on its cell with Retry. */
		pictureFailed: "Couldn't load the picture.",
		/** The picture viewer: where the picture is, its buttons. */
		pictureCount: (index: number, count: number) => `${formatNumber(index)} of ${formatNumber(count)}`,
		pictureActions: "Actions",
		pictureDownload: "Download",
		pictureOpen: "Open in tab",
		/** An answer's path a press found naming nothing: its tooltip. */
		/** A path's chip pressed: several entries end in it, or none. */
		pathChoose: "Which one?",
		pathNotFound: (path: string, folder: string) => `Nothing named ${path} in ${folder} or below.`,
		pathNotThere: (path: string) => `${path} isn't there.`,
		pathPartial: "The folder is large: the search may have missed some.",
		/** A thing's item card (`ThingItem`): its button, and its words for a reader not let in on it. */
		itemOpen: (name: string) => `Open ${name}`,
		itemNotAvailable: "Not available",
		pictureClose: "Close",
		picturePrevious: "Previous image",
		pictureNext: "Next image",
		queuedSteer: "Queued (steer)",
		queuedFollowUp: "Queued (follow-up)",
		/** The reader's own queued message: back into the composer, or dropped; and when it was no longer queued. */
		editQueued: "Edit",
		sendNowQueued: "Send now",
		cancelQueued: "Cancel",
		queuedGone: "That message was no longer queued.",
		/** The figures below the composer: how full the context is, its size after the tokens used ("9.3K/128K"). */
		contextSize: (size: number | null) => `/${size === null ? "–" : formatNumber(size, TOKENS)}`,
		/** The context figure's name for assistive technology. */
		contextFigureName: (used: number, size: number | null) =>
			size === null
				? `Context: ${formatNumber(used)} tokens`
				: `Context: ${formatNumber(used)} of ${formatNumber(size)} tokens used`,
		contextName: "Context",
		/** The context figure's name while its size isn't known: the measure is in an answer not loaded yet. */
		contextUnknownName: "Context: not known until earlier messages load",
		contextShare: (share: number) => `${formatNumber(share, PERCENT)} used`,
		contextUsed: "Used",
		contextFree: "Free",
		contextOf: (size: number) => `of ${formatNumber(size, TOKENS)}`,
		tokenCount: (count: number) => formatNumber(count, TOKENS),
		/** The newest request's cache hit rate ("CH 99%"; no request yet: "CH –"). */
		cacheFigure: (rate: number | null) => `CH ${rate === null ? "–" : formatNumber(rate, PERCENT)}`,
		cacheFigureName: (rate: number | null) =>
			rate === null ? "Cache hit rate: no request yet" : `Cache hit rate: ${formatNumber(rate, PERCENT)}`,
		cacheName: "Cache hit rate",
		cacheTitle: "Cache hit rate, last request",
		cacheRead: "From the cache",
		cacheWritten: "Written to it",
		cacheMissed: "Not cached",
		cacheConversation: "This conversation",
		share: (share: number) => formatNumber(share, PERCENT),
		costLessThan: (amount: number) => `<${formatNumber(amount, CENTS)}`,
		costCents: (amount: number) => formatNumber(amount, CENTS),
		costDollars: (amount: number) => formatNumber(amount, DOLLARS),
		costCompact: (amount: number) => formatNumber(amount, KILODOLLARS),
		/** The session's cost: the main conversation's, every subagent's and their tools'. */
		costFigureName: (amount: number) => `Cost of this session: ${exactDollars(amount)}`,
		costName: "Cost",
		costTitle: "Cost, this session",
		/** The cost popover filtered to one agent (`costAgents`' rows): its name. */
		costAgentTitle: (name: string) => `Cost, ${name}`,
		costAgents: "By agent",
		/** The first of `costAgents`' rows: the whole session again. */
		costSession: "Session",
		costMain: "Main",
		/** The agent the view shows, among `costAgents`. */
		costHere: "this one",
		costInput: "Input",
		costOutput: "Output",
		costCacheRead: "Cache reads",
		costCacheWrite: "Cache writes",
		costLast: "Last answer",
		/** An amount as exact as it is worth reading (`exactDollars`). */
		money: (amount: number) => exactDollars(amount),
		noFigure: "–",
	},
});

/** The footer's short cost. Switch to whole dollars when rounding to cents would first show $100.00. */
export function costFigure(t: ReturnType<typeof messages.in>, amount: number): string {
	if (amount > 0 && amount < 0.01) return t("costLessThan", 0.01);
	if (amount < 99.995) return t("costCents", amount);
	if (amount < 1_000) return t("costDollars", amount);
	return t("costCompact", amount);
}
