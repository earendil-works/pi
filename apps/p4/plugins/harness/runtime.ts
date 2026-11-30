// The harness on a session's worker (target §6, §19; p3's `worker.ts`, made tidy to the target): one host-lifetime
// object opens Durable on the session's store with the registry, models and environments of what the agent holds
// (`agent-parts.ts`), follows the holding, the kinds' parts, the always-installed extensions and the session's settings,
// resumes the work left once those are applied and ready, and contributes the open harness (`SessionHarness`), Durable's
// run settings and what keeps the worker alive (`WorkerBusy`, from `wakeups.ts`): a runnable task, or a sleep's
// deadline the server has not acknowledged yet (Durable §5.6: a process that exits when idle hands its next deadline on
// first).

import {
	BACKGROUND_CONTEXT,
	type Context,
	invalid,
	type P4Principal,
	type RegistryValue,
	reportError,
	type StoreSelf,
	until,
	untilAborted,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	type ConversationId,
	createFitImagesExtension,
	createRegistry,
	Harness,
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	type Holding,
	type OpenHarness,
	type RunSettings,
	SessionHarness,
	SessionSettings,
	StoreStorage,
	ThingHarnessParts,
	type Wake,
	WorkerBusy,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/p4/v1/worker";
import { AgentParts, type Plugins } from "./agent-parts.ts";
import { effectsOf } from "./effects.ts";
import { type OpenSession, openSession } from "./session.ts";
import { ConversationSettings } from "./settings.ts";
import { Wakeups } from "./wakeups.ts";

/**
 * How long a resume or a submit waits for the holding's first value, the session's settings, the parts' readiness and
 * their effects before it goes on with what was given (reported): a holding or a login that never gets ready must not
 * stop the agent. A liveness bound, not a limit on data.
 */
export const READY_MS = 10_000;

/** The owner name of Durable's tables and documents in the session's store. */
const STORAGE_OWNER = "harness";

/** The open harness: Durable, what the agent holds applied, its session object and its settings. */
type Opened = {
	readonly durable: Harness;
	readonly parts: AgentParts;
	readonly session: OpenSession;
	readonly settings: ConversationSettings;
	/** Aborts the harness's own context (`again`'s watches, effects, held objects). */
	readonly cancel: () => void;
};

/** The harness object's setup (`contribute(host, "harness.runtime", harnessRuntime)`). */
export function harnessRuntime(self: StoreSelf<P4Principal>): void {
	const runtime = self.registry(WorkerRuntime);
	const parts = self.registry(ThingHarnessParts);
	const plugins = self.registry(HarnessPlugins);
	const holding = self.registry(HeldThings);
	const settings = self.registry(SessionSettings);
	const run = self.registry(HarnessSettings);
	const active = self.writable(false);
	const deadline = self.writable<number | undefined>(undefined);
	const acknowledged = self.writable<number | undefined>(undefined);
	const wakeups = new Wakeups(active, deadline, () => opened.value.durable.resume());
	const opened = self.open(
		(opening) => open(runtime.value, { holding, settings, run, plugins, woken: wakeups.woken }, opening),
		async ({ durable, parts, session, cancel }, _reason, context) => {
			wakeups.close();
			parts.close();
			await durable.close(context);
			session.release();
			cancel();
		},
	);
	/** Applies what the agent holds now (nothing while no holding has published). */
	const apply = (): void => {
		const now = holding.value;
		if (now !== undefined && now !== null) opened.value.parts.apply(now, parts.value);
	};
	/**
	 * Waits, each at most `READY_MS`, for the holding's first value and the session's settings (when a plugin gives
	 * them), applies, and waits for the parts' readiness and effects; past the bound it goes on, reported. The caller's
	 * own cancellation stays one.
	 */
	const ready = async (context: Context): Promise<void> => {
		const bound = withAbortSignal(AbortSignal.timeout(READY_MS), context);
		const waited = async (what: string, wait: Promise<unknown>): Promise<void> => {
			try {
				// A part's `ready` may ignore its context: the bound holds whatever it does.
				await Promise.race([
					wait,
					untilAborted(bound).then(() => {
						throw bound.abortSignal?.reason;
					}),
				]);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				reportError(
					`p4 harness: ${runtime.value.session}: ${what} not ready in ${READY_MS} ms`,
					error,
					BACKGROUND_CONTEXT,
				);
			}
		};
		await waited(
			"the holding",
			until(holding, (value) => value !== undefined, bound),
		);
		await waited(
			"the session's settings",
			until(settings, (value) => value !== undefined, bound),
		);
		apply();
		await opened.value.settings.follow(context);
		await waited("the parts", opened.value.parts.ready(bound));
	};
	self.contribute(
		WorkerBusy,
		self.derive([active, deadline, acknowledged], ([now, at, acked]) =>
			now || (at !== undefined && at !== acked) ? 1 : 0,
		),
	);
	self.on(holding, async (_call, ctx) => {
		apply();
		await opened.value.settings.follow(ctx);
	});
	self.on(parts, async (_call, ctx) => {
		apply();
		await opened.value.settings.follow(ctx);
	});
	self.on(plugins, ({ value }) => opened.value.parts.plugins(value));
	self.on(settings, (_call, ctx) => opened.value.settings.follow(ctx));
	// The work the last worker left resumes once what the agent holds is applied and ready.
	self.onLive(async (ctx) => {
		await ready(ctx);
		wakeups.resumed();
	});
	const harness: OpenHarness = {
		get durable() {
			return opened.value.durable;
		},
		deadline,
		acknowledged: (at) => acknowledged.set(at),
		submit: async (conversation, { text, requestId }, context) => {
			await ready(context);
			const { durable } = opened.value;
			const target =
				conversation === undefined
					? await durable.root(context)
					: await durable.conversation(Number(conversation) as ConversationId, context);
			if (target === undefined) throw invalid("args", `harness: no conversation ${conversation}`);
			return (await target.submit({ type: "input", content: text, requestId }, context)).id;
		},
	};
	self.contribute(SessionHarness, harness);
}

/** The registries the harness opens with, read at each use. */
type Sources = {
	readonly holding: RegistryValue<Holding | undefined | null>;
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly run: RegistryValue<RunSettings>;
	readonly plugins: RegistryValue<Plugins>;
	/** Durable's `onWake`. */
	readonly woken: (wake: Wake) => void;
};

/**
 * Durable on the session's store, paused, with the harness's own extensions (image fitting) and the always-installed
 * ones installed, and the root conversation made. Its base context is the background one (aborted with the opening),
 * carrying the worker's host for `chord()`: every task phase inherits it.
 */
async function open(runtime: WorkerRuntime, sources: Sources, opening: Context): Promise<Opened> {
	const { context, cancel } = withCancel(
		withChordHost(
			runtime.host,
			opening.abortSignal === undefined
				? BACKGROUND_CONTEXT
				: withAbortSignal(opening.abortSignal, BACKGROUND_CONTEXT),
		),
	);
	const registry = createRegistry();
	// Both assigned before anything calls back: Durable asks for models, environments and its creation hook, and the
	// settings for a provider or the harness, only once the root is made below.
	let parts!: AgentParts;
	let durable!: Harness;
	const settings = new ConversationSettings({
		settings: () => sources.settings.value,
		models: () => parts.models,
		providerOf: (login) => parts.providerOf(login),
		durable: () => durable,
	});
	try {
		const storage = await StoreStorage.open(runtime.store, STORAGE_OWNER, context);
		durable = await Harness.open(
			storage,
			{
				models: () => parts.models,
				registry,
				settings: () => sources.run.value,
				env: async ({ conversationId }, ctx) => {
					const at = await settings.location(conversationId, ctx);
					return at === undefined ? undefined : parts.env(at, ctx);
				},
				conversationCreated: settings.created,
				onWake: sources.woken,
				onReport: (report) => reportError(`p4 harness: ${runtime.session}`, report, BACKGROUND_CONTEXT),
			},
			context,
		).catch(async (error: unknown) => {
			await storage.close(context);
			throw error;
		});
	} catch (error) {
		cancel();
		throw error;
	}
	const session = openSession(runtime, () => sources.holding.value ?? undefined, settings.location, context);
	parts = new AgentParts(
		registry,
		session.session,
		[createFitImagesExtension(runtime.images)],
		effectsOf(durable),
		context,
	);
	parts.plugins(sources.plugins.value);
	try {
		// The root conversation exists from the first open on: the transcript and the reporter follow it.
		await durable.root(context);
	} catch (error) {
		await durable.close(context);
		session.release();
		cancel();
		throw error;
	}
	return { durable, parts, session, settings, cancel };
}
