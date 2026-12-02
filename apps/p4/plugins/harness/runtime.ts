// The harness on a session's worker (target §6, §19; p3's `worker.ts`, made tidy to the target): one host-lifetime
// object opens Durable on the session's store with the registry, models and environments of what the agent holds
// (`agent-parts.ts`: the kinds' parts and the interface-wide parts, each by its slot), follows the holding, the parts,
// the always-installed extensions and the session's settings (written into the conversations' agents as they change,
// `settings.ts`), resumes the work left once the holding is applied, the parts are ready and the settings applied
// (`ready`, as p3's: one bound; a submit waits the same, and neither configures a model), and contributes the open
// harness (`SessionHarness`), Durable's run settings and what keeps the worker alive (`WorkerBusy`): a runnable task,
// or a deadline publication the server has not acknowledged (`wakeups.ts`; Durable §5.6: a process that exits when
// idle hands its next deadline on first). Once the session's work ended (`SessionSettings.ended`: archived or removed)
// it aborts every top-level conversation, refuses sends, resumes nothing and keeps the worker up for nothing, so the
// runner's idle stop ends it; stored work stays, and a session restored while its worker runs takes sends again.

import {
	BACKGROUND_CONTEXT,
	type Context,
	conversationId,
	forbidden,
	invalid,
	type P4Principal,
	type RegistryValue,
	reportError,
	type StoreSelf,
	until,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	createFitImagesExtension,
	createRegistry,
	type Deadline,
	Harness,
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	type Holding,
	InterfaceHarnessParts,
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
import { sessionCodemode, workerSandbox } from "./codemode.ts";
import { effectsOf } from "./effects.ts";
import { messages } from "./messages.ts";
import { type OpenSession, openSession } from "./session.ts";
import { ConversationSettings } from "./settings.ts";
import { Wakeups } from "./wakeups.ts";

/**
 * How long a resume or a submit waits, in all, for the holding's first value, the parts' readiness and effects and the
 * settings applied before it goes on with what was given (reported): a holding or a model provider that never gets
 * ready must not stop the agent. A liveness bound, not a limit on data.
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
	const interfaces = self.registry(InterfaceHarnessParts);
	const plugins = self.registry(HarnessPlugins);
	const holding = self.registry(HeldThings);
	const settings = self.registry(SessionSettings);
	const run = self.registry(HarnessSettings);
	const active = self.writable(false);
	/**
	 * Counts the changes the settings follower takes, of the settings or of the composed models (a model a choice
	 * waits for offered): one routine over it, so two follows never run at once.
	 */
	const changes = self.writable(0);
	const changed = (): void => changes.set(changes.value + 1);
	const deadline = self.writable<Deadline>({ at: undefined });
	/** The last deadline publication the server acknowledged while it was the current one. */
	const acknowledged = self.writable<Deadline | undefined>(undefined);
	const wakeups = new Wakeups(active, deadline, () => opened.value.durable.resume());
	/** Whether the session's work ended (archived or removed): nothing resumes or keeps the worker up, sends refused. */
	const ended = self.derive([settings], ([now]) => now?.ended === true);
	/** What the session object answers: the holding last applied; withdrawn, its workspace only (no things kept). */
	let held: Holding | undefined;
	const opened = self.open(
		(opening) =>
			open(
				runtime.value,
				{ holding: () => held, settings, run, plugins, composed: changed, woken: wakeups.woken },
				opening,
			),
		async ({ durable, parts, session, cancel }, _reason, context) => {
			wakeups.close();
			parts.close();
			await durable.close(context);
			session.release();
			cancel();
		},
	);
	/**
	 * Applies what the agent holds now: a new holding to the parts, a withdrawn one (`null`) clears them (the parts
	 * change nothing for the inputs they were given last).
	 */
	const apply = (): void => {
		const now = holding.value;
		if (now === null) {
			if (held !== undefined) held = { workspace: held.workspace, things: NO_THINGS };
			opened.value.parts.withdraw();
		} else if (now !== undefined) {
			held = now;
			opened.value.parts.apply(now, parts.value, interfaces.value);
		}
	};
	/**
	 * Waits, all of it within `READY_MS`, until the holding's first value is known (when a plugin gives one) and applied,
	 * and then, both at once, the parts are ready with their effects run and the follower has written what the settings
	 * and the models allow (the settings and the holding come apart, and a worker's first input must run on the row's
	 * model; settings known as none don't delay). A give started while the settings were waited for (a model provider
	 * added) is waited for too, then the settings again, as its models may offer a choice still to write; settings that
	 * changed meanwhile ask the parts' readiness again (a new choice may wait for its model's definition). Past the
	 * bound, or on a failure, it goes on, reported; the caller's own cancellation stays one and lets go of the caller at
	 * once (each shared wait a `Completion` the caller leaves).
	 */
	const ready = async (context: Context): Promise<void> => {
		const { context: bound, cancel } = withCancel(context);
		const timer = setTimeout(() => cancel(new Error(`not ready in ${READY_MS} ms`)), READY_MS);
		let waiting = "the holding";
		try {
			await until(holding, (value) => value !== undefined, bound);
			apply();
			for (;;) {
				const generation = opened.value.parts.generation;
				const chosen = settings.value;
				waiting = "the parts";
				// The parts' readiness is for the settings now (a changed choice may wait for a model's definition).
				await opened.value.parts.ready(bound, () => settings.value);
				waiting = "the settings";
				await opened.value.settings.applied(bound);
				// Ready means ready for the settings as they are now: changed during either wait, it goes round again.
				if (opened.value.parts.generation === generation && settings.value === chosen) break;
			}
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
		self.derive([active, deadline, acknowledged, ended], ([now, current, acked, over]) =>
			!over && (now || (current.at !== undefined && acked !== current)) ? 1 : 0,
		),
	);
	self.on(holding, apply);
	self.on(parts, apply);
	self.on(interfaces, apply);
	self.on(plugins, ({ value }) => opened.value.parts.plugins(value));
	// The settings are written into the conversations' agents when they or the models change, never at a submit.
	self.on(settings, changed);
	self.on(changes, (_value, ctx) => opened.value.settings.follow(ctx));
	// The work the last worker left resumes once what the agent holds is applied and ready, unless the session's work
	// ended; a session restored while its worker still runs resumes then.
	let started = false;
	self.onLive(async (ctx) => {
		await ready(ctx);
		started = true;
		if (!ended.value) wakeups.resumed();
	});
	self.on(ended, async ({ value: over }, ctx) => {
		if (!over) {
			if (started) wakeups.resumed();
			return;
		}
		wakeups.close();
		await abortTopLevel(opened.value.durable, ctx);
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
		location: (conversation, context) => opened.value.settings.location(conversationId(conversation), context),
		submit: async (conversation, { text, requestId }, context) => {
			await ready(context);
			if (ended.value)
				throw forbidden("harness: this session's work ended", { message: messages.message("workEnded") });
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

/** How many conversation records a scan reads at a time: a batch, every conversation visited. */
const SCAN_PAGE = 100;

/**
 * Aborts every top-level conversation (no owner) of `durable`: queued inputs withdrawn, queued writes kept, the tasks
 * of its current work aborted (Durable's `Conversation.abort`); stored work stays.
 */
async function abortTopLevel(durable: Harness, context: Context): Promise<void> {
	let page = await durable.commit((tx) => tx.scanConversations({}, SCAN_PAGE), context);
	for (;;) {
		for (const record of page.items) {
			if (record.owner === undefined) await (await durable.conversation(record.id, context))?.abort(context);
		}
		const next = page.next;
		if (next === undefined) return;
		page = await durable.commit((tx) => tx.scanConversations({}, SCAN_PAGE, next), context);
	}
}

/** The registries and writables the harness opens with, read at each use. */
type Sources = {
	/** The holding last applied (the session object's things and workspace). */
	readonly holding: () => Holding | undefined;
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly run: RegistryValue<RunSettings>;
	readonly plugins: RegistryValue<Plugins>;
	/** Told each new `Models` the parts compose. */
	readonly composed: () => void;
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
	// settings for the models or the harness, only once the root is made below.
	let parts!: AgentParts;
	let durable!: Harness;
	const settings = new ConversationSettings({
		settings: () => sources.settings.value,
		models: () => parts.models,
		durable: () => durable,
	});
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
		const session = openSession(runtime, sources.holding, settings.location);
		const codemode = sessionCodemode(() => workerSandbox(runtime.codemode));
		close = async () => {
			await durable.close(context);
			session.release();
			cancel();
		};
		const own = { before: [codemode], after: [createFitImagesExtension(runtime.images)] };
		parts = new AgentParts(
			registry,
			session.session,
			own,
			sources.plugins.value,
			effectsOf(durable),
			sources.composed,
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
