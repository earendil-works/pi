// Prompt cache warming on a session's worker: before the cache entry a conversation's last request wrote expires, that
// request is sent again with a one-token cap, while pi-ai's policy says it pays off. The request is remembered by its
// response because only a byte-identical prompt hits the cache; a refresh goes through the harness's current `Models`,
// so it takes the provider's auth at that moment and Use taken back refuses it. Nothing is durable: a reload or the
// worker's stop ends every run, and the next response starts warming again.

import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/p4/v1";
import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	CACHE_WARMING_MAX_AGE_MS,
	CACHE_WARMING_MAX_IDLE_AGE_MS,
	type CacheWarmingPhase,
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
} from "@earendil-works/p4/v1/worker";
import { topLevel } from "@earendil-works/p4/v1/worker/harness";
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
};

/** What warming reads and does outside itself; the worker facet binds it to the held providers and the harness. */
export type WarmingHost = {
	/** Whether model provider `provider` is held with Use and its `promptCache.warm` is on now. */
	warm(provider: ProviderId): boolean;
	/** The session's Durable harness (`undefined`: not open, or closing). */
	harness(): Harness | undefined;
	/** Counts the conversations being warmed: a count keeps the worker alive. */
	busy(delta: number): void;
};

/** One conversation's warming: the request it repeats, how, and its timer. */
type Run = {
	readonly request: SentRequest;
	/** The harness's `Models` now (a new one per change of the providers). */
	readonly models: () => Models;
	/** The request's prompt size, as the provider reported it. */
	readonly promptTokens: number;
	readonly delayMs: number;
	readonly startedAt: number;
	readonly controller: AbortController;
	timer?: ReturnType<typeof setTimeout>;
};

/**
 * The prompt cache warming of a session's worker: one run per conversation, started by each response of a warming
 * provider (`hooks`) and replaced by the next; each refresh asks again whether it is wanted, at most an hour after the
 * request (half an hour once idle). An armed run keeps the worker alive (`WarmingHost.busy`).
 */
export class CacheWarming {
	readonly #host: WarmingHost;
	readonly #requests = new WeakMap<AssistantMessage, SentRequest>();
	readonly #runs = new Map<ConversationId, Run>();
	#closed = false;
	/** Durable's hook starting each response's run (one array: an unchanged give installs nothing again). */
	readonly hooks: Extension["hooks"];

	/** Warming bound to `host`. */
	constructor(host: WarmingHost) {
		this.#host = host;
		this.hooks = [
			hook(GenerationTask, {
				// `api.models` reads the harness's current `Models` at each access, also after the hook.
				afterResponse: (message, api) => this.#start(api.conversationId, message, () => api.models),
			}),
		];
	}

	/**
	 * Remembers `request` by `stream`'s response: told before Durable reads the response, so its hook finds it. Kept
	 * without the request's own signal, telemetry and payload hook, and without its auth (a refresh asks for its own).
	 */
	sent(stream: AssistantMessageEventStream, request: SentRequest): void {
		const {
			signal: _signal,
			telemetry: _telemetry,
			onPayload: _onPayload,
			apiKey: _apiKey,
			headers: _headers,
			env: _env,
			...options
		} = request.options ?? {};
		const kept = { ...request, options };
		void stream.result().then((message) => this.#requests.set(message, kept));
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
	#start(conversationId: ConversationId, message: AssistantMessage, models: () => Models): void {
		this.#stop(conversationId);
		const request = this.#requests.get(message);
		// Another plugin's provider sent it, or it failed or was aborted: nothing to warm.
		if (request === undefined || message.stopReason === "error" || message.stopReason === "aborted") return;
		// A response of a request under way when the object ended (its successor warms the next).
		if (this.#closed) return;
		if (!this.#host.warm(request.provider)) return;
		if (!isCacheWarmingReplayable(request.model, request.options)) return;
		const ttlMs = getPromptCacheTtlMs(request.model, request.options);
		const delayMs = ttlMs === undefined ? undefined : getCacheWarmingDelayMs(ttlMs);
		if (delayMs === undefined) return;
		const { input, cacheRead, cacheWrite } = message.usage;
		const run: Run = {
			request,
			models,
			promptTokens: input + cacheRead + cacheWrite,
			delayMs,
			startedAt: Date.now(),
			controller: new AbortController(),
		};
		this.#runs.set(conversationId, run);
		this.#host.busy(1);
		run.timer = setTimeout(() => void this.#refresh(conversationId, run), delayMs);
	}

	/** Stops the conversation's run; a refresh in flight is aborted. */
	#stop(conversationId: ConversationId): void {
		const run = this.#runs.get(conversationId);
		if (run === undefined) return;
		this.#runs.delete(conversationId);
		end(run);
		this.#host.busy(-1);
	}

	/** One refresh of `run`, when still wanted; then the next one is armed. */
	async #refresh(conversationId: ConversationId, run: Run): Promise<void> {
		try {
			if (!(await this.#wanted(conversationId, run))) {
				if (this.#runs.get(conversationId) === run) this.#stop(conversationId);
				return;
			}
			const { model, messages, options } = run.request;
			const message = await run
				.models()
				.completeSimple(
					model,
					{ messages: [...messages] },
					getCacheWarmingRequestOptions(options ?? {}, run.controller.signal),
				);
			if (this.#runs.get(conversationId) !== run) return;
			if (message.stopReason !== "error" && message.stopReason !== "aborted")
				await this.#record(conversationId, message);
		} catch (error) {
			// Best effort: a failed refresh never touches the conversation; the next one may succeed.
			if (!run.controller.signal.aborted)
				reportError("providers: a prompt cache refresh", error, BACKGROUND_CONTEXT);
		}
		if (this.#runs.get(conversationId) === run)
			run.timer = setTimeout(() => void this.#refresh(conversationId, run), run.delayMs);
	}

	/** Whether this refresh is still wanted: the run current, its provider warming, in its phase's window, paying off. */
	async #wanted(conversationId: ConversationId, run: Run): Promise<boolean> {
		if (!this.#host.warm(run.request.provider)) return false;
		const phase = await this.#phase(conversationId, run.request);
		if (phase === undefined) return false;
		const maxAge = phase === "idle" ? CACHE_WARMING_MAX_IDLE_AGE_MS : CACHE_WARMING_MAX_AGE_MS;
		if (Date.now() > run.startedAt + maxAge) return false;
		const { action } = evaluateCacheWarming(run.request.model, run.promptTokens, phase);
		return action === "warm" && this.#runs.get(conversationId) === run;
	}

	/**
	 * `streaming` while the conversation's run is under way, `idle` after it in a top-level conversation; `undefined`
	 * when warming it is pointless: a request of it in flight, another model, a context that no longer starts with the
	 * request's messages (a reset, a compaction, an edit), or an idle conversation that isn't top-level (a subagent's
	 * work is usually done).
	 */
	async #phase(conversationId: ConversationId, request: SentRequest): Promise<CacheWarmingPhase | undefined> {
		const durable = this.#host.harness();
		if (durable === undefined) return undefined;
		const context = BACKGROUND_CONTEXT;
		const live = await durable.snapshot(LiveDoc, conversationId, context);
		// A request is in flight, backing off or being polled: its response replaces the run.
		if (live?.generation !== undefined) return undefined;
		const running = live?.run !== undefined;
		const api = { commit: durable.commit.bind(durable), conversationId };
		if (!running && !(await topLevel(api, context))) return undefined;
		const conversation = await durable.conversation(conversationId, context);
		if (conversation === undefined) return undefined;
		const { model } = await conversation.agent(context);
		if (model?.provider !== request.provider || model.modelId !== request.model.id) return undefined;
		const current = (await conversation.context(context)).messages;
		if (!startsWith(current, request.messages)) return undefined;
		return running ? "streaming" : "idle";
	}

	/** Adds a refresh's spend to the conversation's usage, as Durable records a response's. */
	async #record(conversationId: ConversationId, { provider, model, usage }: AssistantMessage): Promise<void> {
		await this.#host
			.harness()
			?.commit((tx) => recordUsage(tx, conversationId, "models", `${provider}/${model}`, usage), BACKGROUND_CONTEXT);
	}
}

/** Ends `run`: its timer cleared, a refresh in flight aborted. */
function end(run: Run): void {
	clearTimeout(run.timer);
	run.controller.abort();
}

/** Whether `current` starts with `sent`, compared by role and timestamp. */
function startsWith(current: readonly Message[], sent: readonly Message[]): boolean {
	return (
		current.length >= sent.length &&
		sent.every((message, at) => current[at]!.role === message.role && current[at]!.timestamp === message.timestamp)
	);
}
