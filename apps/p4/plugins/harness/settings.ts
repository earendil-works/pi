// The session's settings in Durable (target §9; the sessions plugin publishes the server's agent row as
// `SessionSettings`): the row is the desired state, each conversation's agent in Durable the applied one, and the
// follower writes the one into the other with `configure`, which Durable applies from the next request, also in a run
// under way. A new top-level conversation is made with the session's model as it is then (Durable's
// `conversationCreated`, every creation path); a task-owned one keeps the copy of its owner's agent Durable made, a fork
// its parent's. A conversation's own model and compaction are written when they change; a change of the session's model
// reaches the conversations made after it, and a root that has no model yet (made at open, before the settings). A model
// is written only once the composed models have it: Durable doesn't wait for a model it doesn't know, it ends the run
// `no_model` (its inputs `unanswered`); until then the conversation keeps the model it has, the choice waiting in memory
// for the next change of the models (nothing stored). The harness's startup waits once until the follower has written
// what the settings and the models allow (`applied`), so a worker's first input runs on them. Submits and resumes
// configure nothing. A conversation works at
// its own location, else its owner conversation's, else the session's.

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

/** What the follower wrote from last: the conversations' own choices and the session's model. */
type Followed = { readonly conversations: SessionSettings["conversations"]; readonly model: ModelChoice | null };

/** No conversation entries (no settings, or none given). */
const NO_ENTRIES: SessionSettings["conversations"] = new Map();

/** The session's settings as its conversations use them. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/** Each conversation's owner conversation, read once from its record (`undefined`: none, a top-level one). */
	readonly #owners = new Map<ConversationId, ConversationId | undefined>();
	/** What the follower wrote from last; `undefined`: no settings followed yet. */
	#followed: Followed | undefined;
	/** The model choices waiting for the composed models to have them, by conversation (in memory only). */
	readonly #waiting = new Map<ConversationId, ModelChoice>();
	/** The settings the last follow wrote from (`undefined`: none yet). */
	#seen: SessionSettings | null | undefined;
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
		// A creation that rolls back leaves a choice for no conversation, dropped by the next follow.
		if (this.#offered(model)) await configure(tx, record.id, changeOf(model));
		else this.#waiting.set(record.id, model);
	};

	/**
	 * Writes into Durable what changed since the last call (the harness calls it on each change of the settings or of
	 * the models, one call at a time): each conversation's own model and compaction that changed (a compaction removed
	 * returns it to the run settings; a model removed leaves the agent's), the session's model into a root that has no
	 * model when that changes, and every waiting model choice the models now have.
	 */
	async follow(context: Context): Promise<void> {
		const settings = this.#sources.settings();
		if (settings === undefined) return;
		const durable = this.#sources.durable();
		const conversations = settings?.conversations ?? NO_ENTRIES;
		const model = settings?.model ?? null;
		const before = this.#followed;
		if (conversations !== (before?.conversations ?? NO_ENTRIES)) {
			for (const [key, own] of conversations)
				await this.#own(conversationId(key), own, before?.conversations.get(key), context);
			for (const key of before?.conversations.keys() ?? [])
				if (!conversations.has(key)) this.#waiting.delete(conversationId(key));
		}
		if (model !== null && !sameChoice(model, before?.model ?? undefined)) {
			const root = await durable.root(context);
			const own = ownChoice(conversations, ROOT_CONVERSATION_ID);
			if (own === undefined && (await root.agent(context)).model === undefined) this.#waiting.set(root.id, model);
		}
		for (const [id, choice] of [...this.#waiting]) {
			if (!this.#offered(choice)) continue;
			// A conversation gone (a creation rolled back) takes nothing.
			await (await durable.conversation(id, context))?.configure(changeOf(choice), context);
			this.#waiting.delete(id);
		}
		this.#followed = { conversations, model };
		this.#seen = settings;
		const round = this.#round;
		this.#round = new Completion();
		round.complete();
	}

	/**
	 * Resolves once the follower has written what the current settings and models allow: it followed these settings
	 * (known: `undefined` waits, `null` doesn't) and no waiting choice is one the models now have; rejects when
	 * `context` is cancelled (the caller leaves the wait). For the harness's one startup wait.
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
		const owner = await this.#ownerOf(conversation, context);
		if (owner !== undefined) return this.location(owner, context);
		return settings?.location ?? undefined;
	};

	/**
	 * Follows `conversation`'s own choices `own` against what was followed before (`before`): a changed compaction is
	 * written at once (removed: `null`, back to the run settings); a changed model waits to be written once offered; a
	 * model removed (`null` or absent) leaves the agent's and drops a waiting one.
	 */
	async #own(conversation: ConversationId, own: Own, before: Own | undefined, context: Context): Promise<void> {
		if (own === before) return;
		const model = own.model ?? undefined;
		if (model === undefined) this.#waiting.delete(conversation);
		else if (!sameChoice(model, before?.model ?? undefined)) this.#waiting.set(conversation, model);
		const compaction = own.compaction ?? null;
		// An entry keeps its compaction object while it is unchanged.
		if (compaction === (before?.compaction ?? null)) return;
		const handle = await this.#sources.durable().conversation(conversation, context);
		await handle?.configure({ compaction }, context);
	}

	/** Whether the follower followed the current settings and wrote every choice the models have. */
	#upToDate(): boolean {
		const settings = this.#sources.settings();
		if (settings === undefined || settings !== this.#seen) return false;
		for (const choice of this.#waiting.values()) if (this.#offered(choice)) return false;
		return true;
	}

	/** Whether the composed models have `choice`'s model (its provider registered under the model provider's id). */
	#offered(choice: ModelChoice): boolean {
		return this.#sources.models().getModel(choice.provider, choice.model) !== undefined;
	}

	/**
	 * `conversation`'s owner conversation, read once from its record and kept (a conversation's owner never changes).
	 */
	async #ownerOf(conversation: ConversationId, context: Context): Promise<ConversationId | undefined> {
		if (this.#owners.has(conversation)) return this.#owners.get(conversation);
		const record = await this.#sources.durable().commit((tx) => tx.conversation(conversation), context);
		// No record yet: not kept, read again next time.
		if (record !== undefined) this.#owners.set(conversation, record.owner?.conversationId);
		return record?.owner?.conversationId;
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
