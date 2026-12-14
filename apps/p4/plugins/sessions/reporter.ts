// The reporter on a session's worker (target §9, "A is served on the server"; Durable §5.6, §8.2, §9.1, §9.3): what the
// session's agents do, from Durable's committed state, sent to the server as `OwnAgent.report`. It follows, with one
// synchronous observer per reported conversation that only records (`advance`), each conversation's view: its run
// (`pi.live`), its newest entry (the conversation's last activity, a top-level conversation's newest message and final
// answer (`finalAnswer`: never a step of a run)) and the model its agent uses (`pi.agent`); and the open harness's
// deadline (its earliest sleep), and the session's settings (a move changes where a conversation works). The main
// conversation (the settings' `main`: followed again when it moves) is always reported, and each subagent the settings
// name (the agent thing's registry: a conversation's choices with a `name`); one that leaves is reported ended and its
// observer detached. A conversation is reported once observed (its attachment answered, or a change came first, which
// is the newer view: Durable §9.1), never with a made-up state before. Whether a conversation is top-level comes from
// its record (no owner), never from its id. Where each works is the harness's resolution, read again only after a
// settings change or a run starting or ending (a run pins it), and only outside the observers. It sends on a change of
// what a report carries (field by field: streamed partials and tool output change none of it), one report at a time,
// the changes since the last applied one folded into the next; a worker's first report, the next after `sendWhole` and
// the next after a report whose answer didn't arrive (applied or not: unknown) are whole. The fence's `seq` is the
// server's: a reporter that starts again on the same worker (a reload of this facet) counts from 1, is answered
// `behind` with the row's `seq`, and goes on after it with a whole report (the rule at `fence`, `store.ts`). The next
// wake is reported for the server's start pass (a worker stays up while a sleep is armed: the harness counts it busy);
// `stale` can't come from the worker the base records and is reported; `gone` (the agent thing went) ends it.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	type EpochMs,
	epochNow,
	epochOf,
	type FacetHost,
	NO_TIME,
	type P4Principal,
	type Reference,
	type RegistryValue,
	reportError,
	untilAborted,
} from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId, type ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/p4/v1/providers";
import {
	type ConversationView,
	LiveDoc,
	type LiveState,
	type Message,
	type WatchCall,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import {
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	type SessionSettings as Settings,
} from "@earendil-works/p4/v1/worker/harness";
import type { ConversationInfo, LocationOrNull, ModelChoiceOrNull, RunState } from "./contract.ts";
import { OwnAgent, type Report } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

/** Serves the reporter on `host`. */
export function serveReporter(host: FacetHost<P4Principal>): void {
	contribute(host, sessionsPlugin.id("reporter"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harnesses = self.registry(SessionHarness);
		// The main conversation and the subagents, and a move (a conversation's location, or the session's for those
		// following it): all in the settings.
		const settings = self.registry(SessionSettings);
		const own = self.get(OwnAgent, { session: runtime.value.session });
		self.onLive(async (ctx) => {
			const reporter = new Reporter(own, settings, ctx);
			const opened = await harnesses.watch(ctx);
			const admitted = await own.state.watch(ctx);
			const followed = await settings.watch(ctx);
			try {
				opened.start(async () => reporter.attach(harnesses.value));
				// Who is followed again; each conversation's location is read again at the next report (`#located`).
				followed.start(async () => reporter.sync());
				// Admitted again (a restore, a reconnect): what waited is sent.
				admitted.start(async (call) => {
					if (call.kind === "value" && call.value.kind === "live") reporter.changed();
				});
				reporter.attach(harnesses.value);
				await untilAborted(ctx);
			} finally {
				reporter.close();
				await Promise.all([opened.stop(), admitted.stop(), followed.stop()]);
			}
		});
	});
}

/** What the reporter saw of one conversation. */
type Seen = {
	readonly key: ConversationKey;
	name: string;
	/**
	 * Whether it was observed: its attachment answered, or a change came before it did (Durable §9.1). Until then it is
	 * in no report: its run, model and times are unknown, never an idle stand-in.
	 */
	observed: boolean;
	/** No owner: a top-level conversation, whose newest message and answer are the session's. */
	topLevel: boolean;
	model: ModelChoiceOrNull;
	run: RunState;
	/** When its current run was first seen busy (`NO_TIME`: not busy). */
	startedAt: EpochMs;
	/** Its newest entry's time (`NO_TIME`: none with a time yet). */
	lastActivityAt: EpochMs;
	/** Its newest final answer's time (`finalAnswer`). */
	answeredAt: EpochMs;
	/** Where it works, as last resolved, with the reporter's `moves` then (resolved again once they moved on). */
	location: { readonly moves: number; readonly value: LocationOrNull } | undefined;
	/** Its row as the next report carries it (`undefined`: changed since, built again at the next report). */
	info: ConversationInfo | undefined;
};

/** One followed conversation: what was seen, and how to stop following it. */
type Followed = { readonly seen: Seen; readonly detach: () => void };

/** What the server last applied (the comparison base of a changes report). */
type Applied = {
	readonly run: RunState;
	readonly busy: number;
	readonly conversations: ReadonlyMap<ConversationKey, ConversationInfo>;
	readonly lastMessageAt: EpochMs;
	readonly answeredAt: EpochMs;
	/** The earliest sleep's deadline (`null`: none). */
	readonly wakeAt: EpochMs | null;
};

/**
 * The reporter of one worker (see the file's head). Exported for its tests, which drive it with a harness and an
 * agent thing of their own.
 */
export class Reporter {
	readonly #own: Reference<typeof OwnAgent>;
	readonly #settings: RegistryValue<Settings | undefined | null>;
	readonly #context: Context;
	#harness: OpenHarness | undefined;
	/** Stops the watch of the open harness's deadline. */
	#stopDeadline: (() => void) | undefined;
	readonly #followed = new Map<ConversationKey, Followed>();
	/**
	 * Counts the changes that may move where conversations work: a settings change, a run starting or ending (a run
	 * pins its location; an owner's pin is its followers' too). A location resolved at an older count is read again.
	 */
	#moves = 0;
	#applied: Applied | undefined;
	#seq = 0;
	#whole = true;
	#sending = false;
	#dirty = false;
	#gone = false;

	constructor(
		own: Reference<typeof OwnAgent>,
		settings: RegistryValue<Settings | undefined | null>,
		context: Context,
	) {
		this.#own = own;
		this.#settings = settings;
		this.#context = context;
	}

	/** Follows the open harness `harness` (a reload's new one: everything again; none: nothing). */
	attach(harness: OpenHarness | undefined): void {
		if (harness === this.#harness) return;
		this.#detachAll();
		this.#harness = harness;
		if (harness === undefined) return;
		// Each change of the deadline is reported.
		void harness.deadline.watch(this.#context).then(
			(watch) => {
				if (this.#harness !== harness) return void watch.stop();
				this.#stopDeadline = () => void watch.stop();
				watch.start(async () => this.changed());
			},
			(error: unknown) => this.#failed("the deadline", error),
		);
		this.sync();
	}

	/**
	 * Follows the main conversation and every subagent the settings name now; stops following the others (ended); where
	 * each works is read again (a move). Nothing before the settings are known.
	 */
	sync(): void {
		const harness = this.#harness;
		const settings = this.#settings.value;
		// A harness closing at the session's end is followed no further (its Durable refuses reads).
		if (harness === undefined || harness.closing || settings === undefined || settings === null || !settings.known)
			return;
		const { main, conversations } = settings;
		const named = (key: ConversationKey) => conversations.get(key)?.name;
		for (const [key, followed] of this.#followed) {
			if (key !== main && named(key) === undefined) {
				followed.detach();
				this.#followed.delete(key);
			}
		}
		this.#follow(harness, main, "main");
		for (const [key, { name }] of conversations) {
			if (name === undefined || key === main) continue;
			const followed = this.#followed.get(key);
			if (followed === undefined) this.#follow(harness, key, name);
			else if (followed.seen.name !== name) {
				followed.seen.name = name;
				followed.seen.info = undefined;
			}
		}
		this.#moves++;
		this.changed();
	}

	/**
	 * Something a report carries may have changed: a report is sent once the one in flight answered. The pass starts
	 * after the caller returns, never inside an observer's `advance` (Durable §9.1: no Harness calls there).
	 */
	changed(): void {
		this.#dirty = true;
		if (this.#sending) return;
		this.#sending = true;
		queueMicrotask(() => void this.#send());
	}

	/** Stops following everything (the worker's object ends). */
	close(): void {
		this.#detachAll();
		this.#gone = true;
	}

	/** Starts following conversation `key` of `harness` (named `name`), recording into its `Seen`. */
	#follow(harness: OpenHarness, key: ConversationKey, name: string): void {
		if (this.#followed.has(key)) return;
		const seen: Seen = {
			key,
			name,
			observed: false,
			topLevel: false,
			model: null,
			run: IDLE,
			startedAt: NO_TIME,
			lastActivityAt: NO_TIME,
			answeredAt: NO_TIME,
			location: undefined,
			info: undefined,
		};
		let detached = false;
		let detachView: (() => void) | undefined;
		const detach = () => {
			detached = true;
			detachView?.();
		};
		const followed = { seen, detach };
		this.#followed.set(key, followed);
		// Whether a change came before the attachment answered: it carries the newer view (Durable §9.1).
		let advanced = false;
		// The observer only records (Durable §9.1); the report is sent outside the commit.
		const advance = (call: WatchCall<ConversationView>) => {
			if (call.kind !== "value" || detached) return;
			advanced = true;
			this.#record(seen, call.value);
		};
		harness.durable
			.observeConversation(
				conversationId(key),
				{ advance, end: () => {} },
				this.#context,
				// The newest entry is all it reads: a window of one, two before the splice.
				{ min: 1, max: 2 },
			)
			.then(
				(watched) => {
					// Detached while attaching: let go of what the attachment gave.
					if (detached) return watched.detach();
					detachView = watched.detach;
					if (!advanced) this.#record(seen, watched.value);
				},
				(error: unknown) => {
					// Followed no more: the next settings change follows it again (no retry loop on a lasting failure).
					if (this.#followed.get(key) === followed) this.#followed.delete(key);
					if (!harness.closing) this.#failed(`conversation ${key}`, error);
					this.changed();
				},
			);
	}

	/**
	 * Records conversation `seen`'s view `value`: its run (`pi.live`), model (`pi.agent`) and times (its newest entry);
	 * a report is due only when one of them changed (a streamed partial or tool output changes none).
	 */
	#record(seen: Seen, value: ConversationView): void {
		// The view's documents are JSON by kind; `pi.live`'s shape is Durable's `LiveState` (absent: no run yet).
		const live = value.docs[LiveDoc.definition.kind] as Readonly<LiveState> | undefined;
		const run = runOf(live ?? NO_LIVE, seen);
		const model = modelOf(value);
		const topLevel = value.conversation.owner === undefined;
		let { lastActivityAt, answeredAt } = seen;
		for (const entry of value.entries) {
			const at = timeOf(entry.model);
			if (at === undefined) continue;
			lastActivityAt = latest(lastActivityAt, at);
			if (entry.kind === "pi.assistant" && finalAnswer(entry.model)) answeredAt = latest(answeredAt, at);
		}
		const sameRunNow = sameRun(seen.run, run);
		if (
			seen.observed &&
			sameRunNow &&
			sameModel(seen.model, model) &&
			seen.topLevel === topLevel &&
			seen.lastActivityAt === lastActivityAt &&
			seen.answeredAt === answeredAt
		)
			return;
		// A run starting or ending moves its pin, and its followers' with it.
		if (seen.observed && (run.kind === "busy") !== (seen.run.kind === "busy")) this.#moves++;
		if (!sameRunNow) seen.run = run;
		if (!sameModel(seen.model, model)) seen.model = model;
		Object.assign(seen, { observed: true, topLevel, lastActivityAt, answeredAt, info: undefined });
		this.changed();
	}

	/** Detaches every conversation's observers and the deadline's watch. */
	#detachAll(): void {
		for (const { detach } of this.#followed.values()) detach();
		this.#followed.clear();
		this.#stopDeadline?.();
		this.#stopDeadline = undefined;
	}

	/**
	 * Resolves where each observed conversation works whose location the last moves made stale (a settings change, a
	 * run starting or ending): one harness read each, the others kept. A location equal to the one kept keeps its
	 * object, so an unchanged row stays the one the last report carried.
	 */
	async #locate(harness: OpenHarness): Promise<void> {
		for (const { seen } of [...this.#followed.values()]) {
			const moves = this.#moves;
			if (!seen.observed || seen.location?.moves === moves) continue;
			const value = (await harness.location(seen.key, this.#context)) ?? null;
			const before = seen.location?.value;
			const same =
				before !== undefined &&
				(before === value ||
					(before !== null &&
						value !== null &&
						before.machine === value.machine &&
						before.folder === value.folder));
			seen.location = { moves, value: same ? before : value };
			if (!same) seen.info = undefined;
		}
	}

	/**
	 * What a report carries now (`undefined`: no harness open, the settings not known yet, a conversation not observed
	 * yet, or a location stale: a report then would name a conversation by a made-up state).
	 */
	#now(harness: OpenHarness): Applied | undefined {
		const settings = this.#settings.value;
		if (settings === undefined || settings === null || !settings.known) return undefined;
		const conversations = new Map<ConversationKey, ConversationInfo>();
		let busy = 0;
		let lastMessageAt = NO_TIME;
		let answeredAt = NO_TIME;
		for (const { seen } of this.#followed.values()) {
			if (!seen.observed || seen.location?.moves !== this.#moves) return undefined;
			if (seen.run.kind === "busy") busy++;
			if (seen.topLevel) {
				lastMessageAt = latest(lastMessageAt, seen.lastActivityAt);
				answeredAt = latest(answeredAt, seen.answeredAt);
			}
			seen.info ??= {
				conversation: seen.key,
				name: seen.name,
				model: seen.model,
				location: seen.location.value,
				run: seen.run,
				lastActivityAt: seen.lastActivityAt,
			};
			conversations.set(seen.key, seen.info);
		}
		const run = this.#followed.get(settings.main)?.seen.run;
		// The main conversation is followed once the settings are known; its attachment failed: nothing to say of it.
		if (run === undefined) return undefined;
		const wakeAt = harness.deadline.value.wakeAt ?? null;
		return { run, busy, conversations, lastMessageAt, answeredAt, wakeAt };
	}

	/**
	 * Sends reports while something changed, one at a time (see the file's head). A read or report that fails ends the
	 * pass, unless something changed meanwhile: that change is tried once more, never a loop on a lasting failure.
	 */
	async #send(): Promise<void> {
		try {
			while (this.#dirty && !this.#gone) {
				this.#dirty = false;
				const harness = this.#harness;
				// Nothing more from a harness closing at the session's end: the worker stops, and the next one reports.
				if (harness === undefined || harness.closing) return;
				try {
					await this.#locate(harness);
				} catch (error) {
					// A read the close refused (it began meanwhile) is its expected outcome.
					if (!harness.closing) this.#failed("a conversation's location", error);
					continue;
				}
				const now = this.#now(harness);
				// Not all known yet: what makes it known (an attachment, a move's read) calls `changed` again.
				if (now === undefined || harness !== this.#harness) continue;
				const report = this.#reportOf(now);
				if (report === undefined) continue;
				let answer: Awaited<ReturnType<Reference<typeof OwnAgent>["report"]>>;
				try {
					answer = await this.#own.report(report, this.#context);
				} catch (error) {
					// Not admitted now (the session's work ended, a reconnect): sent again once admitted. Unanswered, it may
					// have been applied or not, so what was applied last is unknown: the next report is whole, and the
					// server applies it or answers `behind`.
					if (this.#context.abortSignal?.aborted !== true && this.#own.state.value.kind === "live") {
						this.#failed("a report", error);
					}
					this.#whole = true;
					continue;
				}
				switch (answer.kind) {
					case "applied":
						this.#applied = now;
						this.#whole = false;
						break;
					case "sendWhole":
						this.#whole = true;
						this.#dirty = true;
						break;
					case "behind":
						// The server's `seq`: this reporter restarted (or lost an answer) and goes on after it, whole.
						this.#seq = answer.seq;
						this.#whole = true;
						this.#dirty = true;
						break;
					case "stale":
						reportError("sessions: a report of the current worker was refused as stale", report, this.#context);
						return;
					case "gone":
						this.close();
						return;
				}
			}
		} finally {
			this.#sending = false;
		}
	}

	/** The report of `now` (whole, or what changed since the last applied); `undefined`: nothing to send. */
	#reportOf(now: Applied): Report | undefined {
		const applied = this.#applied;
		if (this.#whole || applied === undefined) {
			return {
				kind: "whole",
				seq: ++this.#seq,
				run: now.run,
				busy: now.busy,
				conversations: [...now.conversations.values()],
				lastMessageAt: now.lastMessageAt,
				answeredAt: now.answeredAt,
				wakeAt: now.wakeAt,
			};
		}
		// A row not built again since the last applied report is that report's own object.
		const changed = [...now.conversations.values()].filter((info) => {
			const before = applied.conversations.get(info.conversation);
			return before !== info && !sameConversation(before, info);
		});
		const ended = [...applied.conversations.keys()].filter((key) => !now.conversations.has(key));
		const report = {
			kind: "changes" as const,
			...(sameRun(applied.run, now.run) ? {} : { run: now.run }),
			...(applied.busy === now.busy ? {} : { busy: now.busy }),
			...(changed.length === 0 ? {} : { conversations: changed }),
			...(ended.length === 0 ? {} : { ended }),
			...(applied.lastMessageAt === now.lastMessageAt ? {} : { lastMessageAt: now.lastMessageAt }),
			...(applied.answeredAt === now.answeredAt ? {} : { answeredAt: now.answeredAt }),
			...(applied.wakeAt === now.wakeAt ? {} : { wakeAt: now.wakeAt }),
		};
		if (Object.keys(report).length === 1) return undefined;
		return { ...report, seq: ++this.#seq };
	}

	/** Reports `error` of `what`, unless the reporter ends (its reload, the worker's close). */
	#failed(what: string, error: unknown): void {
		if (this.#context.abortSignal?.aborted !== true) {
			reportError(`sessions: the reporter could not follow ${what}`, error, BACKGROUND_CONTEXT);
		}
	}
}

/** An idle run. */
const IDLE: RunState = { kind: "idle" };

/** A conversation's `pi.live` before its first run made one: no run. */
const NO_LIVE: Readonly<LiveState> = {};

/**
 * A conversation's run from its `pi.live` (spec §8.2): busy while a run is set (its tool rounds, and its step: a
 * blocking compaction, tools running, a generation, or other work), else its newest run's failure (an abort: stopped),
 * else idle. `seen.startedAt` is kept while the run lasts.
 */
function runOf(state: Readonly<LiveState>, seen: Seen): RunState {
	if (state.run !== undefined) {
		if (seen.startedAt === NO_TIME) seen.startedAt = epochNow();
		const running = state.tools?.filter(({ status }) => status === "running").map(({ name }) => name) ?? [];
		const step =
			state.compactions?.some(({ blocking }) => blocking) === true
				? ({ kind: "compacting" } as const)
				: running.length > 0
					? ({ kind: "tools", names: running } as const)
					: state.generation !== undefined
						? ({ kind: "thinking" } as const)
						: ({ kind: "working" } as const);
		return { kind: "busy", work: { startedAt: seen.startedAt, rounds: state.run.turns, step } };
	}
	seen.startedAt = NO_TIME;
	const failure = state.runFailure;
	if (failure === undefined) return IDLE;
	if (failure.reason === "aborted") return { kind: "stopped", reason: failure.reason };
	return failure.detail === undefined
		? { kind: "failed", reason: failure.reason }
		: { kind: "failed", reason: failure.reason, detail: failure.detail };
}

/** The model a conversation's agent uses (`pi.agent`): `null` while it has none. */
function modelOf(view: ConversationView): ModelChoiceOrNull {
	const agent = view.docs["pi.agent"] as
		| { readonly model?: { readonly provider: string; readonly modelId: string }; readonly thinkingLevel?: string }
		| undefined;
	if (agent?.model === undefined) return null;
	// The levels Durable stores are pi-ai's, `ThinkingLevel`'s names; none stored: off.
	const thinking = (agent.thinkingLevel ?? "off") as ModelChoice["thinking"];
	// The harness configures a conversation's model by the model provider's id and the model's id there (`changeOf`,
	// harness/settings.ts): Durable's agent document names them back.
	const provider = agent.model.provider as ProviderId;
	return { provider, model: agent.model.modelId as ModelId, thinking };
}

/**
 * An entry's time: the newest of its model messages' timestamps (`undefined`: none has one), milliseconds since the
 * epoch as pi-ai stamps them.
 */
function timeOf(messages: readonly { readonly timestamp?: number }[] | undefined): EpochMs | undefined {
	let at: number | undefined;
	for (const message of messages ?? []) {
		if (message.timestamp !== undefined) at = Math.max(at ?? 0, message.timestamp);
	}
	return at === undefined ? undefined : epochOf(at);
}

/**
 * Whether an assistant entry's messages are a final answer: no tool call (its turn is over, nothing follows from it)
 * and words or thinking to read, the transcript's answer row with its foot. A step of a run (a tool call, a note
 * before one) is none, so a run under way never makes its session unread, and the answer that sets `answeredAt` is one
 * the transcript shows, which marks it read.
 */
function finalAnswer(messages: readonly Message[] | undefined): boolean {
	const message = messages?.[0];
	if (message?.role !== "assistant") return false;
	const parts = message.content;
	return (
		!parts.some((part) => part.type === "toolCall") &&
		parts.some(
			(part) =>
				(part.type === "text" && part.text.trim() !== "") ||
				(part.type === "thinking" && part.thinking.trim() !== ""),
		)
	);
}

/** The later of two times. */
function latest(a: EpochMs, b: EpochMs): EpochMs {
	return b > a ? b : a;
}

/** Whether two runs are the same, field by field. */
function sameRun(a: RunState, b: RunState): boolean {
	switch (a.kind) {
		case "busy": {
			if (b.kind !== "busy") return false;
			const [x, y] = [a.work, b.work];
			if (x === undefined || y === undefined) return x === y;
			if (x.startedAt !== y.startedAt || x.rounds !== y.rounds || x.step.kind !== y.step.kind) return false;
			return x.step.kind !== "tools" || y.step.kind !== "tools" || sameNames(x.step.names, y.step.names);
		}
		case "failed":
			return b.kind === "failed" && a.reason === b.reason && a.detail === b.detail;
		case "stopped":
			return b.kind === "stopped" && a.reason === b.reason;
		case "idle":
			return b.kind === "idle";
	}
}

/** Whether two name lists are the same, in order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether `before` (the last applied) and `now` are the same conversation, field by field. */
function sameConversation(before: ConversationInfo | undefined, now: ConversationInfo): boolean {
	if (before === undefined) return false;
	return (
		before.name === now.name &&
		before.lastActivityAt === now.lastActivityAt &&
		before.location === now.location &&
		sameModel(before.model, now.model) &&
		sameRun(before.run, now.run)
	);
}

/** Whether two model choices are the same, field by field. */
function sameModel(a: ModelChoiceOrNull, b: ModelChoiceOrNull): boolean {
	if (a === null || b === null) return a === b;
	return a.provider === b.provider && a.model === b.model && a.thinking === b.thinking;
}
