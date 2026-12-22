// The session's settings in Durable (target §9): makes each conversation's agent match the `SessionSettings` row.
// The row is the desired state, each conversation's agent in Durable the applied one; `configure` applies from the next
// request, also in a run under way. A new top-level conversation takes the session's model as it is then; a task-owned
// one keeps the copy of its owner's agent Durable made, a fork its parent's. The session's model and location are the
// main conversation's (the settings' `main`).
//
// Each follow reconciles against what Durable holds, not against an earlier row, in one commit; Durable records nothing
// for a value it holds already. A model is written only once the composed models have it: Durable doesn't wait for a
// model it doesn't know, it ends the run `no_model`. Until then the conversation keeps its model and the next follow on
// new models looks again; only a new conversation's (not the root's) model waits in memory. The commit ends by checking
// that its settings and models are still the latest, so a superseded follow writes nothing. Readiness waits until a
// follow committed with the current pair (`applied`), so a submit runs on them; submits and resumes configure nothing.
//
// A conversation works at its own location, else its owner's, else the session's, as the settings are at each call
// for its environment (Durable's `env`: each tool call, each request's sections): a move, by a person or by the agent,
// applies from the next request or tool call, also in a run under way; a call already running keeps the environment
// it got.

import type { Registry, RegistrySnapshot } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	type AgentChange,
	AgentDoc,
	type ConversationId,
	type ConversationRecord,
	configure,
	type Extension,
	type Harness,
	type Models,
	ROOT_CONVERSATION_ID,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type Location,
	type ModelChoice,
	type ToolsAllowlist,
} from "./contract.ts";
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
};

/** Where each conversation works now, by conversation key (the harness's `locations`); JSON, as a watchable's value. */
export type Locations = Readonly<Record<ConversationKey, Location>>;

/** One conversation's own choices, as the settings give them. */
type Own = NonNullable<ReturnType<KnownSettings["conversations"]["get"]>>;

/** The settings, the models and the installed tools one follow reconciles from. */
type Pair = {
	readonly settings: KnownSettings | null;
	readonly models: Models;
	readonly installed: RegistrySnapshot;
};

/**
 * What the last finished follow reconciled from: its settings and models, and its registry state held weakly, compared
 * by identity (a state collected is no longer the registry's); a state kept would keep every extension it had, also
 * those replaced since (a plugin's old code, after an apply of it).
 */
type Done = {
	readonly settings: KnownSettings | null;
	readonly models: Models;
	readonly installed: WeakRef<RegistrySnapshot>;
};

/**
 * Thrown at the end of a follow's commit whose settings or models are no longer the latest, so Durable discards the
 * writes it staged (a commit that returns publishes them); the follow catches it as superseded.
 */
const SUPERSEDED = new Error("superseded: the settings or the models changed during the follow");

/** A registry state's base selections: with code mode, and without. */
type Selections = { readonly on: readonly Extension[]; readonly off: readonly Extension[] };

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
	/** The settings and models of the last follow that committed with them still the latest (`undefined`: none yet). */
	#done: Done | undefined;
	/** Completes when the follow under way or next ends (a new one per follow). */
	#round = new Completion();
	/** The reply extensions installed, by conversation. */
	readonly #replies = new Map<ConversationKey, Extension>();
	/** Whether the follower installs or uninstalls reply extensions now (registry changes of its own: `installing`). */
	#installing = false;
	/** The conversations' entries the reply extensions were last installed from. */
	#repliesFrom: KnownSettings["conversations"] | undefined;
	/**
	 * The base selections made from each registry state, with code mode and without, while that state lives: one kept
	 * past the registry's next state would keep its extensions, also those replaced since (a plugin's old code, after an
	 * apply of it).
	 */
	readonly #selected = new WeakMap<RegistrySnapshot, Selections>();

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
	 * Makes Durable's agents match the current settings and models, in one commit (the harness calls it on each change
	 * of either, one call at a time): each entry's own model if the models have it and its compaction (an object set, an
	 * explicit `null` cleared, an absent one left: a fork's or a subagent's may be inherited; a model none or absent
	 * leaves the agent's); the session's model into the main conversation (the settings') when it has neither its own
	 * nor any; each waiting model a new conversation was made with, once offered, into one that still has none. The
	 * commit ends by checking that the settings and models are still the ones the call started from; else Durable
	 * discards what it staged and the call ends unfinished (the change makes the next call). The entries are skipped
	 * when they and the models are those of the last finished call, which made Durable match them.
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
			(from.installed === done.installed.deref() || !this.allowlists())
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
		this.#done = { settings: from.settings, models: from.models, installed: new WeakRef(from.installed) };
		const round = this.#round;
		this.#round = new Completion();
		round.complete();
	}

	/**
	 * A follow's commit in `tx`: stages what each conversation wants of `from` (its `entries`, the root, the `waiting`
	 * models new conversations were made with, the main conversation) against what its agent holds; once all is staged,
	 * throws `SUPERSEDED` if `from` is no longer the latest.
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
	 * Where `conversation` wants to work: its own location, else its owner conversation's, else the session's (a
	 * top-level conversation's: the main one's, and a tree's other branches'); `undefined`: nowhere.
	 */
	location = async (conversation: ConversationId, context: Context): Promise<Location | undefined> => {
		const settings = this.#sources.settings();
		const own = settings?.conversations.get(conversationKey(conversation));
		if (own?.location !== undefined) return own.location ?? undefined;
		// The owner read from the conversation's record each time (nothing kept per conversation); Durable's root never
		// has one (whether or not it is main).
		const owner =
			conversation === ROOT_CONVERSATION_ID
				? undefined
				: (await this.#sources.durable().commit((tx) => tx.conversation(conversation), context))?.owner
						?.conversationId;
		if (owner !== undefined) return this.location(owner, context);
		return settings?.location ?? undefined;
	};

	/**
	 * What conversation `key`'s own choices `own` want of its agent with `from`'s models and installed tools: its
	 * model if they have it (with its thinking level; cleared, its owner's agent's model, `inherited`), its compaction
	 * if given (`null`: cleared, back to the run settings), a subagent's tools allowlist as Durable's filter
	 * (`allowlistOf`, `allowedTools`: none given, every tool but the main conversation's own), and its extension
	 * selection when it has an allowlist or a reply: its reply extension added, code mode's left out for an empty
	 * allowlist; `undefined`: nothing.
	 */
	#wanted(key: ConversationKey, own: Own, from: Pair, inherited: AgentChange | undefined): AgentChange | undefined {
		const model = own.model ?? undefined;
		const offered = model !== undefined && this.#offered(model, from.models);
		const codemode = this.#sources.codemode();
		const allowlist = allowlistOf(own);
		const allowed = allowlist === undefined ? undefined : allowedTools(allowlist, from.installed, codemode);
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

	/**
	 * Whether the registry changes now because the follower installs reply extensions (the follow under way takes them).
	 */
	installing(): boolean {
		return this.#installing;
	}

	/**
	 * The extensions every conversation selects by default (Durable's base selection): every installed one but the
	 * conversations' own reply extensions, which only their conversation adds, and code mode's while it is off
	 * (`codemode`): then no conversation has it, a subagent whose allowlist names it neither (its edit of the selection
	 * only removes). The same array while `installed` and `codemode` are.
	 */
	selection(installed: RegistrySnapshot, codemode: boolean): readonly Extension[] {
		let selections = this.#selected.get(installed);
		if (selections === undefined) {
			const all = installed.installed().filter(({ name }) => !isReplyExtension(name));
			const name = this.#sources.codemode().name;
			selections = { on: all, off: all.filter((extension) => extension.name !== name) };
			this.#selected.set(installed, selections);
		}
		return codemode ? selections.on : selections.off;
	}

	/**
	 * Whether a conversation has a tools filter (`allowlistOf`: a subagent's, its own or none): then a change of the
	 * installed tools makes a follow (its filter is made of them), else it changes nothing here.
	 */
	allowlists(): boolean {
		for (const own of this.#sources.settings()?.conversations.values() ?? [])
			if (allowlistOf(own) !== undefined) return true;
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
 * Conversation `own`'s tools allowlist as its filter is made of it: its own; a subagent's left out (spawned without
 * one, `name` set) as none, `null` (every tool but the main conversation's own); `undefined` for any other conversation
 * (the main one, a branch): no filter.
 */
function allowlistOf(own: Own): ToolsAllowlist | null | undefined {
	if (own.tools !== undefined) return own.tools;
	return own.name === undefined ? undefined : null;
}

/**
 * Durable's agent change for `choice`: its model by name (the model provider's id is its provider's) and its thinking
 * level as chosen (a held provider clamps it to the model as it sends a request: `held-provider.ts`, the providers
 * plugin's).
 */
function changeOf(choice: ModelChoice): AgentChange {
	return { model: { provider: choice.provider, modelId: choice.model }, thinkingLevel: choice.thinking };
}

/**
 * Whether a conversation with choices `own` answers through a reply tool: a one-shot subagent with a schema, not
 * archived.
 */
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
 * Where each conversation works now (the harness's `locations`): the main conversation and each conversation with a
 * location of its own as `settings` want it; a conversation working nowhere is left out, and none without settings (not
 * known yet, or no session here, or an end before any were known).
 */
export function locationsOf(settings: SessionSettings | undefined | null): Locations {
	const located: Record<ConversationKey, Location> = {};
	if (settings === undefined || settings === null || !settings.known) return located;
	const mainOwn = settings.conversations.get(settings.main)?.location;
	const main = mainOwn === undefined ? settings.location : mainOwn;
	if (main !== null) located[settings.main] = main;
	for (const [key, { location }] of settings.conversations)
		if (location !== undefined && location !== null) located[key] = location;
	return located;
}
