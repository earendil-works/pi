// The transcript's page tests' probe: a session worker's object that writes a conversation as Durable would (a fixture
// of entries, a streaming answer through `pi.live`, a run going on, a queued input, inputs by their senders, a
// compaction, a stop, a chat message), so a page test drives the real feed, rows and list without a model; and an entry kind of its
// own, drawn by its renderer.

import type { EntryId, SubmissionId } from "@earendil-works/pi-durable";
import {
	arr,
	bool,
	EpochMs,
	editor,
	int,
	lit,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { transcriptProbePlugin } from "./plugin.ts";

/**
 * A model provider kind (the model provider interface's: the providers plugin lists its model, so a session's agents
 * choose it as they choose any) whose one model, `m1`, answers only once its run is aborted (a run a test stops) or the
 * probe lets it (`letAnswer`).
 */
export const ProbeProvider = transcriptProbePlugin.thing("provider", {
	implements: ModelProvider,
	version: 2,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({}),
});

/** The pi-ai provider id of its model (the probe's own). */
export const PROBE_PROVIDER = "probe" as ProviderTypeId;

/** Its model's definition (pi-ai's `Model`, plain JSON). */
export const PROBE_MODEL = {
	// Its model's id, made here.
	id: "m1" as ModelId,
	name: "m1",
	api: "faux",
	provider: PROBE_PROVIDER,
	baseUrl: "http://localhost:0",
	reasoning: false,
	input: ["text" as const],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
	maxTokens: 16_384,
};

/** The probe's own entry kind: a note from someone, drawn by its renderer. */
export const ProbeNote = transcriptProbePlugin.entry<{ from: string; text: string }>("note");

/**
 * What `seed` writes: `count` entries of the fixture's mix (messages, by `from` as input entries, else Durable's own
 * `pi.user`; answers; tool calls with results).
 */
export const Seed = obj({
	count: int({ min: 1 }),
	images: opt(int({ min: 0 })),
	callsPerTurn: opt(int({ min: 1 })),
	from: opt(InputAuthor),
});

/**
 * What `stream` writes: an answer of `text` arriving in `deltas` growing pieces through `pi.live`, then committed
 * (unless `commit` is false); `thinking`, its thinking, arriving before the text in the same pieces; `startedAt`,
 * its response's start, continues an answer streamed before; `every`, the milliseconds between deltas, paces them from the
 * first (none: as fast as the commits go).
 */
export const Stream = obj({
	text: str(),
	thinking: opt(str()),
	deltas: int({ min: 1 }),
	commit: opt(bool()),
	startedAt: opt(EpochMs),
	every: opt(int({ min: 1 })),
});

/** While held, the runner refuses this session's worker: the route denies its holds with the runner's words. */
export const RefusedWorker = transcriptProbePlugin.remote(
	"refused-worker",
	{
		version: 1,
		params: { session: SessionId },
		hostAddress: () => Server(),
		state: {},
	},
	{ linger: false },
);

/** An id from the worker's committed entries. */
const EntryNumber = int<EntryId>({ min: 1 });

/** The queued reply and status notice a test replaces by the committed entries. */
const Replies = obj({ reply: int<SubmissionId>({ min: 1 }), status: int<SubmissionId>({ min: 1 }) });

/** The probe's object on a session's worker (anyone may hold it: a test's). */
export const TranscriptProbe = transcriptProbePlugin.remote("writer", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		seed: method(Seed),
		/** Old messages separated from the live tail by invisible entries. The addresses for the reveal cases. */
		revealWindow: method(
			obj({}),
			obj({
				first: EntryNumber,
				second: EntryNumber,
				ask: EntryNumber,
				invisible: EntryNumber,
				middle: EntryNumber,
				tail: EntryNumber,
			}),
		),
		/** Writes a purged request, starts a run and queues its reply and status notice. */
		queueReplies: method(obj({}), Replies),
		/** Replaces the queued reply and notice by committed ones, and writes malformed entries beside them. */
		placeReplies: method(Replies),
		/** Writes context markers in order, and returns their committed entry ids in that order. */
		markers: method(
			obj({
				entries: arr(
					union([
						obj({ kind: lit("reset"), text: opt(str()) }),
						obj({ kind: oneOf("manual", "overflow"), text: str() }),
					]),
				),
			}),
			arr(EntryNumber),
		),
		/** A child conversation with the root's prefix up to and including `at`. */
		fork: method(obj({ at: EntryNumber }), ConversationKey),
		stream: method(Stream),
		/** Sets or clears a run going on (`pi.live.run`). */
		busy: method(obj({ on: bool() })),
		/**
		 * Appends a message, with `images` screenshots before its text when given: an input entry by `from` (the sender
		 * block first, as the harness places one), else Durable's own `pi.user`.
		 */
		say: method(obj({ text: str(), images: opt(int({ min: 1 })), from: opt(InputAuthor) })),
		/**
		 * Submits `text` by `from` through Durable: queued while a run goes on (`busy`) as a steer or a follow-up (default).
		 * Returns its item id.
		 */
		queue: method(
			obj({ text: str(), from: InputAuthor, whenBusy: opt(oneOf("steer", "followUp")) }),
			int<SubmissionId>({ min: 1 }),
		),
		/**
		 * Another plugin's message saying `text`, of a kind nothing draws (`probe.foreign`): appended with its model
		 * message, or `queued` as a follow-up input placed as that kind.
		 */
		foreign: method(obj({ text: str(), queued: bool() })),
		/**
		 * A drawn input by `from` (the harness's `inputDraft` with the probe note's kind, its data `{ from: note, text }`),
		 * saying `text`: appended, or `queued` as a follow-up.
		 */
		drawn: method(obj({ from: InputAuthor, note: str(), text: str(), queued: bool() })),
		/**
		 * Starts a compaction (its status in `pi.live.compactions`, as task `task`, else 7; one started while another
		 * runs takes its place), or ends it: its entry appended and its status gone in one commit, as a compaction its
		 * generation owns ends.
		 */
		compaction: method(obj({ step: oneOf("start", "end"), task: opt(int({ min: 1 })) })),
		/** Appends an answer stopped while it was written: `text` so far, its stop reason `aborted`. */
		stopped: method(obj({ text: str() })),
		/** Appends an answer that failed (its stop reason `error`) with `error` as its message. */
		failed: method(obj({ error: str() })),
		/** Appends a probe note (the probe's own entry kind) and an entry of a kind nothing draws. */
		note: method(obj({ from: str(), text: str() })),
		/** Appends a chat message (chat mode, the sessions plugin's `ChatEntry`) by person `from` saying `text`. */
		chat: method(obj({ from: InputAuthor, text: str() })),
		/** Appends a tool call of `tool` with the argument `what` and, when `result` is given, its result. */
		call: method(obj({ tool: str(), what: str(), result: opt(str()), isError: opt(bool()), code: opt(str()) })),
		/**
		 * Appends a call of `tool` with no result and publishes its slot (`pi.live.tools`) with `status` and `output`. With
		 * `startedAt`, the call is the streaming answer's of that start (`stream` with `commit: false`), committed with
		 * `thinking` and `text` as Durable commits it: its generation gone in the same commit.
		 */
		slot: method(
			obj({
				tool: str(),
				what: str(),
				status: str(),
				output: str(),
				thinking: opt(str()),
				text: opt(str()),
				startedAt: opt(EpochMs),
			}),
			str(),
		),
		/** Appends a result of `tool` whose call no entry holds (as one whose call lies above a window). */
		orphan: method(obj({ tool: str(), result: str() })),
		/**
		 * Appends a code mode call running `code` and its result listing the script's nested `calls` (each a tool's name,
		 * its arguments' text and how it ended), as code mode's result details list them.
		 */
		script: method(
			obj({ code: str(), calls: arr(obj({ name: str(), args: str(), status: oneOf("ok", "error", "cancelled") })) }),
		),
		/**
		 * Appends an answer to `conversation` (the main one when left out) that cost `cost` dollars, a tenth of it input,
		 * half output, the rest cache reads and writes, recorded in its `pi.usage` in the same commit as Durable does.
		 * Returns the answer's entry id.
		 */
		spend: method(obj({ conversation: opt(ConversationKey), cost: num({ min: 0 }) }), EntryNumber),
		/** Lets the probe's model answer its oldest waiting request ("released"), or the next one when none waits. */
		letAnswer: method(),
		/**
		 * Settles tool call `toolCall` (from `slot`): its result appended, the slot gone, and the run too unless it `goesOn`
		 * (the agent's next step follows).
		 */
		settle: method(obj({ toolCall: str(), result: str(), goesOn: opt(bool()) })),
	},
});
