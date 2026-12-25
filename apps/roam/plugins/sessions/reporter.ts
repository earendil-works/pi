// The reporter on a session's worker: what the session's agents do, from Durable's committed state, sent to the server
// as `OwnAgent.report` (target §9, "A is served on the server").
//
// Each reported conversation has one synchronous observer that only records. A conversation is reported once observed,
// never with a made-up state before. Whether it is top-level comes from its record (no owner), never from its id.
// Where each works is the harness's resolution, read again only after a settings change, and only outside the
// observers.
//
// The session's newest message (`lastMessageAt`, its place in the lists) is its newest input or final answer, never a
// step of a run: a working agent's tool calls would move its session in every list at each step.
//
// It sends on a change of what a report carries (streamed partials and tool output change none of it), one report at a
// time, the changes since the last applied one folded into the next. A report after one whose answer didn't arrive is
// whole: whether that one applied is unknown. The fence's `seq` is the server's: a reporter started again on the same
// worker counts from 1, is answered `behind` with the row's `seq`, and goes on after it with a whole report.
//
// The next wake and `active` (see `OpenHarness.active`) are reported for the server's start pass: a worker stays up
// while either holds. `stale` can't come from the worker the base records and is reported; `gone` (the agent thing
// went) ends it.
//
// What each conversation spent is read off the same views (`ConversationSpending`) and published for `SessionSpend`
// (`spend.ts`), never to the server, once every conversation the settings name is followed and its spend known.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	type EpochMs,
	epochNow,
	epochOf,
	type FacetHost,
	type NativeWatchable,
	NO_TIME,
	type PiRoamPrincipal,
	type Reference,
	type RegistryValue,
	reportError,
	untilAborted,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	INPUT_ENTRY,
	type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	type ConversationView,
	LiveDoc,
	type LiveState,
	type Message,
	type WatchCall,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	type SessionSettings as Settings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import type { ConversationInfo, LocationOrNull, ModelChoiceOrNull, RunState, Spend } from "./contract.ts";
import { MAIN_NAME, OwnAgent, type Report } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";
import { ConversationSpending, NO_OPS, SpendPublisher, Spent, type ViewOps } from "./spend.ts";

/** Serves the reporter on `host`. */
export function serveReporter(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, sessionsPlugin.id("reporter"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harnesses = self.registry(SessionHarness);
		// The main conversation and the subagents, and a move (a conversation's location, or the session's for those
		// following it): all in the settings.
		const settings = self.registry(SessionSettings);
		const own = self.get(OwnAgent, { session: runtime.value.session });
		const spent = self.writable<Spend | null>(null);
		self.contribute(Spent, spent);
		self.onLive(async (ctx) => {
			const reporter = new Reporter(own, settings, spent, ctx);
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
	/** No owner: a top-level conversation, whose newest message and answer are the session's (`#now`). */
	topLevel: boolean;
	model: ModelChoiceOrNull;
	run: RunState;
	/** When its current run was first seen busy (`NO_TIME`: not busy). */
	startedAt: EpochMs;
	/** Its newest entry's time (`NO_TIME`: none with a time yet). */
	lastActivityAt: EpochMs;
	/** Its newest input's or final answer's time (see the file's head). */
	lastMessageAt: EpochMs;
	/** Its newest final answer's time (`finalAnswer`). */
	answeredAt: EpochMs;
	/** What it spent. */
	readonly spending: ConversationSpending;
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
	/** See `OpenHarness.active`. */
	readonly active: boolean;
};

/**
 * The reporter of one worker (see the file's head). Exported for its tests, which drive it with a harness and an
 * agent thing of their own.
 */
export class Reporter {
	readonly #own: Reference<typeof OwnAgent>;
	readonly #settings: RegistryValue<Settings | undefined | null>;
	readonly #spend: SpendPublisher;
	readonly #context: Context;
	#harness: OpenHarness | undefined;
	/** Stops the watches of the open harness's deadline and `active`. */
	#stopWatches: (() => void)[] = [];
	readonly #followed = new Map<ConversationKey, Followed>();
	/**
	 * Counts the changes that may move where conversations work: the settings'. A location resolved at an older count is
	 * read again.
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
		spent: Writable<Spend | null>,
		context: Context,
	) {
		this.#own = own;
		this.#settings = settings;
		this.#spend = new SpendPublisher(spent, context);
		this.#context = context;
	}

	/** Follows the open harness `harness` (a reload's new one: everything again; none: nothing). */
	attach(harness: OpenHarness | undefined): void {
		if (harness === this.#harness) return;
		this.#detachAll();
		this.#harness = harness;
		if (harness === undefined) return;
		this.#watch(harness, harness.deadline, "the deadline");
		this.#watch(harness, harness.active, "whether a task can run");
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
		this.#follow(harness, main, MAIN_NAME);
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
		this.#spendChanged();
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
		this.#spend.close();
	}

	/** Watches `value` of `harness` (named `what`) while it is the one followed: each change is a report's. */
	#watch(harness: OpenHarness, value: NativeWatchable<unknown>, what: string): void {
		void value.watch(this.#context).then(
			(watch) => {
				if (this.#harness !== harness) return void watch.stop();
				this.#stopWatches.push(() => void watch.stop());
				watch.start(async () => this.changed());
			},
			(error: unknown) => this.#failed(what, error),
		);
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
			lastMessageAt: NO_TIME,
			answeredAt: NO_TIME,
			spending: new ConversationSpending(key, conversationId(key)),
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
			this.#record(seen, call.value, call.ops);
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
					if (!advanced) this.#record(seen, watched.value, NO_OPS);
					// Its first view held no answer and doesn't start the transcript: its newest is read back once, outside the
					// observer.
					if (!seen.spending.known) {
						void seen.spending.recover(harness, this.#context).then(
							() => this.#spendChanged(),
							(error: unknown) => {
								if (!harness.closing) this.#failed(`conversation ${key}'s newest answer`, error);
								this.#spendChanged();
							},
						);
					}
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
	 * Records conversation `seen`'s view `value` (`ops` its changes): its run (`pi.live`), model (`pi.agent`) and times
	 * (its newest entry, input or final answer), and its spend; a report is due only when one of them changed (a streamed
	 * partial or tool output changes none).
	 */
	#record(seen: Seen, value: ConversationView, ops: ViewOps): void {
		// The view's documents are JSON by kind; `pi.live`'s shape is Durable's `LiveState` (absent: no run yet).
		const live = value.docs[LiveDoc.definition.kind] as Readonly<LiveState> | undefined;
		const run = runOf(live ?? NO_LIVE, seen);
		const model = modelOf(value);
		const topLevel = value.conversation.owner === undefined;
		let { lastActivityAt, lastMessageAt, answeredAt } = seen;
		for (const entry of value.entries) {
			const at = timeOf(entry.model);
			if (at === undefined) continue;
			lastActivityAt = latest(lastActivityAt, at);
			if (entry.kind === INPUT_ENTRY) lastMessageAt = latest(lastMessageAt, at);
			else if (entry.kind === "pi.assistant" && finalAnswer(entry.model)) {
				answeredAt = latest(answeredAt, at);
				lastMessageAt = latest(lastMessageAt, at);
			}
		}
		if (seen.spending.record(value, ops) || !seen.observed) this.#spendChanged();
		const sameRunNow = sameRun(seen.run, run);
		if (
			seen.observed &&
			sameRunNow &&
			sameModel(seen.model, model) &&
			seen.topLevel === topLevel &&
			seen.lastActivityAt === lastActivityAt &&
			seen.lastMessageAt === lastMessageAt &&
			seen.answeredAt === answeredAt
		)
			return;
		if (!sameRunNow) seen.run = run;
		if (!sameModel(seen.model, model)) seen.model = model;
		Object.assign(seen, { observed: true, topLevel, lastActivityAt, lastMessageAt, answeredAt, info: undefined });
		this.changed();
	}

	/** What a conversation spent, or which conversations there are, may have changed: the session's spend is due. */
	#spendChanged(): void {
		this.#spend.queue(() => this.#spendNow());
	}

	/**
	 * The session's spend now: every conversation the settings name (the main one and each subagent), once each is
	 * followed in an open harness, observed and its newest answer known; `undefined` before (a partial sum never shows).
	 */
	#spendNow(): Spend | undefined {
		const harness = this.#harness;
		const settings = this.#settings.value;
		if (harness === undefined || harness.closing) return undefined;
		if (settings === undefined || settings === null || !settings.known) return undefined;
		const rows: Spend["conversations"][number][] = [];
		const add = (key: ConversationKey): boolean => {
			const seen = this.#followed.get(key)?.seen;
			if (seen === undefined || !seen.observed || !seen.spending.known) return false;
			rows.push(seen.spending.row(seen.name));
			return true;
		};
		if (!add(settings.main)) return undefined;
		for (const [key, { name }] of settings.conversations) {
			if (name !== undefined && key !== settings.main && !add(key)) return undefined;
		}
		return { main: settings.main, conversations: rows };
	}

	/** Detaches every conversation's observers and the harness's watches. */
	#detachAll(): void {
		for (const { detach } of this.#followed.values()) detach();
		this.#followed.clear();
		for (const stop of this.#stopWatches) stop();
		this.#stopWatches = [];
	}

	/**
	 * Resolves where each observed conversation works whose location the last moves made stale (a settings change): one
	 * harness read each, the others kept. A location equal to the one kept keeps its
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
				lastMessageAt = latest(lastMessageAt, seen.lastMessageAt);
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
		return { run, busy, conversations, lastMessageAt, answeredAt, wakeAt, active: harness.active.value };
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
				active: now.active,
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
			...(applied.active === now.active ? {} : { active: now.active }),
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
