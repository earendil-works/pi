// The harness on a session's worker (target §6, §19; p3's `worker.ts`, made tidy to the target): one host-lifetime
// object opens Durable on the session's store with the registry, models and environments of what the agent holds
// (`agent-parts.ts`), follows the holding, the kinds' parts, the always-installed extensions, the session's settings
// and the models, resumes the work left once those are applied and ready (`ready`: one bound over the whole wait,
// current to the last input), and contributes the open harness (`SessionHarness`), Durable's run settings and what
// keeps the worker alive (`WorkerBusy`): a runnable task, or a deadline publication the server has not acknowledged
// (`wakeups.ts`; Durable §5.6: a process that exits when idle hands its next deadline on first).

import {
	BACKGROUND_CONTEXT,
	type Context,
	conversationId,
	invalid,
	type P4Principal,
	type RegistryValue,
	reportError,
	type StoreSelf,
	until,
	type Writable,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	createFitImagesExtension,
	createModels,
	createRegistry,
	type Deadline,
	Harness,
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	type Holding,
	type Models,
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
import { AgentParts, type Parts, type Plugins } from "./agent-parts.ts";
import { effectsOf } from "./effects.ts";
import { type OpenSession, openSession } from "./session.ts";
import { ConversationSettings } from "./settings.ts";
import { bounded } from "./waits.ts";
import { Wakeups } from "./wakeups.ts";

/**
 * How long a resume or a submit waits, in all, for the holding's first value, the session's settings, the parts'
 * readiness and effects and the settings they make configurable before it goes on with what was given (reported): a
 * holding or a login that never gets ready must not stop the agent. A liveness bound, not a limit on data.
 */
export const READY_MS = 10_000;

/** What a withdrawn holding leaves the session object: no things (the same map each time). */
const NO_THINGS: Holding["things"] = new Map();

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
	const models = self.writable<Models>(createModels());
	const active = self.writable(false);
	const deadline = self.writable<Deadline>({ at: undefined });
	/** The last deadline publication the server acknowledged while it was the current one. */
	const acknowledged = self.writable<Deadline | undefined>(undefined);
	const wakeups = new Wakeups(active, deadline, () => opened.value.durable.resume());
	/** What was applied last: the holding's value and the parts table. */
	let applied: { readonly holding: Holding | null | undefined; readonly parts: Parts } | undefined;
	/** What the session object answers: the holding last applied; withdrawn, its workspace only (no things kept). */
	let held: Holding | undefined;
	const opened = self.open(
		(opening) =>
			open(runtime.value, { holding: () => held, settings, run, plugins, models, woken: wakeups.woken }, opening),
		async ({ durable, parts, session, cancel }, _reason, context) => {
			wakeups.close();
			parts.close();
			await durable.close(context);
			session.release();
			cancel();
		},
	);
	/** Whether what the agent holds now is what was applied last. */
	const current = () => applied !== undefined && holding.value === applied.holding && parts.value === applied.parts;
	/** Applies what the agent holds now: a new holding to the parts, a withdrawn one (`null`) clears them. */
	const apply = (): void => {
		if (current()) return;
		const now = holding.value;
		applied = { holding: now, parts: parts.value };
		if (now === null) {
			if (held !== undefined) held = { workspace: held.workspace, things: NO_THINGS };
			opened.value.parts.withdraw();
		} else if (now !== undefined) {
			held = now;
			opened.value.parts.apply(now, parts.value);
		}
	};
	/**
	 * Waits, all of it within `READY_MS`, until the holding's first value and the session's settings are known (when a
	 * plugin gives them), the current inputs are applied, the parts are ready with their effects run, and the settings
	 * followed; an input applied or an effect started meanwhile is waited for too (the parts' generation, read before
	 * the waits and compared after the last). Past the bound, or on a failure, it goes on, reported; the caller's own
	 * cancellation stays one and lets go of the caller at once (`bounded`). The settings drain is joined because stored
	 * work starts at `resume()`: a conversation whose start model a drain configures (a stored start) must have it
	 * committed before the scheduler runs its generation, or that generation fails without a model.
	 */
	const ready = async (context: Context): Promise<void> => {
		const { context: bound, cancel } = withCancel(context);
		const timer = setTimeout(() => cancel(new Error(`not ready in ${READY_MS} ms`)), READY_MS);
		let waiting = "the holding";
		try {
			await bounded(
				until(holding, (value) => value !== undefined, bound),
				bound,
			);
			waiting = "the session's settings";
			await bounded(
				until(settings, (value) => value !== undefined, bound),
				bound,
			);
			const { parts: given, settings: following } = opened.value;
			let generation: number;
			do {
				apply();
				generation = given.generation;
				waiting = "the parts";
				await given.ready(bound);
				waiting = "the settings";
				await bounded(following.follow(), bound);
			} while (!current() || given.generation !== generation);
		} catch (error) {
			if (context.abortSignal?.aborted === true) throw error;
			const why = bound.abortSignal?.aborted === true ? `not ready in ${READY_MS} ms` : "failed";
			reportError(`p4 harness: ${runtime.value.session}: ${waiting} ${why}`, error, BACKGROUND_CONTEXT);
		} finally {
			clearTimeout(timer);
			cancel();
		}
	};
	self.contribute(
		WorkerBusy,
		self.derive([active, deadline, acknowledged], ([now, current, acked]) =>
			now || (current.at !== undefined && acked !== current) ? 1 : 0,
		),
	);
	self.on(holding, apply);
	self.on(parts, apply);
	self.on(plugins, ({ value }) => opened.value.parts.plugins(value));
	// The settings are followed when they or the models (a login's provider composed) change, never per submit.
	self.on(settings, () => opened.value.settings.follow());
	self.on(models, () => opened.value.settings.follow());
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
		// Only the current publication of this harness counts: a reply for an older one, or for another harness's (a
		// reload's), never acknowledges the deadline published now.
		acknowledged: (publication) => {
			if (publication === deadline.value) acknowledged.set(publication);
		},
		submit: async (conversation, { text, requestId }, context) => {
			await ready(context);
			const { durable } = opened.value;
			const target =
				conversation === undefined
					? await durable.root(context)
					: await durable.conversation(conversationId(conversation), context);
			if (target === undefined) throw invalid("args", `harness: no conversation ${conversation}`);
			return (await target.submit({ type: "input", content: text, requestId }, context)).id;
		},
	};
	self.contribute(SessionHarness, harness);
}

/** The registries and writables the harness opens with, read at each use. */
type Sources = {
	/** The holding last applied (the session object's things and workspace). */
	readonly holding: () => Holding | undefined;
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly run: RegistryValue<RunSettings>;
	readonly plugins: RegistryValue<Plugins>;
	/** Each new `Models` the parts compose, followed by the settings. */
	readonly models: Writable<Models>;
	/** Durable's `onWake`. */
	readonly woken: (wake: Wake) => void;
};

/**
 * Durable on the session's store, paused, with the harness's own extensions and the always-installed ones installed
 * (code mode, the `HarnessPlugins` ones, image fitting), and the root conversation made. Its base context is the
 * background one (aborted with the opening), carrying the worker's host for `chord()`: every task phase inherits it.
 */
async function open(runtime: WorkerRuntime, sources: Sources, opening: Context): Promise<Opened> {
	// Chord gives every opener's context a signal (aborted when the object closes).
	const { context, cancel } = withCancel(
		withChordHost(runtime.host, withAbortSignal(opening.abortSignal!, BACKGROUND_CONTEXT)),
	);
	const registry = createRegistry();
	// Both assigned before anything calls back: Durable asks for models, environments and its creation hook, and the
	// settings for a provider or the harness, only once the root is made below.
	let parts!: AgentParts;
	let durable!: Harness;
	const settings = new ConversationSettings(
		{
			settings: () => sources.settings.value,
			models: () => parts.models,
			providerOf: (login) => parts.providerOf(login),
			durable: () => durable,
		},
		context,
	);
	let close = async () => cancel();
	try {
		const storage = await StoreStorage.open(runtime.store, STORAGE_OWNER, context);
		close = async () => {
			await storage.close(context);
			cancel();
		};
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
		);
		const session = openSession(runtime, sources.holding, settings.location, context);
		close = async () => {
			await durable.close(context);
			session.release();
			cancel();
		};
		const own = { before: [], after: [createFitImagesExtension(runtime.images)] };
		parts = new AgentParts(
			registry,
			session.session,
			own,
			sources.plugins.value,
			effectsOf(durable),
			(composed) => sources.models.set(composed),
			context,
		);
		// The root conversation exists from the first open on: the transcript and the reporter follow it.
		await durable.root(context);
		return { durable, parts, session, settings, cancel };
	} catch (error) {
		await close();
		throw error;
	}
}
