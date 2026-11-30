// The session's settings in Durable (target §9; the sessions plugin publishes the server's agent row as
// `SessionSettings`): a new top-level conversation is made with the session's model as it is then (Durable's
// `conversationCreated`, every creation path); a task-owned one keeps the copy of its owner's agent Durable made, a
// fork its parent's; a change of a conversation's own choice is written into its agent at once (`configure`), which
// Durable applies from the next request, also in a run under way. A change of the session's model reaches the
// conversations made after it (the root, made at open, takes it from the first settings when it has no model yet).
// Nothing of our own is stored, and submits and resumes configure nothing. A conversation works at its own location,
// else its owner conversation's, else the session's. A model choice names a model-provider thing, whose provider is
// registered under its id: its `ModelRef` is `{ provider, modelId }`, written by name also before the provider is there
// (Durable's request then waits `no_model` until a provider gives it).

import { type Context, conversationId, conversationKey, type ModelChoice } from "@earendil-works/p4/v1";
import {
	type AgentChange,
	type ConversationId,
	type ConversationRecord,
	clampThinkingLevel,
	configure,
	type Harness,
	type HarnessLocation,
	type Models,
	type SessionSettings,
	type Tx,
} from "@earendil-works/p4/v1/worker";

/** What the settings need of the harness: the current settings, the models (thinking levels), Durable once open. */
export type SettingsSources = {
	readonly settings: () => SessionSettings | undefined | null;
	readonly models: () => Models;
	readonly durable: () => Harness;
};

/** One conversation's own choices, as the settings give them. */
type Own = NonNullable<ReturnType<SessionSettings["conversations"]["get"]>>;

/** No conversation entries (nothing followed yet). */
const NO_ENTRIES: SessionSettings["conversations"] = new Map();

/** The session's settings as its conversations use them. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/** Each conversation's owner conversation, read once from its record (`undefined`: none, a top-level one). */
	readonly #owners = new Map<ConversationId, ConversationId | undefined>();
	/** The conversations' own choices last written (`follow`); `undefined`: no settings followed yet. */
	#followed: SessionSettings["conversations"] | undefined;

	/** The settings of `sources`. */
	constructor(sources: SettingsSources) {
		this.#sources = sources;
	}

	/**
	 * Durable's `conversationCreated`: a new top-level conversation (no owner, not a fork) gets the session's model as
	 * the settings give it now (none while they are not known); a subagent keeps the copy of its owner's agent Durable
	 * made, a fork its parent's.
	 */
	created = async (tx: Tx, record: ConversationRecord): Promise<void> => {
		if (record.owner !== undefined || record.parent !== undefined) return;
		const model = this.#sources.settings()?.model;
		if (model !== undefined && model !== null) await configure(tx, record.id, this.#change(model));
	};

	/**
	 * Writes into Durable each conversation's own choices that changed since the last call (the harness calls it on each
	 * change of the settings, one at a time): its model and thinking level, its compaction; an entry gone, or a choice
	 * removed from it, leaves the conversation's agent as it is. The same conversations map writes nothing. At the first
	 * settings, a root made before them (at open, with no model) takes the session's model.
	 */
	async follow(context: Context): Promise<void> {
		const settings = this.#sources.settings();
		if (settings === undefined) return;
		const durable = this.#sources.durable();
		if (this.#followed === undefined && settings !== null && settings.model !== null) {
			const root = await durable.root(context);
			if ((await root.agent(context)).model === undefined)
				await root.configure(this.#change(settings.model), context);
		}
		const conversations = settings?.conversations ?? NO_ENTRIES;
		const before = this.#followed ?? NO_ENTRIES;
		if (conversations !== before) {
			for (const [key, own] of conversations) {
				const change = this.#ownChange(own, before.get(key));
				if (change !== undefined)
					await (await durable.conversation(conversationId(key), context))?.configure(change, context);
			}
		}
		this.#followed = conversations;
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
	 * What `own` changes against what was followed before (`before`): its model (with its thinking level) and its
	 * compaction where they differ and are given; `undefined`: nothing to write.
	 */
	#ownChange(own: Own, before: Own | undefined): AgentChange | undefined {
		if (own === before) return undefined;
		const model = own.model ?? undefined;
		const modelChanged = model !== undefined && !sameChoice(model, before?.model ?? undefined);
		const compaction = own.compaction ?? undefined;
		const compactionChanged = compaction !== undefined && compaction !== before?.compaction;
		if (!modelChanged && !compactionChanged) return undefined;
		return { ...(modelChanged ? this.#change(model) : {}), ...(compactionChanged ? { compaction } : {}) };
	}

	/**
	 * Durable's agent change for `model`: the model by name (its model-provider thing's id is its provider's) and its
	 * thinking level, clamped to the model when its provider gives it already, as chosen otherwise.
	 */
	#change(model: ModelChoice): AgentChange {
		const found = this.#sources.models().getModel(model.provider, model.model);
		const thinkingLevel = found === undefined ? model.thinking : clampThinkingLevel(found, model.thinking);
		return { model: { provider: model.provider, modelId: model.model }, thinkingLevel };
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

/** Whether two model choices are the same (field by field; `undefined`: none). */
function sameChoice(a: ModelChoice | undefined, b: ModelChoice | undefined): boolean {
	return a?.provider === b?.provider && a?.model === b?.model && a?.thinking === b?.thinking;
}
