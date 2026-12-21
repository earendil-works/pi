// The harness on a session's worker (target §6, §19): one host-lifetime object that runs Durable for the session.
// Nothing is given a pair of the session's objects that is not live. The work left resumes once the holding is applied,
// the parts are ready and the settings applied (`ready`: one bound; a submit waits the same, and neither configures a
// model). The worker stays alive for a runnable task or an armed sleep (Durable §5.6: without the server taking over
// its wakes, the process that sleeps stays up and wakes the sleep itself).
//
// Once the session's work ended (archived or removed) it closes Durable (no invocation runs once that resolved; the
// tasks it stopped are written back as pending, no outcome; queued inputs kept) and ends the worker; its close is an
// end step registered at its open, so no reload or object's end cancels it. From the end on nothing on this worker
// starts or touches Durable, a restore meanwhile included (`closing`, which readers of the open harness see too): a
// worker started after the restore opens Durable again and resumes where it was.

import {
	AssistantEntry,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	CompactionEntry,
	type Context,
	epochNow,
	epochPlus,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type RegistryValue,
	ResetEntry,
	reportError,
	type StoreSelf,
	SystemEntry,
	ThingKindsView,
	ToolResultEntry,
	UserEntry,
	until,
	withAbortSignal,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	type Conversation,
	createFitImagesExtension,
	createRegistry,
	fitImages,
	Harness,
	hold,
	type ImageProcessor,
	imageLimits,
	StoreStorage,
	type Wake,
	WorkerBusy,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { AgentParts, type Owners, type Plugins, type Tables } from "./agent-parts.ts";
import { sessionCodemode, workerSandbox } from "./codemode.ts";
import { type CodemodeChoice, codemodeIn } from "./codemode-choice.ts";
import { type ConversationKey, conversationId, type ExpandedMention, INPUT_ENTRY, inputDraft } from "./contract.ts";
import {
	type Deadline,
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	type Holding,
	type OpenHarness,
	type RunSettings,
	SessionHarness,
	SessionSettings,
} from "./contract.worker.ts";
import { effectsOf } from "./effects.ts";
import { follow } from "./follow.ts";
import { messages } from "./messages.ts";
import { AppliedHolding, LOADING_MS } from "./pair.ts";
import { harnessPlugin } from "./plugin.ts";
import { REPLIES } from "./reply.ts";
import { SENDERS } from "./senders.ts";
import { ConversationSettings, locationsOf } from "./settings.ts";
import { InterfaceHarnessParts, ThingHarnessParts } from "./thing-harness.ts";
import { KindTools } from "./thing-tools.ts";
import { Wakeups } from "./wakeups.ts";

/**
 * How long a resume or a submit waits, in all, for the holding's first value, the parts' readiness and effects and the
 * settings applied before it goes on with what was given (reported): a holding or a model provider that never gets
 * ready must not stop the agent. A liveness bound, not a limit on data.
 */
export const READY_MS = 10_000;

/** Why a wait for readiness ended early: the session's work ended. */
const ENDED = new Error("harness: the session's work ended");

/** An input without mentions (the same array each time). */
const NO_MENTIONS: readonly ExpandedMention[] = [];
/**
 * The owner name of Durable's tables and documents in the session's store: the first part of their SQL names, beside
 * every object's contract name there, so the plugin's name prefixes it.
 */
const STORAGE_OWNER = harnessPlugin.id("durable");

/** The open harness: Durable, what the agent holds applied, which holding it applies and its settings. */
type Opened = {
	readonly durable: Harness;
	readonly parts: AgentParts;
	readonly applied: AppliedHolding;
	readonly settings: ConversationSettings;
	/** Aborts the harness's own context (`again`'s watches, effects, held objects). */
	readonly cancel: () => void;
};

/** Why an ending worker's harness opens nothing. */
const ENDING = new Error("harness: the worker is ending");

/** The harness object's setup (`contribute(host, harnessPlugin.id("runtime"), harnessRuntime)`). */
export function harnessRuntime(self: StoreSelf<PiRoamPrincipal>): void {
	const runtime = self.registry(WorkerRuntime);
	const parts = self.registry(ThingHarnessParts);
	const interfaces = self.registry(InterfaceHarnessParts);
	const tools = self.registry(KindTools);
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
	const deadline = self.writable<Deadline>({ wakeAt: undefined });
	/** Where each conversation works now, as the settings want it. */
	const locations = self.derive([settings], ([now]) => locationsOf(now));
	const wakeups = new Wakeups(active, deadline, () => opened.value.durable.resume());
	/**
	 * Whether the session's work ended (archived or removed): its Durable closes and the worker stops, sends refused.
	 */
	const ended = self.derive([settings], ([now]) => now?.ended === true);
	/**
	 * Whether the worker is ending (`WorkerRuntime.end`, the first end's latch): for good, a restore (settings no longer
	 * ended) included, as only a new worker reopens Durable. Nothing on this worker touches Durable once it is set.
	 */
	const closing = (): boolean => runtime.value.ending;
	/** Whether the work is over for this harness: ended now, or the worker ending since an earlier end. */
	const over = (): boolean => closing() || ended.value;
	/** Each installed interface's owner, as the harness last saw them (`ThingKindsView`; none until it is live). */
	const owners = self.writable<Owners>({});
	/** The tables last given to the parts: a new object only when one of them changed. */
	let tables: Tables | undefined;
	/** The holding last given to the parts (none: withdrawn), whose nearest code mode thing decides code mode. */
	let chosen: Holding | undefined;
	/**
	 * Ends what `opened` holds: the pair's watches, the parts' watches and effects, the wakeups, Durable (the join), the
	 * held objects. Under no caller's context: the close is owed whole, whoever started it and whoever stopped waiting
	 * for it.
	 */
	const shut = async ({ durable, parts, applied, cancel }: Opened): Promise<void> => {
		applied.close();
		wakeups.close();
		parts.close();
		await durable.close(BACKGROUND_CONTEXT);
		cancel();
	};
	const opened = self.open(
		async (opening) => {
			// An ending worker opens no Durable: its session's next worker reopens it.
			if (closing()) throw ENDING;
			// The end's obligation covers the whole time this object owns Durable: registered before the open starts,
			// taken back only once the close settled. An end in between joins the open under way and closes what it opened
			// (or nothing, when it opened nothing); this object's end and the worker's end await the same one close, which
			// runs under no caller's context: a caller's context bounds only its own wait (the worker's end never stops
			// waiting).
			const acquired = Promise.withResolvers<Opened | undefined>();
			let shutting: Promise<void> | undefined;
			const once = (context: Context): Promise<void> => {
				if (shutting === undefined) {
					shutting = acquired.promise.then((value) => (value === undefined ? undefined : shut(value)));
					void shutting.then(unregister, unregister);
				}
				return awaitWithContext(shutting, context);
			};
			const unregister = runtime.value.atEnd(once);
			let now: Opened;
			try {
				now = await open(
					runtime.value,
					{
						settings,
						run,
						plugins,
						composed: changed,
						installed: changed,
						woken: wakeups.woken,
						paired: () => apply(),
						owners: (value) => owners.set(value),
						codemode: () => codemodeIn(chosen),
					},
					opening,
				);
			} catch (error) {
				// What it opened was closed (whole, by `open`'s own cleanup): nothing is left to close, the obligation is
				// done.
				acquired.resolve(undefined);
				unregister();
				throw error;
			}
			acquired.resolve(now);
			// Ended while it opened (a restore since erases nothing): what opened closes, and nothing of it starts.
			if (closing()) {
				await once(opening);
				throw ENDING;
			}
			return { ...now, once };
		},
		// The registration is taken back once the close settled (`once`), also when this wait is cut short.
		async (value, _reason, context) => value.once(context),
	);
	/**
	 * Applies what the agent holds now: the holding `AppliedHolding` chooses (the newest published one whose pair is
	 * live, else the last applied while its pair is), with the tables; none clears the parts (they change nothing for
	 * the inputs they were given last).
	 */
	const apply = (): void => {
		// Nothing starts once the work ended (no part is given, no effect runs).
		if (over()) return;
		const { parts: given, applied } = opened.value;
		chosen = applied.choose(holding.value);
		if (chosen === undefined) given.withdraw();
		else given.apply(chosen, tablesNow());
	};
	/** The tables as they are now: the last object while none changed. */
	const tablesNow = (): Tables => {
		const last = tables;
		if (
			last?.parts === parts.value &&
			last.interfaces === interfaces.value &&
			last.tools === tools.value &&
			last.owners === owners.value
		)
			return last;
		tables = { parts: parts.value, interfaces: interfaces.value, tools: tools.value, owners: owners.value };
		return tables;
	};
	/**
	 * Waits, all of it within `READY_MS`, until the holding's first value is known (when a plugin gives one) and
	 * applied, and then, both at once, the parts are ready with their effects run and the follower has written what the
	 * settings and the models allow (the settings and the holding come apart, and a worker's first input must run on the
	 * row's model; settings known as none don't delay). A give started while the settings
	 * were waited for (a model provider added) is waited for too, then the settings again, as its models may offer a
	 * choice still to write; settings that changed meanwhile ask the parts' readiness again (a new choice may wait for
	 * its model's definition). Past the bound, or on a failure, it goes on, reported; the session's work ending ends
	 * it at once, unreported; the caller's own cancellation stays one and lets go of the caller at once (each shared
	 * wait a `Completion` the caller leaves).
	 */
	const ready = async (context: Context): Promise<void> => {
		const { context: bound, cancel } = withCancel(context);
		if (over()) return cancel();
		const timer = setTimeout(() => cancel(new Error(`not ready in ${READY_MS} ms`)), READY_MS);
		// The end stops the wait: its Durable is closing, and what waited goes no further. (Rejects at the wait's end.)
		until(ended, (over) => over, bound).then(
			() => cancel(ENDED),
			() => {},
		);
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
			if (over()) return;
			const why = bound.abortSignal?.aborted === true ? `not ready in ${READY_MS} ms` : "failed";
			reportError(`pi-roam harness: ${runtime.value.session}: ${waiting} ${why}`, error, BACKGROUND_CONTEXT);
		} finally {
			clearTimeout(timer);
			cancel();
		}
	};
	self.contribute(
		WorkerBusy,
		self.derive([active, deadline], ([now, { wakeAt }]) => (now || wakeAt !== undefined ? 1 : 0)),
	);
	self.on(holding, apply);
	self.on(parts, apply);
	self.on(interfaces, apply);
	self.on(tools, apply);
	self.on(owners, apply);
	self.on(plugins, ({ value }) => (over() ? undefined : opened.value.parts.plugins(value)));
	// The settings are written into the conversations' agents when they or the models change, never at a submit.
	self.on(settings, changed);
	// Nothing is written once the work ended: its Durable is closing.
	self.on(changes, (_value, ctx) => (over() ? undefined : opened.value.settings.follow(ctx)));
	// The work the last worker left resumes once what the agent holds is applied and ready, unless the session's work
	// ended meanwhile (its Durable is closing).
	self.onLive(async (ctx) => {
		await ready(ctx);
		if (!over()) wakeups.resumed();
	});
	// The end freezes the work (Durable's close, registered as the worker's end step at the open, not an abort: an
	// abort enables scheduling first, so a paused harness would start work at the end) and ends the worker, as whoever
	// sees the end first does (the sessions plugin's follower, as it publishes it); a restore starts a new one.
	self.on(ended, ({ value: now }) => {
		if (now) runtime.value.end();
	});
	/**
	 * The main conversation the settings name, once they are known; refused where there are none (no session here, so
	 * no main conversation to send to).
	 */
	const mainNow = async (context: Context): Promise<ConversationKey> => {
		const known = await until(settings, (value) => value !== undefined, context);
		if (known === null || known === undefined)
			throw invalid("args", "harness: no session's settings here: a send needs its conversation");
		// Ended before any settings were known: no main conversation, and the work is over.
		if (!known.known)
			throw forbidden("harness: this session's work ended", { message: messages.message("workEnded") });
		return known.main;
	};
	/** Refuses a send once the session's work ended. */
	const refuseEnded = (): void => {
		if (over()) throw forbidden("harness: this session's work ended", { message: messages.message("workEnded") });
	};
	const harness: OpenHarness = {
		get durable() {
			return opened.value.durable;
		},
		get closing() {
			return closing();
		},
		deadline,
		active,
		get objects() {
			return opened.value.parts.objects;
		},
		location: (conversation, context) => opened.value.settings.location(conversationId(conversation), context),
		locations,
		env: (location, context) => opened.value.parts.env(location, context),
		ready,
		submit: async (conversation, { text, requestId, author, whenBusy, mentions, entry, chat }, context) => {
			if (entry !== undefined && RESERVED_KINDS.has(entry.kind))
				throw invalid("args", `harness: ${entry.kind} is an entry kind the transcript draws itself`);
			// The send's one deadline: readiness and the mentions' expansion share the ready bound.
			const deadline = epochPlus(epochNow(), READY_MS);
			await ready(context);
			refuseEnded();
			const expanded = mentions === undefined ? { text, mentions: NO_MENTIONS } : await mentions(deadline, context);
			refuseEnded();
			const { durable, parts } = opened.value;
			const key = conversation ?? (await mainNow(context));
			const target = await durable.conversation(conversationId(key), context);
			if (target === undefined) throw invalid("args", `harness: no conversation ${key}`);
			const placed = await fittedImages(expanded.mentions, target, parts, runtime.value.images, context);
			// Again at the write: the work may have ended (its Durable closing) while the conversation was looked up; a
			// send submitted before the end is frozen with the rest of the work.
			refuseEnded();
			const draft = inputDraft(author, expanded.text, placed, entry, chat);
			return (await target.submit({ ...draft, requestId, whenBusy }, context)).id;
		},
	};
	self.contribute(SessionHarness, harness);
}

/** Entry kinds no drawn input takes: Durable's own and the harness's input, which the transcript draws itself. */
const RESERVED_KINDS: ReadonlySet<string> = new Set([
	INPUT_ENTRY,
	UserEntry.kind,
	AssistantEntry.kind,
	ToolResultEntry.kind,
	CompactionEntry.kind,
	ResetEntry.kind,
	SystemEntry.kind,
]);

/**
 * `mentions` with each image of their expansions fitted to `target`'s model (Durable's `fitImages`, as a tool's result
 * is): stored as the model can take it, so the transcript never changes later. An image that can't be fitted is left
 * out; what changed is said in a text block right after it. The same array when no mention carries an image.
 */
async function fittedImages(
	mentions: readonly ExpandedMention[],
	target: Conversation,
	parts: AgentParts,
	processor: ImageProcessor,
	context: Context,
): Promise<readonly ExpandedMention[]> {
	if (!mentions.some(({ content }) => content.some((block) => block.type === "image"))) return mentions;
	const ref = (await target.agent(context)).model;
	const limits = imageLimits(ref === undefined ? undefined : parts.models.getModel(ref.provider, ref.modelId));
	return Promise.all(
		mentions.map(async ({ mention, content }) => {
			const blocks: ExpandedMention["content"][number][] = [];
			for (const block of content) {
				if (block.type !== "image") {
					blocks.push(block);
					continue;
				}
				const fitted = await fitImages([block], limits, processor);
				if (fitted.kind === "unchanged") blocks.push(block);
				else {
					blocks.push(...fitted.content);
					if (fitted.notes.length > 0) blocks.push({ type: "text", text: fitted.notes.join(" ") });
				}
			}
			return { mention, content: blocks };
		}),
	);
}

/** The registries and writables the harness opens with, read at each use. */
type Sources = {
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly run: RegistryValue<RunSettings>;
	readonly plugins: RegistryValue<Plugins>;
	/** Told each new `Models` the parts compose. */
	readonly composed: () => void;
	/**
	 * Told each change of the installed tools while a subagent has an allowlist (its Durable filter is made of them).
	 */
	readonly installed: () => void;
	/** Durable's `onWake`. */
	readonly woken: (wake: Wake) => void;
	/** Told each state change of the holding's pair (`PairWatch`). */
	readonly paired: () => void;
	/** Told each value of the interfaces' owners (`ThingKindsView.interfaces`). */
	readonly owners: (owners: Owners) => void;
	/** Code mode for the agents now, read at each use. */
	readonly codemode: () => CodemodeChoice;
};

/**
 * Durable on the session's store, paused, with the harness's own extensions and the always-installed ones installed
 * (code mode, the senders section, the `HarnessPlugins` ones, image fitting), and the root conversation made. Its base
 * context is the background one (aborted with the opening), carrying the worker's host for `chord()`: every task phase
 * inherits it.
 */
async function open(runtime: WorkerRuntime, sources: Sources, opening: Context): Promise<Opened> {
	// Chord gives every opener's context a signal (aborted when the object closes).
	const { context, cancel } = withCancel(
		withChordHost(runtime.host, withAbortSignal(opening.abortSignal!, BACKGROUND_CONTEXT)),
	);
	const registry = createRegistry();
	// Made before Durable opens: its open publishes the commit that puts the runs a stopped worker left back to pending,
	// and Durable reads its settings for that publication (and for each run end it delivers), whose selection names code
	// mode. Its sandbox is made at the first script, so making it early costs nothing.
	const codemode = sessionCodemode(
		() => workerSandbox(runtime.codemode),
		() => {
			const now = sources.codemode();
			return now.kind === "on" ? now.maxOutputTokens : undefined;
		},
	);
	// Both need the open Durable and are assigned right after its open returns. Nothing its open awaits ends a run or
	// makes a conversation (the reconcile pass it schedules publishes only after it returns), so it asks for the models,
	// environments and its creation hook, and `settings` for the models or this Durable, only for later work: a task
	// once work resumes, the root made below, a run end.
	let parts!: AgentParts;
	let durable!: Harness;
	const settings = new ConversationSettings({
		// Ended before any settings were known: nothing is wanted anywhere, as with no session here.
		settings: () => (sources.settings.value?.known === false ? null : sources.settings.value),
		models: () => parts.models,
		installed: () => registry.snapshot(),
		codemode: () => codemode,
		registry,
		durable: () => durable,
	});
	// A failed open closes what it acquired whole, under no caller's context (the opening's may be what aborted it).
	let close = async () => cancel();
	try {
		const storage = await StoreStorage.open(runtime.store, STORAGE_OWNER, context);
		close = async () => {
			await storage.close(BACKGROUND_CONTEXT);
			cancel();
		};
		durable = await Harness.open(
			storage,
			{
				models: () => parts.models,
				// Every model request through the harness (runs, compaction, hooks, tools, the prompt cache refreshes that
				// replay a request's options) ends its `User-Agent` in `pi-roam`. The attribution is pi's on purpose (Durable's
				// default, `PI_ATTRIBUTION`): OpenRouter counts Roam's requests in pi's app and keeps that app's title.
				identity: { client: "pi-roam" },
				registry,
				// The base selection is the harness's: every installed extension but the conversations' own replies, and
				// code mode only while it is on.
				settings: () => ({
					...sources.run.value,
					extensions: settings.selection(registry.snapshot(), sources.codemode().kind === "on"),
				}),
				// Where the conversation works now: a move applies from its next request or tool call.
				env: async ({ conversationId }, ctx) => {
					const at = await settings.location(conversationId, ctx);
					return at === undefined ? undefined : parts.env(at, ctx);
				},
				conversationCreated: settings.created,
				onWake: sources.woken,
				onReport: (report) => reportError(`pi-roam harness: ${runtime.session}`, report, BACKGROUND_CONTEXT),
			},
			context,
		);
		// A subagent's tools allowlist is made of the tools installed now: a change of them is followed while there is
		// one, but not the follower's own reply installs (the follow under way takes them). Counted after the install
		// returns: a listener runs inside `install`, which may be inside a follow.
		const unsubscribe = registry.subscribe(() => {
			if (settings.allowlists() && !settings.installing()) queueMicrotask(sources.installed);
		});
		context.abortSignal!.addEventListener("abort", unsubscribe, { once: true });
		close = async () => {
			await durable.close(BACKGROUND_CONTEXT);
			cancel();
		};
		// Held with the harness's context, released at its close: an interface's namespace takes its owner's description.
		follow(hold(ThingKindsView, {}, context).interfaces, sources.owners, context);
		// Code mode first, so its section leads the prompt; the senders section right after it, before every part's.
		const own = { before: [codemode, SENDERS], after: [REPLIES, createFitImagesExtension(runtime.images)] };
		parts = new AgentParts(
			{
				registry,
				session: runtime.session,
				own,
				plugins: sources.plugins.value,
				effects: effectsOf(durable),
				composed: sources.composed,
				readyMs: READY_MS,
			},
			context,
		);
		const applied = new AppliedHolding(sources.paired, context, LOADING_MS);
		// The root conversation exists from the first open on: the transcript and the reporter follow it while it is
		// main.
		await durable.root(context);
		return { durable, parts, applied, settings, cancel };
	} catch (error) {
		await close();
		throw error;
	}
}
