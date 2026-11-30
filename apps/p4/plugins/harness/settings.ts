// The session's settings in Durable (target §9; the sessions plugin publishes the server's agent row as
// `SessionSettings`): the row is the desired state, each conversation's agent in Durable the applied one, and the
// follower makes the one match the other with `configure`, which Durable applies from the next request, also in a run
// under way. A new top-level conversation is made with the session's model as it is then (Durable's
// `conversationCreated`, every creation path); a task-owned one keeps the copy of its owner's agent Durable made, a
// fork its parent's. Each follow reconciles against what Durable holds, not against an earlier row: in one commit it
// reads each conversation's agent, works out what the current row and models want (an offered own model, an own
// compaction or its explicit clear; a root without a model, the session's) and configures that, Durable recording
// nothing for a value it holds already. A model is written only once the composed models have it: Durable doesn't wait
// for a model it doesn't know, it ends the run `no_model` (its inputs `unanswered`); until then the conversation keeps
// the model it has, and the next follow on new models looks again; only the model a new conversation (not the root)
// was made with waits in memory. The commit ends by checking that the settings and models it started from are still
// the latest, so a superseded follow writes nothing and the next one starts from Durable's state. The harness's
// readiness waits until a follow committed with the current pair (`applied`), so a submit runs on them. Submits and
// resumes configure nothing. A conversation works at its own location, else its owner conversation's, else the
// session's.

import { type Context, conversationId, conversationKey, type ModelChoice } from "@earendil-works/p4/v1";
import {
	type AgentChange,
	AgentDoc,
	type ConversationId,
	type ConversationRecord,
	configure,
	type Harness,
	type HarnessLocation,
	type Models,
	ROOT_CONVERSATION_ID,
	type SessionSettings,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import { Completion } from "./waits.ts";

/** What the settings need of the harness: the current settings, the models (what they offer), Durable once open. */
export type SettingsSources = {
	readonly settings: () => SessionSettings | undefined | null;
	readonly models: () => Models;
	readonly durable: () => Harness;
};

/** One conversation's own choices, as the settings give them. */
type Own = NonNullable<ReturnType<SessionSettings["conversations"]["get"]>>;

/** The settings and the models one follow reconciles from. */
type Pair = { readonly settings: SessionSettings | null; readonly models: Models };

/**
 * Thrown at the end of a follow's commit whose settings or models are no longer the latest, so Durable discards the
 * writes it staged (a commit that returns publishes them); the follow catches it as superseded.
 */
const SUPERSEDED = new Error("superseded: the settings or the models changed during the follow");

/** No conversation entries (no settings, or none given). */
const NO_ENTRIES: SessionSettings["conversations"] = new Map();

/** The session's settings as its conversations use them. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/**
	 * The models new top-level conversations were made with while the models didn't have them, by conversation (in
	 * memory only: nothing in Durable or the row says what such a conversation waits for).
	 */
	readonly #waiting = new Map<ConversationId, ModelChoice>();
	/** The settings and models of the last follow that committed with them still the latest (`undefined`: none yet). */
	#done: Pair | undefined;
	/** Completes when the follow under way or next ends (a new one per follow). */
	#round = new Completion();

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
		const model = this.#sources.settings()?.model;
		if (model === undefined || model === null) return;
		// A creation that rolls back leaves a choice for no conversation, dropped by the follow that finds its model. The
		// root waits for nothing of its own: while it has no model, each follow gives it the session's model as it is then.
		if (this.#offered(model, this.#sources.models())) await configure(tx, record.id, changeOf(model));
		else if (record.id !== ROOT_CONVERSATION_ID) this.#waiting.set(record.id, model);
	};

	/**
	 * Makes Durable's agents match the current settings and models (the harness calls it on each change of either, one
	 * call at a time), in one commit: each entry's own model if the models have it and its compaction (an object set,
	 * an explicit `null` cleared, an absent one left: a fork's or a subagent's may be inherited; a model none or absent
	 * leaves the agent's); the session's model into a root that has neither its own nor any; each waiting model a new
	 * conversation was made with, once offered, into one that still has none (`#reconcile`). The commit ends by checking
	 * that the settings and models are still the ones the call started from; else Durable discards what it staged and
	 * the call ends unfinished (the change makes the next call). The entries are skipped when they and the models are
	 * those of the last finished call, which made Durable match them.
	 */
	async follow(context: Context): Promise<void> {
		const settings = this.#sources.settings();
		if (settings === undefined) return;
		const from: Pair = { settings, models: this.#sources.models() };
		const conversations = settings?.conversations ?? NO_ENTRIES;
		const done = this.#done;
		const entries =
			done !== undefined &&
			conversations === (done.settings?.conversations ?? NO_ENTRIES) &&
			from.models === done.models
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
	 * models new conversations were made with) and what its agent holds, stages the changes, then throws `SUPERSEDED`
	 * if `from` is no longer the latest.
	 */
	async #reconcile(
		tx: Tx,
		from: Pair,
		entries: SessionSettings["conversations"],
		waiting: readonly (readonly [ConversationId, ModelChoice])[],
	): Promise<void> {
		const conversations = from.settings?.conversations ?? NO_ENTRIES;
		const changes: (readonly [ConversationId, AgentChange])[] = [];
		for (const [key, own] of entries) {
			const id = conversationId(key);
			const change = this.#wanted(own, from.models);
			// A conversation gone (a creation rolled back) takes nothing.
			if (change !== undefined && (await tx.conversation(id)) !== undefined) changes.push([id, change]);
		}
		const model = from.settings?.model ?? undefined;
		if (
			model !== undefined &&
			ownChoice(conversations, ROOT_CONVERSATION_ID) === undefined &&
			this.#offered(model, from.models) &&
			(await withoutModel(tx, ROOT_CONVERSATION_ID))
		)
			changes.push([ROOT_CONVERSATION_ID, changeOf(model)]);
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
	 * Where `conversation` works: its own location, else its owner conversation's, else the session's; `undefined`:
	 * nowhere.
	 */
	location = async (conversation: ConversationId, context: Context): Promise<HarnessLocation | undefined> => {
		const settings = this.#sources.settings();
		const own = settings?.conversations.get(conversationKey(conversation));
		if (own?.location !== undefined) return own.location ?? undefined;
		// The owner read from the conversation's record each time (nothing kept per conversation); the root has none.
		const owner =
			conversation === ROOT_CONVERSATION_ID
				? undefined
				: (await this.#sources.durable().commit((tx) => tx.conversation(conversation), context))?.owner
						?.conversationId;
		if (owner !== undefined) return this.location(owner, context);
		return settings?.location ?? undefined;
	};

	/**
	 * What a conversation's own choices `own` want of its agent with `models`: its model if they have it (with its
	 * thinking level), its compaction if given (`null`: cleared, back to the run settings); `undefined`: nothing.
	 */
	#wanted(own: Own, models: Models): AgentChange | undefined {
		const model = own.model ?? undefined;
		const offered = model !== undefined && this.#offered(model, models);
		if (!offered && own.compaction === undefined) return undefined;
		return {
			...(offered ? changeOf(model) : {}),
			...(own.compaction === undefined ? {} : { compaction: own.compaction }),
		};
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

/** Whether `conversation` exists and its agent has no model (read in `tx`: its record, then its agent's document). */
async function withoutModel(tx: Tx, conversation: ConversationId): Promise<boolean> {
	if ((await tx.conversation(conversation)) === undefined) return false;
	return (await tx.doc(AgentDoc, conversation)).model === undefined;
}

/** `conversation`'s own model choice in `conversations`; `undefined`: none (no entry, or no model in it). */
function ownChoice(
	conversations: SessionSettings["conversations"],
	conversation: ConversationId,
): ModelChoice | undefined {
	return conversations.get(conversationKey(conversation))?.model ?? undefined;
}
