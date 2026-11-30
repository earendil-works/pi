// The session's settings applied to its conversations (target §9; the sessions plugin publishes them as
// `SessionSettings`): a top-level conversation starts on the session's model, a conversation's own choice is followed
// when it changes (never on a submit), and a conversation works at its own location, else its owner conversation's,
// else the session's. A model choice names a login; it becomes Durable's `ModelRef` through the provider that login
// gives. A start whose model can't be configured yet (the settings not known, the login's provider not composed) is
// stored with the conversation's creation, with the model chosen then (unknown only when the settings were), and
// configured once it can, also after a restart; a conversation's own choice supersedes it. An own choice waiting for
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

/**
 * A start to configure: the model the session chose when the conversation was made, or unknown (the settings were not
 * known yet: the session's model once they are).
 */
type Start = { readonly kind: "chosen"; readonly model: ModelChoice } | { readonly kind: "unknown" };

/** The stored starts by conversation key, and how many there are. */
type StoredStarts = { count: number; starts: { [conversation: string]: Start } };

/** The top-level conversations whose start model is still to configure, each committed with its creation. */
const Starts = defineDoc<StoredStarts>({
	kind: "harness.starts",
	version: 1,
	scope: "session",
	initial: () => ({ count: 0, starts: {} }),
	// Each change is one delta; a base once the deltas since the last are as many as the starts it holds: the bases
	// written never outweigh the deltas (constant writes per start, review round 2: whole copies wrote 1+...+n ids), and
	// a replay reads at most twice the value.
	checkpointWhen: (value, _ops, { deltasSinceBase }) => deltasSinceBase >= value.count,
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
	/**
	 * Whether a stored start may wait: set at open and by every creation that stores one, cleared and set again on
	 * Durable's line by the drain's commit that configures them, so a creation committed meanwhile is never missed.
	 */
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
		const stored = await tx.doc(Starts);
		stored.starts[conversationKey(record.id)] =
			settings === undefined ? { kind: "unknown" } : { kind: "chosen", model: settings.model };
		stored.count++;
		this.#starts = true;
	};

	/**
	 * Applies what changed since the last drain (the settings, the models), joining a drain under way; resolves once a
	 * drain that started after this call ran through, rejects with its failure (what failed is applied again next time).
	 */
	follow(): Promise<void> {
		this.#again = true;
		this.#drain ??= this.#rounds();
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

	/**
	 * The drain: rounds while one was asked for during the last. It lets go of `#drain` in the continuation of its last
	 * check, so a follow asked for after that check starts a new drain instead of joining one that is done (it always
	 * awaits a round first, so `follow` has set `#drain` by then).
	 */
	async #rounds(): Promise<void> {
		try {
			while (this.#again) {
				this.#again = false;
				await this.#round();
			}
		} finally {
			this.#drain = undefined;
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

	/**
	 * Configures `conversation` to its own choice `model` (`null`: none), or lets it wait for its login's provider; it
	 * stops waiting only once its commit succeeded (a failed one is retried at the next drain).
	 */
	async #configure(conversation: ConversationId, model: ModelChoice | null): Promise<void> {
		const change = model === null ? { model: null, thinkingLevel: null } : this.#change(model);
		if (change === undefined) {
			this.#waiting.add(conversation);
			return;
		}
		await this.#sources.durable().commit((tx) => configure(tx, conversation, change), this.#context);
		this.#waiting.delete(conversation);
	}

	/**
	 * Settles the stored starts in one commit on Durable's line: each whose conversation has its own choice is removed
	 * (that choice supersedes it, whether or not either model's provider exists), each whose model can be configured now
	 * is configured and removed, the others stay; with no session (`null`) every one is removed. A creation committed
	 * before this commit is in the document it reads; one after it sets `#starts` again.
	 */
	async #start(settings: SessionSettings | null): Promise<void> {
		try {
			await this.#sources.durable().commit(async (tx) => {
				this.#starts = false;
				const stored = await tx.doc(Starts);
				for (const key in stored.starts) {
					// Read from the document's own keys.
					const change = this.#startChange(stored.starts[key]!, key, settings);
					if (change === undefined) continue;
					if (change !== null) await configure(tx, conversationId(key), change);
					delete stored.starts[key];
					stored.count--;
				}
				if (stored.count > 0) this.#starts = true;
			}, this.#context);
		} catch (error) {
			this.#starts = true;
			throw error;
		}
	}

	/**
	 * What a stored `start` of conversation `key` becomes now: the agent change to configure, `null` to remove it
	 * unconfigured (no session, the conversation's own choice, no model chosen), `undefined` to keep it (no provider
	 * yet).
	 */
	#startChange(start: Start, key: string, settings: SessionSettings | null): AgentChange | null | undefined {
		if (settings === null || settings.conversations.get(key)?.model !== undefined) return null;
		const model = start.kind === "chosen" ? start.model : settings.model;
		return model === null ? null : this.#change(model);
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
