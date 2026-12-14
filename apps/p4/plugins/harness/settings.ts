// The session's settings in Durable (target §9; the sessions plugin publishes the server's agent row as
// `SessionSettings`): the row is the desired state, each conversation's agent in Durable the applied one, and the
// follower makes the one match the other with `configure`, which Durable applies from the next request, also in a run
// under way. A new top-level conversation is made with the session's model as it is then (Durable's
// `conversationCreated`, every creation path); a task-owned one keeps the copy of its owner's agent Durable made, a
// fork its parent's. The session's model and location are the main conversation's (the settings' `main`: the agent
// thing names it), read where they are used. Each follow reconciles against what Durable holds, not against an earlier row: in one commit it
// reads each conversation's agent, works out what the current row and models want (an offered own model, an own
// compaction or its explicit clear; a main conversation without a model, the session's) and configures that, Durable recording
// nothing for a value it holds already. A model is written only once the composed models have it: Durable doesn't wait
// for a model it doesn't know, it ends the run `no_model` (its inputs `unanswered`); until then the conversation keeps
// the model it has, and the next follow on new models looks again; only the model a new conversation (not the root)
// was made with waits in memory. The commit ends by checking that the settings and models it started from are still
// the latest, so a superseded follow writes nothing and the next one starts from Durable's state. The harness's
// readiness waits until a follow committed with the current pair (`applied`), so a submit runs on them. Submits and
// resumes configure nothing. A conversation works at its own location, else its owner conversation's, else the
// session's, as it is when one of its runs starts: a run's first call for its environment pins the location for the
// rest of that run (`runLocation`; in memory, by the run's first entry, until the run ends: one `pi.live` observer per
// running conversation), so a move applies from the next run (a subagent following its owner takes the owner's at its
// own next run). A worker restart mid-run takes the location as it is then for the rest of that run (accepted: rare).
// The pins are published at each change (`pinsChanged`): with the settings they make where each conversation works
// (`locationsOf`, the harness's `locations`).

import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/p4/v1";
import {
	type AgentChange,
	AgentDoc,
	type ConversationId,
	type ConversationRecord,
	configure,
	type EntryId,
	type Extension,
	type Harness,
	LiveDoc,
	type Models,
	ROOT_CONVERSATION_ID,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import type { Registry, RegistrySnapshot } from "@earendil-works/pi-durable";
import { type ConversationKey, conversationId, conversationKey, type Location, type ModelChoice } from "./contract.ts";
import type { KnownSettings, SessionSettings } from "./contract.worker.ts";
import { isReplyExtension, replyExtension } from "./reply.ts";
import { allowedTools } from "./tool-allowlist.ts";
import { Completion } from "./waits.ts";

/**
 * What the settings need of the harness: the current settings, the models (what they offer), the tools installed now
 * (a subagent's allowlist is made of them) with code mode's extension, Durable once open.
 */
export type SettingsSources = {
	readonly settings: () => KnownSettings | undefined | null;
	readonly models: () => Models;
	readonly installed: () => RegistrySnapshot;
	readonly codemode: () => Extension;
	/** Durable's registry, where the one-shot subagents' reply extensions are installed (`reply.ts`). */
	readonly registry: Registry;
	readonly durable: () => Harness;
	/** Each change of the runs' pinned locations, by conversation (`null`: a run working nowhere). */
	readonly pinsChanged: (pins: Pins) => void;
};

/** The runs' pinned locations, by conversation key (`null`: a run working nowhere); JSON, as a watchable's value. */
export type Pins = Readonly<Record<ConversationKey, Location | null>>;

/** Where each conversation works now, by conversation key (the harness's `locations`); JSON, as a watchable's value. */
export type Locations = Readonly<Record<ConversationKey, Location>>;

/** A run's pinned location: the run (its first entry), the location, and how to stop watching for the run's end. */
type Pin = { readonly run: EntryId; readonly location: Location | undefined; detach?: () => void };

/** One conversation's own choices, as the settings give them. */
type Own = NonNullable<ReturnType<KnownSettings["conversations"]["get"]>>;

/** The settings, the models and the installed tools one follow reconciles from. */
type Pair = {
	readonly settings: KnownSettings | null;
	readonly models: Models;
	readonly installed: RegistrySnapshot;
};

/**
 * Thrown at the end of a follow's commit whose settings or models are no longer the latest, so Durable discards the
 * writes it staged (a commit that returns publishes them); the follow catches it as superseded.
 */
const SUPERSEDED = new Error("superseded: the settings or the models changed during the follow");

/** No conversation entries (no settings, or none given). */
const NO_ENTRIES: KnownSettings["conversations"] = new Map();

/** The session's settings as its conversations use them. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/**
	 * The models new top-level conversations were made with while the models didn't have them, by conversation (in
	 * memory only: nothing in Durable or the row says what such a conversation waits for).
	 */
	readonly #waiting = new Map<ConversationId, ModelChoice>();
	/**
	 * The location each conversation's run under way works at, by the run's first entry (`pi.live`'s `run.first`):
	 * pinned at the run's first call for its environment, dropped when the run ends (its `pi.live` names no run or
	 * another) or Durable closes.
	 */
	readonly #pinned = new Map<ConversationId, Pin>();
	/** The settings and models of the last follow that committed with them still the latest (`undefined`: none yet). */
	#done: Pair | undefined;
	/** Completes when the follow under way or next ends (a new one per follow). */
	#round = new Completion();
	/** The reply extensions installed, by conversation. */
	readonly #replies = new Map<ConversationKey, Extension>();
	/** Whether the follower installs or uninstalls reply extensions now (registry changes of its own: `installing`). */
	#installing = false;
	/** The conversations' entries the reply extensions were last installed from. */
	#repliesFrom: KnownSettings["conversations"] | undefined;
	/** The base selection last made, and the registry state it was made from. */
	#selected: { readonly installed: RegistrySnapshot; readonly extensions: readonly Extension[] } | undefined;

	/** The settings of `sources`. */
	constructor(sources: SettingsSources) {
		this.#sources = sources;
	}

	/**
	 * Durable's `conversationCreated`: a new top-level conversation (no owner, not a fork) gets the session's model as
	 * the settings give it now (none while they are not known; waiting, if the models don't have it yet); a subagent
	 * keeps the copy of its owner's agent Durable made, a fork its parent's.
	 */
	created = async (tx: Tx, record: ConversationRecord): Promise<void> => {
		if (record.owner !== undefined || record.parent !== undefined) return;
		const settings = this.#sources.settings();
		const model = settings?.model;
		if (settings === undefined || settings === null || model === undefined || model === null) return;
		// A creation that rolls back leaves a choice for no conversation, dropped by the follow that finds its model. The
		// main conversation waits for nothing of its own: while it has no model, each follow gives it the session's model
		// as it is then.
		if (this.#offered(model, this.#sources.models())) await configure(tx, record.id, changeOf(model));
		else if (record.id !== conversationId(settings.main)) this.#waiting.set(record.id, model);
	};

	/**
	 * Makes Durable's agents match the current settings and models (the harness calls it on each change of either, one
	 * call at a time), in one commit: each entry's own model if the models have it and its compaction (an object set,
	 * an explicit `null` cleared, an absent one left: a fork's or a subagent's may be inherited; a model none or absent
	 * leaves the agent's); the session's model into the main conversation (the settings') when it has neither its own
	 * nor any; each waiting model a new
	 * conversation was made with, once offered, into one that still has none (`#reconcile`). The commit ends by checking
	 * that the settings and models are still the ones the call started from; else Durable discards what it staged and
	 * the call ends unfinished (the change makes the next call). The entries are skipped when they and the models are
	 * those of the last finished call, which made Durable match them.
	 */
	async follow(context: Context): Promise<void> {
		const settings = this.#sources.settings();
		if (settings === undefined) return;
		// The reply extensions the settings ask for are installed first, so the commit can select them.
		this.#installReplies(settings);
		const from: Pair = { settings, models: this.#sources.models(), installed: this.#sources.installed() };
		const conversations = settings?.conversations ?? NO_ENTRIES;
		const done = this.#done;
		const entries =
			done !== undefined &&
			conversations === (done.settings?.conversations ?? NO_ENTRIES) &&
			from.models === done.models &&
			(from.installed === done.installed || !this.allowlists())
				? NO_ENTRIES
				: conversations;
		const waiting = [...this.#waiting];
		try {
			await this.#sources.durable().commit((tx) => this.#reconcile(tx, from, entries, waiting), context);
		} catch (error) {
			// Superseded: nothing written, and the change made the next follow.
			if (error === SUPERSEDED) return;
			throw error;
		}
		// A waiting model is done with once written (or its conversation gone, or its agent given one), or once the
		// conversation has an own model.
		for (const [id, choice] of waiting)
			if (ownChoice(conversations, id) !== undefined || this.#offered(choice, from.models)) this.#waiting.delete(id);
		this.#done = from;
		const round = this.#round;
		this.#round = new Completion();
		round.complete();
	}

	/**
	 * A follow's commit in `tx`: reads what each conversation wants of `from` (its `entries`, the root, the `waiting`
	 * models new conversations were made with, the main conversation) and what its agent holds, stages the changes,
	 * then throws `SUPERSEDED`
	 * if `from` is no longer the latest.
	 */
	async #reconcile(
		tx: Tx,
		from: Pair,
		entries: KnownSettings["conversations"],
		waiting: readonly (readonly [ConversationId, ModelChoice])[],
	): Promise<void> {
		const conversations = from.settings?.conversations ?? NO_ENTRIES;
		const changes: (readonly [ConversationId, AgentChange])[] = [];
		for (const [key, own] of entries) {
			const id = conversationId(key);
			// A subagent's model cleared (`null`): it inherits its owner's again, as at its spawn.
			const inherited = own.model === null ? await ownerModel(tx, id) : undefined;
			const change = this.#wanted(key, own, from, inherited);
			// A conversation gone (a creation rolled back) takes nothing.
			if (change !== undefined && (await tx.conversation(id)) !== undefined) changes.push([id, change]);
		}
		const model = from.settings?.model ?? undefined;
		// The session's model goes into the main conversation: only with settings (`model` is theirs).
		const main = from.settings === null ? undefined : conversationId(from.settings.main);
		if (
			main !== undefined &&
			model !== undefined &&
			ownChoice(conversations, main) === undefined &&
			this.#offered(model, from.models) &&
			(await withoutModel(tx, main))
		)
			changes.push([main, changeOf(model)]);
		for (const [id, choice] of waiting)
			if (
				ownChoice(conversations, id) === undefined &&
				this.#offered(choice, from.models) &&
				(await withoutModel(tx, id))
			)
				changes.push([id, changeOf(choice)]);
		for (const [id, change] of changes) await configure(tx, id, change);
		// The last step, once every write is staged: nothing that changed while it read, queued or staged lets an older
		// pair through (a commit that returns publishes what it staged; one that throws, nothing).
		if (this.#sources.settings() !== from.settings || this.#sources.models() !== from.models) throw SUPERSEDED;
	}

	/**
	 * Resolves once a follow committed with the current settings and models still the latest (known settings:
	 * `undefined` waits, `null` doesn't), so Durable matches them (a model a new conversation waits for since is one
	 * they don't have); rejects when `context` is cancelled (the caller leaves the wait). For the harness's readiness
	 * (each resume and submit): two identity checks, nothing looked up.
	 */
	async applied(context: Context): Promise<void> {
		while (!this.#upToDate()) await this.#round.wait(context);
	}

	/**
	 * Where `conversation`'s run under way works, for Durable's `env` (each tool call, each request's sections): the
	 * location pinned at the run's first call, else (that first call) the one it wants now, pinned; a call outside a
	 * run, or of a run Durable recorded no first entry for, gets the one it wants now. `read`: the env call's committed
	 * reads (Durable's `DocumentReader`).
	 */
	runLocation = async (
		conversation: ConversationId,
		read: Pick<Harness, "snapshot">,
		context: Context,
	): Promise<Location | undefined> => {
		const run = (await read.snapshot(LiveDoc, conversation, context))?.run?.first;
		const pinned = this.#pinned.get(conversation);
		if (run !== undefined && pinned?.run === run) return pinned.location;
		const location = await this.location(conversation, context);
		if (run !== undefined) this.#pin(conversation, run, location);
		return location;
	};

	/**
	 * Pins `location` for `conversation`'s run `run` (replacing an earlier run's) until that run ends: its `pi.live`
	 * observed (each advance only records, Durable §9.1; the end is handled after the commit).
	 */
	#pin(conversation: ConversationId, run: EntryId, location: Location | undefined): void {
		this.#pinned.get(conversation)?.detach?.();
		const pin: Pin = { run, location };
		this.#pinned.set(conversation, pin);
		this.#published();
		const ended = () => queueMicrotask(() => this.#unpin(conversation, pin));
		void this.#sources
			.durable()
			.observeDoc(
				LiveDoc,
				conversation,
				{ advance: (call) => void (call.kind === "value" && call.value.run?.first !== run && ended()), end: ended },
				// Durable's close ends it: no caller's context bounds a run.
				BACKGROUND_CONTEXT,
			)
			.then(
				(observed) => {
					if (this.#pinned.get(conversation) !== pin) return observed?.detach();
					pin.detach = observed?.detach;
					// Ended before the observer came: an absent document is no run either.
					if (observed?.value.run?.first !== run) ended();
				},
				// Durable closing: its pins go with it.
				() => ended(),
			);
	}

	/** Drops `pin` (the run it pinned ended), unless another run's replaced it. */
	#unpin(conversation: ConversationId, pin: Pin): void {
		if (this.#pinned.get(conversation) !== pin) return;
		pin.detach?.();
		this.#pinned.delete(conversation);
		this.#published();
	}

	/** Publishes the pins as they are now. */
	#published(): void {
		this.#sources.pinsChanged(
			Object.fromEntries([...this.#pinned].map(([id, { location }]) => [conversationKey(id), location ?? null])),
		);
	}

	/**
	 * Where `conversation` works now: while a run is under way, the location pinned for it (`runLocation`), else the
	 * one it wants (`location`).
	 */
	current = async (conversation: ConversationId, context: Context): Promise<Location | undefined> => {
		const pinned = this.#pinned.get(conversation);
		if (pinned !== undefined) {
			const run = (await this.#sources.durable().snapshot(LiveDoc, conversation, context))?.run?.first;
			if (run === pinned.run) return pinned.location;
		}
		return this.location(conversation, context);
	};

	/**
	 * Where `conversation` wants to work: its own location, else its owner conversation's, else the session's (a
	 * top-level conversation's: the main one's, and a tree's other branches'); `undefined`: nowhere.
	 */
	location = async (conversation: ConversationId, context: Context): Promise<Location | undefined> => {
		const settings = this.#sources.settings();
		const own = settings?.conversations.get(conversationKey(conversation));
		if (own?.location !== undefined) return own.location ?? undefined;
		// The owner read from the conversation's record each time (nothing kept per conversation); Durable's root never has
		// one (whether or not it is main).
		const owner =
			conversation === ROOT_CONVERSATION_ID
				? undefined
				: (await this.#sources.durable().commit((tx) => tx.conversation(conversation), context))?.owner
						?.conversationId;
		if (owner !== undefined) return this.location(owner, context);
		return settings?.location ?? undefined;
	};

	/**
	 * What conversation `key`'s own choices `own` want of its agent with `from`'s models and installed tools: its model
	 * if they have it (with its thinking level; cleared, its owner's agent's model, `inherited`), its compaction if given (`null`: cleared, back to the run settings), its
	 * tools allowlist as Durable's filter if given (`allowedTools`; `null`: cleared), and its extension selection when it
	 * has an allowlist or a reply: its reply extension added, code mode's left out for an empty allowlist; `undefined`:
	 * nothing.
	 */
	#wanted(key: ConversationKey, own: Own, from: Pair, inherited: AgentChange | undefined): AgentChange | undefined {
		const model = own.model ?? undefined;
		const offered = model !== undefined && this.#offered(model, from.models);
		const codemode = this.#sources.codemode();
		const allowed = own.tools === undefined ? undefined : allowedTools(own.tools, from.installed, codemode);
		const reply = this.#replies.get(key);
		if (
			!offered &&
			inherited === undefined &&
			own.compaction === undefined &&
			allowed === undefined &&
			reply === undefined
		)
			return undefined;
		const remove = allowed?.codemode === false ? [codemode] : undefined;
		const add = reply === undefined ? undefined : [reply];
		return {
			...(offered ? changeOf(model) : inherited),
			...(own.compaction === undefined ? {} : { compaction: own.compaction }),
			...(allowed === undefined ? {} : { tools: allowed.tools }),
			...(allowed === undefined && reply === undefined
				? {}
				: { extensions: add === undefined && remove === undefined ? null : { add, remove } }),
		};
	}

	/**
	 * Installs a reply extension for each one-shot subagent (its settings carry a reply schema, `reply.ts`) once, and
	 * uninstalls it once the subagent is archived or gone (a one-shot's schema never changes after its spawn).
	 */
	#installReplies(settings: KnownSettings | null): void {
		const wanted = settings?.conversations ?? NO_ENTRIES;
		// The same entries were installed from already: nothing to walk.
		if (wanted === this.#repliesFrom) return;
		this.#repliesFrom = wanted;
		this.#installing = true;
		try {
			for (const [key, extension] of this.#replies) {
				if (replies(wanted.get(key))) continue;
				this.#sources.registry.uninstall(extension);
				this.#replies.delete(key);
			}
			for (const [key, own] of wanted) {
				if (own.reply === undefined || !replies(own) || this.#replies.has(key)) continue;
				const extension = replyExtension(key, own.reply);
				this.#sources.registry.install(extension);
				this.#replies.set(key, extension);
			}
		} finally {
			this.#installing = false;
		}
	}

	/** Whether the registry changes now because the follower installs reply extensions (the follow under way takes them). */
	installing(): boolean {
		return this.#installing;
	}

	/**
	 * The extensions every conversation selects by default (Durable's base selection): every installed one but the
	 * conversations' own reply extensions, which only their conversation adds. The same array while `installed` is.
	 */
	selection(installed: RegistrySnapshot): readonly Extension[] {
		if (this.#selected?.installed !== installed) {
			const extensions = installed.installed().filter(({ name }) => !isReplyExtension(name));
			this.#selected = { installed, extensions };
		}
		return this.#selected.extensions;
	}

	/**
	 * Whether a conversation has a tools allowlist of its own: then a change of the installed tools makes a follow (its
	 * filter is made of them), else it changes nothing here.
	 */
	allowlists(): boolean {
		for (const own of this.#sources.settings()?.conversations.values() ?? [])
			if (own.tools !== undefined) return true;
		return false;
	}

	/** Whether the last finished follow committed with the current settings and models. */
	#upToDate(): boolean {
		const done = this.#done;
		return done !== undefined && this.#sources.settings() === done.settings && this.#sources.models() === done.models;
	}

	/** Whether `models` have `choice`'s model (its provider registered under the model provider's id). */
	#offered(choice: ModelChoice, models: Models): boolean {
		return models.getModel(choice.provider, choice.model) !== undefined;
	}
}

/**
 * Durable's agent change for `choice`: its model by name (the model provider's id is its provider's) and its thinking
 * level as chosen (pi-ai clamps a level to the model at each request, `streamSimple`).
 */
function changeOf(choice: ModelChoice): AgentChange {
	return { model: { provider: choice.provider, modelId: choice.model }, thinkingLevel: choice.thinking };
}

/** Whether a conversation with choices `own` answers through a reply tool: a one-shot subagent with a schema, not archived. */
function replies(own: Own | undefined): boolean {
	return own?.reply !== undefined && own.archived !== true;
}

/**
 * The model and thinking level of the agent of `conversation`'s owner conversation (a subagent's: the one that spawned
 * it), read in `tx`; `undefined` for a top-level conversation, or an owner with no model.
 */
async function ownerModel(tx: Tx, conversation: ConversationId): Promise<AgentChange | undefined> {
	const owner = (await tx.conversation(conversation))?.owner?.conversationId;
	if (owner === undefined) return undefined;
	const { model, thinkingLevel } = await tx.doc(AgentDoc, owner);
	// Copied out of the document's draft.
	return model === undefined
		? undefined
		: { model: { provider: model.provider, modelId: model.modelId }, thinkingLevel: thinkingLevel ?? null };
}

/** Whether `conversation` exists and its agent has no model (read in `tx`: its record, then its agent's document). */
async function withoutModel(tx: Tx, conversation: ConversationId): Promise<boolean> {
	if ((await tx.conversation(conversation)) === undefined) return false;
	return (await tx.doc(AgentDoc, conversation)).model === undefined;
}

/** `conversation`'s own model choice in `conversations`; `undefined`: none (no entry, or no model in it). */
function ownChoice(
	conversations: KnownSettings["conversations"],
	conversation: ConversationId,
): ModelChoice | undefined {
	return conversations.get(conversationKey(conversation))?.model ?? undefined;
}

/**
 * Where each conversation works now (the harness's `locations`): the main conversation and each conversation
 * with a location of its own as `settings` want it, a running one as `pins` pinned it; a conversation working nowhere
 * is left out.
 */
export function locationsOf(settings: SessionSettings | undefined | null, pins: Pins): Locations {
	const wanted: Record<ConversationKey, Location | null> = {};
	// No settings (not known yet, or no session here, or an end before any were known): nothing is wanted anywhere; a
	// run's pin still says where it works.
	const known = settings === undefined || settings === null || !settings.known ? undefined : settings;
	if (known !== undefined) {
		const mainOwn = known.conversations.get(known.main)?.location;
		wanted[known.main] = mainOwn === undefined ? known.location : mainOwn;
	}
	const own = known?.conversations ?? NO_ENTRIES;
	for (const [key, choices] of own) if (choices.location !== undefined) wanted[key] = choices.location;
	Object.assign(wanted, pins);
	const located: Record<ConversationKey, Location> = {};
	for (const [key, location] of Object.entries(wanted) as [ConversationKey, Location | null][])
		if (location !== null) located[key] = location;
	return located;
}
