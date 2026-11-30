// The session's settings applied to its conversations (target §9; the sessions plugin publishes them as
// `SessionSettings`): a top-level conversation starts on the session's model, a conversation's own choice is followed
// when it changes (never on a submit), and a conversation works at its own location, else its owner conversation's,
// else the session's. A model choice names a login; it becomes Durable's `ModelRef` through the provider that login
// gives, and a conversation whose login gives none yet is configured once it does.

import { type Context, conversationKey, type ModelChoice } from "@earendil-works/p4/v1";
import {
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

/** What the settings need of the harness: the current settings, the models, a login's provider, Durable once open. */
export type SettingsSources = {
	readonly settings: () => SessionSettings | undefined | null;
	readonly models: () => Models;
	readonly providerOf: (login: string) => string | undefined;
	readonly durable: () => Harness;
};

/** The session's settings applied to its conversations. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/** Each conversation's owner conversation, read once from its record (`undefined`: none, a top-level one). */
	readonly #owners = new Map<ConversationId, ConversationId | undefined>();
	/**
	 * Conversations still to configure: their choice, whose login gives no provider yet, or `"default"` for a
	 * top-level conversation that started before the session's settings were known.
	 */
	readonly #pending = new Map<ConversationId, ModelChoice | "default">();
	/** The conversations' entries last applied, by key: an entry of the same object is applied already. */
	#applied: SessionSettings["conversations"] = new Map();

	constructor(sources: SettingsSources) {
		this.#sources = sources;
	}

	/**
	 * Durable's `conversationCreated`: a new top-level conversation (no owner, not a fork) starts on the session's
	 * model; a subagent keeps the copy of its owner's agent Durable made, a fork its parent's.
	 */
	created = async (tx: Tx, record: ConversationRecord): Promise<void> => {
		if (record.owner !== undefined || record.parent !== undefined) return;
		const settings = this.#sources.settings();
		if (settings === undefined) this.#pending.set(record.id, "default");
		if (settings === undefined || settings === null || settings.model === null) return;
		const change = this.#change(settings.model);
		if (change === undefined) this.#pending.set(record.id, settings.model);
		else await configure(tx, record.id, change);
	};

	/**
	 * Applies what changed in the settings: each conversation whose entry is a new object and names a model is
	 * configured to it (`null`: back to none); then the conversations still to configure (a login's provider composed
	 * since, the session's settings known since).
	 */
	async follow(context: Context): Promise<void> {
		const settings = this.#sources.settings();
		const conversations = settings?.conversations ?? new Map();
		const before = this.#applied;
		this.#applied = conversations;
		for (const [key, entry] of conversations) {
			if (before.get(key) === entry || entry.model === undefined) continue;
			await this.#configure(Number(key) as ConversationId, entry.model, context);
		}
		for (const [conversation, pending] of [...this.#pending]) {
			if (pending !== "default") {
				if (this.#change(pending) !== undefined) await this.#configure(conversation, pending, context);
			} else if (settings !== undefined) {
				this.#pending.delete(conversation);
				if (settings !== null && settings.model !== null)
					await this.#configure(conversation, settings.model, context);
			}
		}
	}

	/** Where `conversation` works: its own location, else its owner conversation's, else the session's; `undefined`: nowhere. */
	location = async (conversation: ConversationId, context: Context): Promise<HarnessLocation | undefined> => {
		const settings = this.#sources.settings();
		const own = settings?.conversations.get(conversationKey(conversation));
		if (own?.location !== undefined) return own.location ?? undefined;
		const owner = await this.#ownerOf(conversation, context);
		if (owner !== undefined) return this.location(owner, context);
		return settings?.location ?? undefined;
	};

	/** Configures `conversation` to `model` (`null`: none), or keeps it pending while its login gives no provider. */
	async #configure(conversation: ConversationId, model: ModelChoice | null, context: Context): Promise<void> {
		const change = model === null ? { model: null, thinkingLevel: null } : this.#change(model);
		if (change === undefined) {
			// Only a choice can lack its provider (`null` always configures).
			if (model !== null) this.#pending.set(conversation, model);
			return;
		}
		this.#pending.delete(conversation);
		await this.#sources.durable().commit((tx) => configure(tx, conversation, change), context);
	}

	/** Durable's agent change for `model`: its login's provider and the thinking level the model takes; `undefined`: no provider yet. */
	#change(model: ModelChoice) {
		const provider = this.#sources.providerOf(model.login);
		if (provider === undefined) return undefined;
		const found = this.#sources.models().getModel(provider, model.model);
		const thinkingLevel = found === undefined ? model.thinking : clampThinkingLevel(found, model.thinking);
		return { model: { provider, modelId: model.model }, thinkingLevel };
	}

	/** `conversation`'s owner conversation, read once from its record and kept (a conversation's owner never changes). */
	async #ownerOf(conversation: ConversationId, context: Context): Promise<ConversationId | undefined> {
		if (this.#owners.has(conversation)) return this.#owners.get(conversation);
		const record = await this.#sources.durable().commit((tx) => tx.conversation(conversation), context);
		// No record yet: not kept, read again next time.
		if (record !== undefined) this.#owners.set(conversation, record.owner?.conversationId);
		return record?.owner?.conversationId;
	}
}
