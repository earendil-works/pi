// Prompt cache warming on a session's worker: before the cache entry a conversation's last request wrote expires, that
// request is sent again with a one-token cap, while pi-ai's policy says it pays off. The request is remembered by its
// response because only a byte-identical prompt hits the cache; a refresh goes through the current held providers with
// Use (`WarmingHost.models`), so it takes the provider's auth at that moment and Use taken back refuses it. No hook's
// `HookApi` is kept past its call: it holds its generation's agent, and with it every tool of the turn. Nothing is
// durable: a reload or the worker's stop ends every run, and the next response starts warming again.
//
// Every time is counted from the entry: a request's entry is written when it is sent, and a refresh's when the refresh
// is sent, only once it answered. A refresh is sent before the entry's safe deadline (pi-ai's delay plus half the margin
// left to the entry's end, for a timer that fires late) or not at all, since a refresh past the entry's end writes the
// whole prompt again: checked right before the send. After the request's auth the held provider also rechecks the run,
// the deadlines and the current model definition (`dispatchable`: a tier changed or dropped, the hour passed, or prices
// no longer paying off in the run's phase refuse the refresh, whose error ends the run). A run ends at the earlier of
// its entry's end and its phase's limit (the hour after its request, the half hour once idle), whatever is under way
// then; a failed refresh ends it too. When the run that answered ends (Durable's `onRunEnd`, which comes before any hook
// of the conversation's next run, also one started in the same commit), a subagent's conversation (not top-level) stops
// warming, nobody answers it; a top-level one goes idle.
// A request of the conversation, and its compaction (whose summary is a request of the same model), end its run before
// they are sent (Durable's `beforeRequest`, `beforeCompact`), so a refresh never overlaps them.

import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/pi-roam/v1";
import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	CACHE_WARMING_MAX_AGE_MS,
	CACHE_WARMING_MAX_IDLE_AGE_MS,
	type CacheWarmingPhase,
	CompactionTask,
	type ConversationId,
	type Extension,
	evaluateCacheWarming,
	GenerationTask,
	getCacheWarmingDelayMs,
	getCacheWarmingRequestOptions,
	getPromptCacheTtlMs,
	type Harness,
	hook,
	isCacheWarmingReplayable,
	LiveDoc,
	type Message,
	type Model,
	type Models,
	recordUsage,
	type SimpleStreamOptions,
} from "@earendil-works/pi-roam/v1/worker";
import { topLevel } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ProviderId } from "./contract.ts";

/**
 * A request as a held provider sent it: its model provider, its model (under the model provider's id, as `Models`
 * knows it), its messages and its options (with the auth `Models` laid over them).
 */
export type SentRequest = {
	readonly provider: ProviderId;
	readonly model: Model<Api>;
	readonly messages: readonly Message[];
	readonly options: SimpleStreamOptions | undefined;
	/**
	 * Where a request of a kind whose requests are bound to their definition (the providers plugin's) went: set once its
	 * auth was bound; a request that never bound arms no warming. `undefined` for another kind.
	 */
	readonly binding: RequestBinding | undefined;
};

/** What a bound request was sent to, once its auth was bound (`at`: the definition's revision and the address). */
export type RequestBinding = { at?: BoundAt };

/** A bound request's definition revision and the address it went to. */
export type BoundAt = { readonly revision: string; readonly destination: string };

/** What warming reads and does outside itself; the worker facet binds it to the held providers and the harness. */
export type WarmingHost = {
	/** Whether model provider `provider` is held with Use and its `promptCache.warm` is on now. */
	warm(provider: ProviderId): boolean;
	/** The session's Durable harness (`undefined`: not open, or closing). */
	harness(): Harness | undefined;
	/**
	 * The `Models` a refresh goes through now: the providers of the model providers held with Use, under their ids, as
	 * the harness's `Models` has them (the request's options carry the client identity the harness gave it).
	 */
	models(): Models;
	/** Counts the conversations being warmed: a count keeps the worker alive. */
	busy(delta: number): void;
};

/** A request remembered until Durable's hook reads its response: the request, and when it was sent. */
type Sent = { readonly request: SentRequest; readonly at: number };

/** One conversation's warming: the request it repeats, its entry's times, and its timer. */
type Run = {
	readonly conversationId: ConversationId;
	readonly request: SentRequest;
	/** The harness the request was answered in: its spend is recorded there, and a refresh is sent only while it is. */
	readonly harness: Harness;
	/** The request's prompt size, as the provider reported it. */
	readonly promptTokens: number;
	readonly ttlMs: number;
	readonly delayMs: number;
	/** When the request was sent: the run's hour (half hour once idle) counts from here. */
	readonly startedAt: number;
	/** When the cache entry was last written: the request's send, then each answered refresh's. */
	entryAt: number;
	/**
	 * `streaming` until the conversation's run ends (`onRunEnd`), then `idle`: the half hour after the request is its
	 * limit from then on. Never back: a later run ends this one at its first request.
	 */
	phase: CacheWarmingPhase;
	/** Whether the conversation is top-level (no owner: never changes), read once, when first needed (`#top`). */
	top?: Promise<boolean>;
	/** `top`'s answer once read, so the run's end acts on it at once (`#ended`). */
	topLevel?: boolean;
	/** Aborts the refresh in flight; aborted once the run ends. */
	readonly controller: AbortController;
	/** The next refresh. */
	timer?: ReturnType<typeof setTimeout>;
	/** The run's end: at the earlier of its entry's end and its phase's limit, whatever is under way then. */
	ends?: ReturnType<typeof setTimeout>;
};

/**
 * The prompt cache warming of a session's worker: one run per conversation, started by each response of a warming
 * provider (`hooks`), replaced by the next and ended by its conversation's next request; each refresh asks again
 * whether it is wanted. An armed run keeps the worker alive (`WarmingHost.busy`). See the file's head.
 */
export class CacheWarming {
	readonly #host: WarmingHost;
	readonly #requests = new WeakMap<AssistantMessage, Sent>();
	readonly #runs = new Map<ConversationId, Run>();
	/** Each run with a refresh sent, by its refreshes' signal: `dispatchable` checks it where a refresh is dispatched. */
	readonly #refreshing = new WeakMap<AbortSignal, Run>();
	#closed = false;
	/**
	 * Durable's hooks: each response starts its run, each request ends the one before, and the conversation's run's end
	 * settles it (one array for every give).
	 */
	readonly hooks: Extension["hooks"];

	/** Warming bound to `host`. */
	constructor(host: WarmingHost) {
		this.#host = host;
		this.hooks = [
			hook(GenerationTask, {
				// Durable marked `pi.live.generation` before this: a refresh starting from here on sees it.
				beforeRequest: (_request, api) => {
					this.#end(api.conversationId);
					return undefined;
				},
				afterResponse: (message, api) => {
					this.#start(api.conversationId, message);
				},
				// The run that answered ended: any warmed run of the conversation is its, as the next run's first request
				// ends that one, and Durable reports a run's end before the next run asks any hook.
				onRunEnd: (_end, api) => {
					const run = this.#runs.get(api.conversationId);
					if (run !== undefined) this.#ended(run);
				},
			}),
			// A compaction's summary is a request of the conversation's model too: it ends the run before it is sent.
			hook(CompactionTask, {
				beforeCompact: (_compaction, api) => {
					this.#end(api.conversationId);
					return undefined;
				},
			}),
		];
	}

	/**
	 * Whether a request with `signal`, of `model` as its provider defines it now, may still be dispatched: told by the
	 * held provider after its auth, right before it calls the provider's code. Any request but a refresh always; a
	 * refresh only while its run is current (an ended run's refreshes are cancelled), its model still gives the entry's
	 * lifetime and can be replayed, and the refresh is still wanted now, by that model's prices, in the run's phase (its
	 * auth, or a model refreshed meanwhile, may have changed any of that); for a bound request (`bound`: its definition's
	 * revision and the address its fresh auth gives), only to the same definition and address as the request it repeats,
	 * so an old prompt never goes elsewhere (a sign-in again on another account moves an address with no new revision).
	 * A query only: the refused refresh answers an error, which ends its run (`#refresh`).
	 */
	dispatchable(signal: AbortSignal | undefined, model: Model<Api>, bound: BoundAt | undefined): boolean {
		const run = signal === undefined ? undefined : this.#refreshing.get(signal);
		if (run === undefined) return true;
		const { options, binding } = run.request;
		return (
			this.#current(run) &&
			sameBinding(binding?.at, bound) &&
			getPromptCacheTtlMs(model, options) === run.ttlMs &&
			isCacheWarmingReplayable(model, options) &&
			this.#wanted(run, run.phase, model)
		);
	}

	/**
	 * Remembers `request` by `stream`'s response: told before Durable reads the response, so its hook finds it. Kept
	 * without the request's own signal, telemetry and payload hook (a host whose payload hooks rewrite the request gets
	 * no hits from a refresh), and without its auth (a refresh asks for its own).
	 */
	sent(stream: AssistantMessageEventStream, request: SentRequest): void {
		const at = Date.now();
		const {
			signal: _signal,
			telemetry: _telemetry,
			onPayload: _onPayload,
			apiKey: _apiKey,
			headers: _headers,
			env: _env,
			...options
		} = request.options ?? {};
		const kept = { request: { ...request, options }, at };
		void stream.result().then((message) => this.#requests.set(message, kept));
	}

	/**
	 * Ends the runs whose provider no longer warms (its setting turned off, Use taken back) or whose harness is no longer
	 * the session's open one (closing, replaced): told by the worker facet at each such change.
	 */
	reconcile(): void {
		const harness = this.#host.harness();
		for (const run of [...this.#runs.values()]) {
			if (run.harness !== harness || !this.#host.warm(run.request.provider)) this.#stop(run);
		}
	}

	/**
	 * Ends every run, and starts none from then on (the worker facet's object ends: a reload, the worker's stop). The
	 * host is told nothing: its busy count went with the object, and publishing to it would throw.
	 */
	close(): void {
		this.#closed = true;
		for (const run of this.#runs.values()) end(run);
		this.#runs.clear();
	}

	/** Warms the cache entry of `message`'s request in its conversation, replacing the run before. */
	#start(conversationId: ConversationId, message: AssistantMessage): void {
		this.#end(conversationId);
		const sent = this.#requests.get(message);
		// Read once: the entry would keep the request's messages for as long as the response lives.
		this.#requests.delete(message);
		// Another plugin's provider sent it, it failed or was aborted, or it never bound its auth: nothing to warm.
		if (sent === undefined || message.stopReason === "error" || message.stopReason === "aborted") return;
		if (sent.request.binding !== undefined && sent.request.binding.at === undefined) return;
		// A response of a request under way when the object ended (its successor warms the next).
		if (this.#closed) return;
		const { request, at } = sent;
		const harness = this.#host.harness();
		if (harness === undefined || !this.#host.warm(request.provider)) return;
		if (!isCacheWarmingReplayable(request.model, request.options)) return;
		const ttlMs = getPromptCacheTtlMs(request.model, request.options);
		const delayMs = ttlMs === undefined ? undefined : getCacheWarmingDelayMs(ttlMs);
		if (ttlMs === undefined || delayMs === undefined) return;
		const { input, cacheRead, cacheWrite } = message.usage;
		const promptTokens = input + cacheRead + cacheWrite;
		// Not even while its run goes on (every request expected) does a refresh pay off: none ever will.
		if (evaluateCacheWarming(request.model, promptTokens, "streaming").action !== "warm") return;
		const run: Run = {
			conversationId,
			request,
			harness,
			promptTokens,
			ttlMs,
			delayMs,
			startedAt: at,
			entryAt: at,
			phase: "streaming",
			controller: new AbortController(),
		};
		this.#runs.set(conversationId, run);
		this.#host.busy(1);
		this.#arm(run);
	}

	/**
	 * `run`'s conversation's run ended: `run` is idle from now on, so a refresh awaiting its dispatch is judged by the idle
	 * policy at once (`dispatchable`). Whether the conversation is top-level is known once a refresh was prepared
	 * (`#phase` read it), and then decided here too; otherwise it is read first, and a refresh prepared meanwhile already
	 * sees the run idle.
	 */
	#ended(run: Run): void {
		if (run.phase === "idle") return;
		run.phase = "idle";
		if (run.topLevel === undefined) void this.#settled(run);
		else this.#idle(run, run.topLevel);
	}

	/**
	 * Settles an idle `run` once its conversation's owner is read: a conversation that isn't top-level (a subagent's) is
	 * done, nobody answers it, so its warming ends; a top-level one is limited to the half hour after its request, ending
	 * now when its next refresh would come after that.
	 */
	#idle(run: Run, top: boolean): void {
		if (!this.#current(run)) return;
		if (!top || run.entryAt + run.delayMs > run.startedAt + CACHE_WARMING_MAX_IDLE_AGE_MS) this.#stop(run);
		else this.#armEnd(run);
	}

	/** `#idle()` for a run whose conversation's owner is not read yet. */
	async #settled(run: Run): Promise<void> {
		try {
			this.#idle(run, await this.#top(run));
		} catch (error) {
			// A harness closing refuses its reads: that ends the run, no failure.
			if (this.#host.harness() === run.harness)
				reportError("providers: settling a warmed conversation", error, BACKGROUND_CONTEXT);
			this.#stop(run);
		}
	}

	/**
	 * Arms `run`'s timer for its next refresh, at its delay after the entry was written; ends it when that is past its
	 * phase's limit (the hour after its request, the half hour once idle).
	 */
	#arm(run: Run): void {
		const refreshAt = run.entryAt + run.delayMs;
		const limit = run.phase === "idle" ? CACHE_WARMING_MAX_IDLE_AGE_MS : CACHE_WARMING_MAX_AGE_MS;
		if (refreshAt > run.startedAt + limit) {
			this.#stop(run);
			return;
		}
		run.timer = setTimeout(() => void this.#wake(run), Math.max(0, refreshAt - Date.now()));
		this.#armEnd(run);
	}

	/**
	 * Arms `run`'s end at the earlier of its entry's end (a refresh past it would write the whole prompt again) and its
	 * phase's limit: it ends the run whatever is under way then, a refresh in flight aborted, the worker let go.
	 */
	#armEnd(run: Run): void {
		const limit = run.phase === "idle" ? CACHE_WARMING_MAX_IDLE_AGE_MS : CACHE_WARMING_MAX_AGE_MS;
		const at = Math.min(run.entryAt + run.ttlMs, run.startedAt + limit);
		clearTimeout(run.ends);
		run.ends = setTimeout(() => this.#stop(run), Math.max(0, at - Date.now()));
	}

	/** `run`'s refresh is due. Any failure ends the run: nothing arms again after one. */
	async #wake(run: Run): Promise<void> {
		try {
			await this.#refresh(run);
		} catch (error) {
			// A harness closing refuses its reads: that ends the run, no failure.
			if (this.#host.harness() === run.harness)
				reportError("providers: a prompt cache refresh", error, BACKGROUND_CONTEXT);
			this.#stop(run);
		}
	}

	/** Sends `run`'s refresh when it is still wanted, records what it cost, and arms the next once it answered. */
	async #refresh(run: Run): Promise<void> {
		const phase = await this.#phase(run);
		if (!this.#current(run)) return;
		// After the reads: what changed meanwhile counts, and nothing is awaited between these checks and the send.
		if (phase === undefined || !this.#wanted(run, phase)) {
			this.#stop(run);
			return;
		}
		const sentAt = Date.now();
		// Checked again where the request is dispatched, after its auth (`dispatchable`).
		this.#refreshing.set(run.controller.signal, run);
		let message: AssistantMessage | undefined;
		try {
			const { model, messages, options } = run.request;
			message = await this.#host
				.models()
				.completeSimple(
					model,
					{ messages: [...messages] },
					getCacheWarmingRequestOptions(options ?? {}, run.controller.signal),
				);
		} catch (error) {
			if (!run.controller.signal.aborted)
				reportError("providers: a prompt cache refresh", error, BACKGROUND_CONTEXT);
		}
		// What the provider answered was charged, also an error, an abort or an answer after the run ended.
		if (message !== undefined) await this.#record(run, message);
		if (!this.#current(run)) return;
		// A refresh that didn't answer may have left the entry to expire: no retry, the next response warms again.
		if (message === undefined || message.stopReason === "error" || message.stopReason === "aborted") {
			this.#stop(run);
			return;
		}
		run.entryAt = sentAt;
		this.#arm(run);
	}

	/**
	 * Whether `run`'s refresh is wanted now, in `phase`, priced by `model` (the request's, or its provider's current
	 * definition): before the entry's safe deadline, within its phase's age, paying off, its provider warming and its
	 * harness still the session's.
	 */
	#wanted(run: Run, phase: CacheWarmingPhase, model: Model<Api> = run.request.model): boolean {
		const now = Date.now();
		const maxAge = phase === "idle" ? CACHE_WARMING_MAX_IDLE_AGE_MS : CACHE_WARMING_MAX_AGE_MS;
		return (
			now <= safeUntil(run) &&
			now <= run.startedAt + maxAge &&
			evaluateCacheWarming(model, run.promptTokens, phase).action === "warm" &&
			this.#host.warm(run.request.provider) &&
			this.#host.harness() === run.harness
		);
	}

	/**
	 * `streaming` while the conversation's run is under way (never again once `run` went idle), `idle` after it in a
	 * top-level conversation; `undefined` when warming it is pointless or would overlap another request of its model:
	 * another model, a context that no longer starts with the request's messages (a reset, a compaction, an edit), an
	 * idle conversation that isn't top-level (a subagent's work is done), a request of it in flight, backing off or
	 * being polled, or a compaction of it under way (its summary is a request too). The live state is read last, so a
	 * request that starts while the others are read is seen.
	 */
	async #phase(run: Run): Promise<CacheWarmingPhase | undefined> {
		const { harness, conversationId, request } = run;
		const context = BACKGROUND_CONTEXT;
		const conversation = await harness.conversation(conversationId, context);
		if (conversation === undefined) return undefined;
		const { model } = await conversation.agent(context);
		if (model?.provider !== request.provider || model.modelId !== request.model.id) return undefined;
		const current = (await conversation.context(context)).messages;
		if (!startsWith(current, request.messages)) return undefined;
		const top = await this.#top(run);
		const live = await harness.snapshot(LiveDoc, conversationId, context);
		if (live?.generation !== undefined || live?.compactions !== undefined) return undefined;
		// `onRunEnd` makes `run` idle; a run gone from `pi.live` has ended already, its hook just not delivered yet.
		if (run.phase === "streaming" && live?.run !== undefined) return "streaming";
		return top ? "idle" : undefined;
	}

	/**
	 * Adds a refresh's spend to the conversation's usage, as Durable records a response's, in the harness the run
	 * started in while it is the session's (a closed or replaced one records nothing).
	 */
	async #record(run: Run, { provider, model, usage }: AssistantMessage): Promise<void> {
		if (this.#host.harness() !== run.harness) return;
		try {
			await run.harness.commit(
				(tx) => recordUsage(tx, run.conversationId, "models", `${provider}/${model}`, usage),
				BACKGROUND_CONTEXT,
			);
		} catch (error) {
			reportError("providers: recording a prompt cache refresh's spend", error, BACKGROUND_CONTEXT);
		}
	}

	/** Whether `run`'s conversation is top-level: a commit read, once per run, when first needed. */
	#top(run: Run): Promise<boolean> {
		run.top ??= topLevel(
			{ commit: run.harness.commit.bind(run.harness), conversationId: run.conversationId },
			BACKGROUND_CONTEXT,
		).then((top) => {
			run.topLevel = top;
			return top;
		});
		return run.top;
	}

	/** Whether `run` is still its conversation's. */
	#current(run: Run): boolean {
		return this.#runs.get(run.conversationId) === run;
	}

	/** Ends the conversation's run, if any. */
	#end(conversationId: ConversationId): void {
		const run = this.#runs.get(conversationId);
		if (run !== undefined) this.#stop(run);
	}

	/** Ends `run` (its timer cleared, a refresh in flight aborted) and stops counting it. */
	#stop(run: Run): void {
		if (!this.#current(run)) return;
		this.#runs.delete(run.conversationId);
		end(run);
		this.#host.busy(-1);
	}
}

/** Ends `run`: its timer cleared, a refresh in flight aborted. */
function end(run: Run): void {
	clearTimeout(run.timer);
	clearTimeout(run.ends);
	run.controller.abort();
}

/**
 * The latest time `run`'s refresh is sent: its delay after the entry was written plus half the margin pi-ai leaves
 * before the entry's end, kept for a late timer and the send; past it a refresh is none.
 */
function safeUntil(run: Run): number {
	return run.entryAt + run.delayMs + Math.floor((run.ttlMs - run.delayMs) / 2);
}

/** Whether `current` starts with `sent`, message by message (an edit keeping a message's role and time is a change). */
function startsWith(current: readonly Message[], sent: readonly Message[]): boolean {
	return current.length >= sent.length && sent.every((message, at) => isDeepStrictEqual(current[at], message));
}

/** Whether a refresh bound to `now` repeats a request bound to `then` (both unbound: another kind's, always). */
function sameBinding(then: BoundAt | undefined, now: BoundAt | undefined): boolean {
	if (then === undefined || now === undefined) return then === now;
	return then.revision === now.revision && then.destination === now.destination;
}
