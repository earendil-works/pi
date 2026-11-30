// The session's settings in Durable (target §9; the sessions plugin publishes the server's agent row as
// `SessionSettings`): the row is the desired state, each conversation's agent in Durable the applied one, and the
// follower writes the one into the other with `configure`, which Durable applies from the next request, also in a run
// under way. A new top-level conversation is made with the session's model as it is then (Durable's
// `conversationCreated`, every creation path); a task-owned one keeps the copy of its owner's agent Durable made, a
// fork its parent's. A conversation's own model and compaction are written when they change; a change of the session's
// model reaches the conversations made after it, and a root that has no model yet (made at open, before the settings).
// A model is written only once the composed models have it: Durable doesn't wait for a model it doesn't know, it ends
// the run `no_model` (its inputs `unanswered`); until then the conversation keeps the model it has, the choice waiting
// in memory for the next change of the models (nothing stored). Each follow reads the settings and the models once
// and writes only while that pair is still the latest: a change of either stops it before its next write, and the
// follow the change makes reconciles from the new pair. The harness's readiness waits until the follower has
// reconciled the current pair (`applied`), so a submit runs on them. Submits and resumes configure nothing. A
// conversation works at its own location, else its owner conversation's, else the session's.

import { type Context, conversationId, conversationKey, type ModelChoice } from "@earendil-works/p4/v1";
import {
	type AgentChange,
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

/** The model choices a follow asks for, by conversation (`undefined`: a waiting one dropped). */
type Asked = Map<ConversationId, ModelChoice | undefined>;

/** No conversation entries (no settings, or none given). */
const NO_ENTRIES: SessionSettings["conversations"] = new Map();

/** The session's settings as its conversations use them. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/** The model choices waiting for the composed models to have them, by conversation (in memory only). */
	readonly #waiting = new Map<ConversationId, ModelChoice>();
	/** The settings whose changes the follower took in last (`undefined`: none yet; `null`: none given). */
	#seen: SessionSettings | null | undefined;
	/** The models of the last follow that ended reconciled (`undefined`: none yet). */
	#reconciled: Models | undefined;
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
		// A creation that rolls back leaves a choice for no conversation, dropped by the follow that finds its model.
		if (this.#offered(model, this.#sources.models())) await configure(tx, record.id, changeOf(model));
		else this.#waiting.set(record.id, model);
	};

	/**
	 * Writes into Durable what changed since the last call (the harness calls it on each change of the settings or of
	 * the models, one call at a time): each conversation's own model and compaction that changed (a compaction removed
	 * returns it to the run settings; a model removed leaves the agent's), the session's model into a root that has no
	 * model when that changes, and every waiting model choice the models have. It reconciles from the settings and the
	 * models as they are at its start and writes only while they are still the latest; once either changed it stops
	 * before its next write, unreconciled, and the call the change makes takes over: the model choices it asked for are
	 * kept only once its compactions are written, so a stopped call leaves the next one the whole difference.
	 */
	async follow(context: Context): Promise<void> {
		const settings = this.#sources.settings();
		if (settings === undefined) return;
		const from: Pair = { settings, models: this.#sources.models() };
		const durable = this.#sources.durable();
		const conversations = settings?.conversations ?? NO_ENTRIES;
		const model = settings?.model ?? null;
		const before = this.#seen?.conversations;
		const asked: Asked = new Map();
		if (conversations !== (before ?? NO_ENTRIES)) {
			for (const [key, own] of conversations)
				if (!(await this.#own(conversationId(key), own, before?.get(key), asked, from, context))) return;
			// An entry gone takes its own model choice with it, not one the conversation was made with.
			for (const [key, gone] of before ?? NO_ENTRIES)
				if (!conversations.has(key) && (gone.model ?? undefined) !== undefined)
					asked.set(conversationId(key), undefined);
		}
		if (model !== null && !sameChoice(model, this.#seen?.model ?? undefined)) {
			const root = await durable.root(context);
			const own = ownChoice(conversations, ROOT_CONVERSATION_ID);
			if (own === undefined && (await root.agent(context)).model === undefined) asked.set(root.id, model);
		}
		for (const [id, choice] of asked) {
			if (choice === undefined) this.#waiting.delete(id);
			else this.#waiting.set(id, choice);
		}
		this.#seen = settings;
		for (const [id, choice] of [...this.#waiting]) {
			if (!this.#offered(choice, from.models)) continue;
			if (!(await this.#write(id, changeOf(choice), from, context))) return;
			this.#waiting.delete(id);
		}
		this.#reconciled = from.models;
		const round = this.#round;
		this.#round = new Completion();
		round.complete();
	}

	/**
	 * Resolves once the follower has reconciled the current settings and models: its last follow ended reconciled with
	 * these settings (known: `undefined` waits, `null` doesn't) and these models, so every waiting choice is one they
	 * don't have; rejects when `context` is cancelled (the caller leaves the wait). For the harness's readiness (each
	 * resume and submit): two identity checks, nothing looked up.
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
	 * Follows `conversation`'s own choices `own` against what was followed before (`before`; `undefined`: none, as at a
	 * worker's first follow), into `asked` for its model and into Durable for its compaction: a changed model waits to be
	 * written once offered; a model removed (`null` or absent) leaves the agent's and drops the waiting choice, while an
	 * entry that never had one (a location only) leaves a waiting one alone (the model the conversation was made with).
	 * A compaction changed is written; removed (`null` or absent), it is written `null`, back to the run settings; an
	 * explicit `null` where the field was absent (no entry before, or one without it) is written too, so a clear reaches
	 * a fork's or a subagent's inherited compaction, which an absent field leaves. False: `from` is no longer the latest.
	 */
	async #own(
		conversation: ConversationId,
		own: Own,
		before: Own | undefined,
		asked: Asked,
		from: Pair,
		context: Context,
	): Promise<boolean> {
		if (own === before) return true;
		const model = own.model ?? undefined;
		const had = before?.model ?? undefined;
		if (model === undefined) {
			if (had !== undefined) asked.set(conversation, undefined);
		} else if (!sameChoice(model, had)) asked.set(conversation, model);
		const compaction = own.compaction ?? null;
		// An entry keeps its compaction object while it is unchanged.
		const changed =
			compaction !== (before?.compaction ?? null) || (own.compaction === null && before?.compaction === undefined);
		return !changed || (await this.#write(conversation, { compaction }, from, context));
	}

	/**
	 * Writes `change` into `conversation`'s agent if `from` is still the latest pair, checked in the commit (so time
	 * queued behind other commits can't let an older pair through); a conversation gone (a creation rolled back) takes
	 * nothing. False: `from` is no longer the latest, nothing written.
	 */
	async #write(conversation: ConversationId, change: AgentChange, from: Pair, context: Context): Promise<boolean> {
		return await this.#sources.durable().commit(async (tx) => {
			const record = await tx.conversation(conversation);
			if (this.#sources.settings() !== from.settings || this.#sources.models() !== from.models) return false;
			if (record !== undefined) await configure(tx, conversation, change);
			return true;
		}, context);
	}

	/**
	 * Whether the last follow ended reconciled with the current settings and models (a choice that waits since, from a
	 * new conversation, is one these models don't have).
	 */
	#upToDate(): boolean {
		const settings = this.#sources.settings();
		return settings !== undefined && settings === this.#seen && this.#sources.models() === this.#reconciled;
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

/** `conversation`'s own model choice in `conversations`; `undefined`: none (no entry, or no model in it). */
function ownChoice(
	conversations: SessionSettings["conversations"],
	conversation: ConversationId,
): ModelChoice | undefined {
	return conversations.get(conversationKey(conversation))?.model ?? undefined;
}

/** Whether two model choices are the same (field by field; `undefined`: none). */
function sameChoice(a: ModelChoice | undefined, b: ModelChoice | undefined): boolean {
	return a?.provider === b?.provider && a?.model === b?.model && a?.thinking === b?.thinking;
}
