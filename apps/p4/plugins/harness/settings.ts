// The session's settings applied to its conversations (target §9; the sessions plugin publishes them as
// `SessionSettings`): a top-level conversation starts on the session's model, a conversation's own choice is followed
// when it changes (never on a submit), and a conversation works at its own location, else its owner conversation's,
// else the session's. A model choice names a login; it becomes Durable's `ModelRef` through the provider that login
// gives. A start whose model can't be configured yet (the settings not known, the login's provider not composed) is
// stored with the conversation's creation and configured once it can, also after a restart; an own choice waiting for
// its provider is followed again when the models change, and dropped when its entry goes. One drain at a time applies
// what changed, in order; a change during it is taken by its next round.

import { type Context, conversationId, conversationKey, type ModelChoice } from "@earendil-works/p4/v1";
import {
	type AgentChange,
	type ConversationId,
	type ConversationRecord,
	clampThinkingLevel,
	configure,
	defineDoc,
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

/** The top-level conversations whose start model is still to configure, committed with each one's creation. */
const Starts = defineDoc<{ conversations: number[] }>({
	kind: "harness.starts",
	version: 1,
	scope: "session",
	initial: () => ({ conversations: [] }),
	// A few ids at most: each change is stored whole.
	checkpointWhen: () => true,
});

/** No conversation entries (the settings not known, or none given). */
const NO_ENTRIES: SessionSettings["conversations"] = new Map();

/** What a drain applied: the same conversations map, session model and models again change nothing. */
type Seen = {
	readonly conversations: SessionSettings["conversations"];
	readonly model: ModelChoice | null | undefined;
	readonly models: Models;
};

/** The session's settings applied to its conversations. */
export class ConversationSettings {
	readonly #sources: SettingsSources;
	/** The harness's context: the drain's commits run in it, whoever asked for them. */
	readonly #context: Context;
	/** Each conversation's owner conversation, read once from its record (`undefined`: none, a top-level one). */
	readonly #owners = new Map<ConversationId, ConversationId | undefined>();
	/** Conversations whose own choice waits for its login's provider. */
	readonly #waiting = new Set<ConversationId>();
	/** The conversations map whose every entry was configured. */
	#applied: SessionSettings["conversations"] = NO_ENTRIES;
	#seen: Seen | undefined;
	/** Whether a stored start may wait (set at open and by every creation that stores one; cleared by a drain). */
	#starts = true;
	/** The drain under way, and whether another round was asked for during it. */
	#drain: Promise<void> | undefined;
	#again = false;

	/** The settings of `sources`, applied in `context` (the harness's). */
	constructor(sources: SettingsSources, context: Context) {
		this.#sources = sources;
		this.#context = context;
	}

	/**
	 * Durable's `conversationCreated`: a new top-level conversation (no owner, not a fork) starts on the session's
	 * model, or stores its start until the model can be configured; a subagent keeps the copy of its owner's agent
	 * Durable made, a fork its parent's.
	 */
	created = async (tx: Tx, record: ConversationRecord): Promise<void> => {
		if (record.owner !== undefined || record.parent !== undefined) return;
		const settings = this.#sources.settings();
		if (settings === null || settings?.model === null) return;
		const change = settings === undefined ? undefined : this.#change(settings.model);
		if (change !== undefined) return void (await configure(tx, record.id, change));
		(await tx.doc(Starts)).conversations.push(record.id);
		this.#starts = true;
	};

	/**
	 * Applies what changed since the last drain (the settings, the models), joining a drain under way; resolves once a
	 * drain that started after this call ran through, rejects with its failure (what failed is applied again next time).
	 */
	follow(): Promise<void> {
		this.#again = true;
		this.#drain ??= this.#rounds().finally(() => {
			this.#drain = undefined;
		});
		return this.#drain;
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

	/** The drain: rounds while one was asked for during the last. */
	async #rounds(): Promise<void> {
		while (this.#again) {
			this.#again = false;
			await this.#round();
		}
	}

	/** One round: the changed entries, the own choices waiting for a provider, the stored starts. */
	async #round(): Promise<void> {
		const settings = this.#sources.settings();
		const seen: Seen = {
			conversations: settings?.conversations ?? NO_ENTRIES,
			model: settings?.model,
			models: this.#sources.models(),
		};
		const last = this.#seen;
		if (last?.conversations === seen.conversations && last.model === seen.model && last.models === seen.models)
			return;
		const { conversations } = seen;
		if (conversations !== this.#applied) {
			for (const [key, entry] of conversations) {
				if (this.#applied.get(key) === entry || entry.model === undefined) continue;
				await this.#configure(conversationId(key), entry.model);
			}
			this.#applied = conversations;
		}
		for (const conversation of [...this.#waiting]) {
			const model = conversations.get(conversationKey(conversation))?.model;
			// An entry gone or without a model leaves the conversation as it is.
			if (model === undefined) this.#waiting.delete(conversation);
			else if (model === null || this.#change(model) !== undefined) await this.#configure(conversation, model);
		}
		if (settings !== undefined && this.#starts) await this.#start(settings);
		this.#seen = seen;
	}

	/** Configures `conversation` to its own choice `model` (`null`: none), or lets it wait for its login's provider. */
	async #configure(conversation: ConversationId, model: ModelChoice | null): Promise<void> {
		const change = model === null ? { model: null, thinkingLevel: null } : this.#change(model);
		if (change === undefined) {
			this.#waiting.add(conversation);
			return;
		}
		this.#waiting.delete(conversation);
		await this.#sources.durable().commit((tx) => configure(tx, conversation, change), this.#context);
	}

	/**
	 * Configures the stored starts that can be now, in one commit with their removal: to the session's model (`settings`,
	 * known), or to nothing when it chose none or the conversation has its own choice.
	 */
	async #start(settings: SessionSettings | null): Promise<void> {
		const change = settings === null || settings.model === null ? null : this.#change(settings.model);
		const durable = this.#sources.durable();
		const stored = await durable.snapshot(Starts, this.#context);
		const starts = stored?.conversations ?? [];
		if (starts.length === 0 || change === undefined) {
			this.#starts = starts.length > 0;
			return;
		}
		await durable.commit(async (tx) => {
			const doc = await tx.doc(Starts);
			for (const id of doc.conversations as ConversationId[]) {
				const own = settings?.conversations.get(conversationKey(id))?.model !== undefined;
				if (change !== null && !own) await configure(tx, id, change);
			}
			doc.conversations = [];
		}, this.#context);
		this.#starts = false;
	}

	/**
	 * Durable's agent change for `model`: its login's provider and the thinking level the model takes; `undefined`: no
	 * provider yet.
	 */
	#change(model: ModelChoice): AgentChange | undefined {
		const provider = this.#sources.providerOf(model.login);
		if (provider === undefined) return undefined;
		const found = this.#sources.models().getModel(provider, model.model);
		const thinkingLevel = found === undefined ? model.thinking : clampThinkingLevel(found, model.thinking);
		return { model: { provider, modelId: model.model }, thinkingLevel };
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
