// Which model providers reach agents, on the server (target §14): `SessionModels { workspace, agents }`.
// The caller names the agents (`own`: the session's own, `new`: a new session's), so the server reads no workspace's
// kind and each object holds exactly one view of the agents' answers, one computation for every holder. Answers carry
// the closure of their ticks, so a Use another tick gives counts. The list is complete only once every listed
// provider's rows are in; while not, only providers listed before stay listed, so a provider is never listed before its
// models, and what takes away applies at once. Rows are named by their thing's name, so two logins of one provider are
// told apart. A provider whose kind doesn't implement the version a session's worker holds (`ModelProviderV5`) can't be
// read (`ModelProviderModels` is refused), so it is left out as a failing one: never offered to agents that can't use it.
// One model's definition and the rows filtered by a search go to the server and a session's own worker (of
// its `own` list); the session's own worker also gets the definitions of this plugin's own kinds with their revisions
// (`WorkerDefinitions`), under the same Use rule (`offeredKind`: a listed provider, a model its rows offer now, or an
// image or classifier model its kind's `typed` offers now). Those typed models are read from each listed provider's
// kind at the call (`typed`), never held: only tools ask for them, once per call.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type Host,
	idOf,
	type KindName,
	type NativeWatchable,
	type PiRoamPrincipal,
	PluginError,
	type RefState,
	type Self,
	sessionOf,
	sortedSplices,
	type ThingId,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	callerOfPrincipal,
	givesTo,
	NEW_AGENTS,
	ServerRuntime,
	SessionAccess,
} from "@earendil-works/pi-roam/v1/server";
import { type ModelDefinitionSource, ModelDefinitions } from "./contract.server.ts";
import {
	type ListedProvider,
	type ModelId,
	type ModelInfo,
	ModelProviderV5,
	type ProviderId,
	type ProviderRows,
	SessionModels,
	type TypedModelType,
	type TypedProviderRows,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { ListedOrder, ModelProviderAccount, type ProviderSet, SessionModelSet } from "./own.server.ts";
import { accountTypeOf, ModelProviderModels, NOT_OFFERED, WorkerDefinitions } from "./own.ts";
import { filtered } from "./search.ts";

/** The answers of a caller in a workspace (`givesTo`), by thing: what this file reads of each. */
type Answers = Readonly<
	Record<
		string,
		{
			readonly kind: KindName;
			readonly implements: KindName;
			readonly ticks: readonly string[];
			readonly depth: number;
			readonly name: string;
		}
	>
>;

/** Nothing yet: not complete before the agents' answers are known. */
const EMPTY: ProviderSet = { complete: false, providers: [], rows: [], kinds: {} };

/** Serves the provider sets and `SessionModels` on `host`. */
export function serveSessionModels(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SessionModelSet, ({ workspace, agents }, self) =>
		providerSet(
			self,
			agents === "own"
				? givesTo(self, workspace, { kind: "agent", session: sessionOf(workspace) })
				: givesTo(self, workspace, NEW_AGENTS),
		),
	);
	host.serve(
		SessionModels,
		({ workspace, agents }, _principal, _admitted, self) => {
			const models = self.get(SessionModelSet, { workspace, agents });
			const chosen = models.set;
			const definitions = self.registry(ModelDefinitions);
			return {
				complete: self.derive([chosen], ([set]) => set.complete),
				providers: self.derive([chosen], ([set]) => set.providers),
				// Read whole: a session's providers are few.
				listed: self.list("listed", models.listed).value,
				definition: async ({ provider, model }, ctx) => {
					// Defined by the thing's kind (its kind's entry: a built-in kind's reads its account).
					const kind = await offeredKind(chosen.value, provider, model, sourceOf(definitions.value), ctx);
					const found = await definitions.value.get(kind)?.value.definition(provider, model, ctx);
					if (found === undefined) throw notOffered(provider, model);
					return found;
				},
				list: async ({ query }) => filtered(chosen.value.rows, query),
				typed: async ({ type, query }, ctx) =>
					filtered(await typedRows(chosen.value, type, sourceOf(definitions.value), ctx), query),
			};
		},
		{ admit: admitAgents },
	);
	host.serve(
		WorkerDefinitions,
		({ workspace }, _principal, _admitted, self) => {
			const chosen = self.get(SessionModelSet, { workspace, agents: "own" }).set;
			const definitions = self.registry(ModelDefinitions);
			return {
				definition: async ({ provider, model }, ctx) => {
					const kind = await offeredKind(chosen.value, provider, model, sourceOf(definitions.value), ctx);
					const providerType = accountTypeOf(kind);
					// Another plugin's kind: as its kind defines it, its requests not bound.
					if (providerType === undefined) {
						const found = await definitions.value.get(kind)?.value.definition(provider, model, ctx);
						if (found === undefined) throw notOffered(provider, model);
						return { kind: "plain", definition: found };
					}
					const account = await ctx.get(ModelProviderAccount, { provider, providerType });
					const found = await account.bound({ model }, ctx);
					if (found === null) throw notOffered(provider, model);
					return { kind: "bound", definition: found.definition, revision: found.revision };
				},
			};
		},
		// Admitted as `SessionModels` of the session's own agents is: its worker is granted `definition`.
		{ admit: ({ workspace }, principal, self) => admitAgents({ workspace, agents: "own" }, principal, self) },
	);
}

/** Each kind's `ModelDefinitions` entry, as the registry has it now (`undefined`: none). */
type SourceOf = (kind: KindName) => ModelDefinitionSource | undefined;

/** The entry of each kind in `registry` (see `SourceOf`). */
function sourceOf(registry: ReadonlyMap<KindName, { readonly value: ModelDefinitionSource }>): SourceOf {
	return (kind) => registry.get(kind)?.value;
}

/**
 * The kind of listed provider `provider` of `set` when it offers `model` now (the Use rule of every definition: a
 * provider the agents may Use, a model its rows list now, else an image or classifier model its kind's `typed` lists
 * now, read through `source`); refused `NOT_OFFERED` otherwise. A chat model's: two keyed reads.
 */
export async function offeredKind(
	set: ProviderSet,
	provider: ProviderId,
	model: ModelId,
	source: SourceOf,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<KindName> {
	const offered = offersOf(set).get(provider);
	const kind = Object.hasOwn(set.kinds, provider) ? set.kinds[provider] : undefined;
	if (offered === undefined || kind === undefined) throw notOffered(provider, model);
	if (offered.has(model)) return kind;
	const typed = (await source(kind)?.typed?.(provider, ctx)) ?? [];
	if (typed.some((info) => info.model === model)) return kind;
	throw notOffered(provider, model);
}

/**
 * The image or classifier models of type `type` of `set`'s listed providers, in their order, named as their rows are
 * (a provider with none left out), each read from its kind through `source` at once.
 */
async function typedRows(
	set: ProviderSet,
	type: TypedModelType,
	source: SourceOf,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<TypedProviderRows[]> {
	const read = await Promise.all(
		set.rows.map(async ({ provider, name, providerName }) => {
			const kind = set.kinds[provider];
			const typed = kind === undefined ? undefined : await source(kind)?.typed?.(provider, ctx);
			const models = (typed ?? []).filter((info) => info.type === type);
			return { provider, name, providerName, models };
		}),
	);
	return read.filter(({ models }) => models.length > 0);
}

/** Each provider set's offers by provider (each listed provider's model ids), made once per set value. */
const OFFERS = new WeakMap<ProviderSet, ReadonlyMap<string, ReadonlySet<string>>>();

/** `set`'s offers (see `OFFERS`). */
function offersOf(set: ProviderSet): ReadonlyMap<string, ReadonlySet<string>> {
	let made = OFFERS.get(set);
	if (made === undefined) {
		made = new Map(set.rows.map((row) => [row.provider, new Set(row.models.map((info) => info.model))]));
		OFFERS.set(set, made);
	}
	return made;
}

/**
 * The refusal of a model a provider does not offer (or a provider not listed): a code of its own, so the worker tells
 * it from a failure to answer (a link down, a reload), which it tries again.
 */
function notOffered(provider: ProviderId, model: ModelId) {
	return new PluginError(NOT_OFFERED, `providers: ${provider} offers no model ${model} here`, {
		message: messages.message("notOffered"),
	});
}

/**
 * A provider set's members over `answers` (the agents' answers in a workspace): it holds what they give through a
 * `ProviderHolding`, as the server, for as long as the object lives.
 */
function providerSet(self: Self<PiRoamPrincipal>, answers: Watchable<Answers>) {
	const runtime = self.registry(ServerRuntime);
	const published = self.writable<ProviderSet>(EMPTY);
	const holding = self.open(
		async (context) => new ProviderHolding(runtime.value.host, published, context),
		(open) => open.release(),
	);
	self.on(answers, ({ value }) => holding.value.sync(value));
	// A writable is no member: the member follows it.
	return {
		set: self.derive([published], ([now]) => now),
		// Attached only while a list reads it: the listed providers, then the splices of each change (an unchanged
		// provider's row kept: a set republished for a model change sends none of it).
		listed: self.ordered(async (observer, ctx) => {
			const watch = await published.watch(ctx);
			let shown = listedOf(watch.value);
			watch.start(async (call, context) => {
				if (call.kind === "failed") return observer.advance(call, context);
				const next = listedOf(call.value);
				const ops = sortedSplices(shown, next, ListedOrder);
				shown = next;
				if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, context);
			});
			return { value: shown, detach: () => void watch.stop() };
		}),
	};
}

/** `set`'s listed providers with their names and places. */
function listedOf(set: ProviderSet): ListedProvider[] {
	return set.rows.map(({ provider, name }, at) => ({ provider, name, at }));
}

/** One listed provider's object, as held: its reference, and its name and rows once they arrived. */
type Held = {
	readonly ref: { release(): void };
	name: string | undefined;
	models: readonly ModelInfo[] | undefined;
	/** Its rows as last published (kept while its name and models are the same objects). */
	rows: ProviderRows | undefined;
	/**
	 * What of it fails now: its name or its rows (each until its next value), or its object (it can't be made: its
	 * thing's object fails; until it is live again). While any does, it is left out, the list not waiting for it.
	 */
	readonly failing: { name: boolean; models: boolean; state: boolean };
};

/**
 * The model providers that reach some agents, held as the server: it follows their answers (`sync`) and publishes the
 * list whenever a held value or the set changes; never a provider before its rows.
 */
class ProviderHolding {
	readonly #host: Host<PiRoamPrincipal>;
	readonly #out: Writable<ProviderSet>;
	readonly #context: Context;
	/** The providers the agents may Use, nearest last, and each one's kind. */
	#providers: readonly ProviderId[] = [];
	#kinds: Record<string, KindName> = {};
	/** Each provider's thing's name, as the answers carry it (`""`: none). */
	#names: Record<string, string> = {};
	#synced = false;
	readonly #held = new Map<ProviderId, Held>();
	#ended = false;

	constructor(host: Host<PiRoamPrincipal>, out: Writable<ProviderSet>, context: Context) {
		this.#host = host;
		this.#out = out;
		this.#context = context;
	}

	/** Holds what `answers` give: the model providers with Use, nearest last (the farthest first, ties by id). */
	sync(answers: Answers): void {
		if (this.#ended) return;
		this.#synced = true;
		this.#providers = Object.entries(answers)
			.filter(([, answer]) => answer.ticks.includes("use"))
			.sort(([a, one], [b, other]) => other.depth - one.depth || (a < b ? -1 : a > b ? 1 : 0))
			.flatMap(([thing, { kind, implements: face }]) => {
				// The answers are keyed by thing id: `Object.entries` gives the key as text.
				const provider = idOf(ModelProviderV5, { thing: thing as ThingId, kind, implements: face });
				return provider === undefined ? [] : [provider];
			});
		this.#kinds = Object.fromEntries(this.#providers.map((provider) => [provider, answers[provider]!.kind]));
		this.#names = Object.fromEntries(this.#providers.map((provider) => [provider, answers[provider]!.name]));
		const wanted = new Set(this.#providers);
		for (const [thing, held] of this.#held) {
			if (wanted.has(thing)) continue;
			held.ref.release();
			this.#held.delete(thing);
		}
		for (const thing of this.#providers) if (!this.#held.has(thing)) this.#held.set(thing, this.#hold(thing));
		this.#publish();
	}

	/** Releases every reference: nothing is published after. */
	release(): void {
		this.#ended = true;
		for (const { ref } of this.#held.values()) ref.release();
		this.#held.clear();
	}

	/** Holds `provider`'s `ModelProviderModels` and follows its name and rows. */
	#hold(provider: ProviderId): Held {
		const ref = this.#host.hold(ModelProviderModels, { provider }, this.#context);
		const held: Held = {
			ref,
			name: undefined,
			models: undefined,
			rows: undefined,
			failing: { name: false, models: false, state: false },
		};
		this.#follow(held, "name", ref.providerName, (name) => {
			held.name = name;
		});
		// `models` is computed and sent only while followed: this follow is what keeps it.
		this.#follow(held, "models", ref.models, (models) => {
			held.models = models.rows;
		});
		this.#followState(held, ref.state);
		return held;
	}

	/**
	 * Marks `held`'s object failing while its reference's state is failed (it can't be made: its thing's object fails;
	 * Chord tries it again on its own), until it is live again, so the list is published without it rather than waiting
	 * for it for good. Its members alone can't tell: a member with no first value is waited for through failures
	 * (Chord's watch rule).
	 */
	#followState(held: Held, state: NativeWatchable<RefState>): void {
		const seen = (now: RefState) => {
			// A retry under way (`loading`) changes nothing: the provider stays out until its object is live.
			if (this.#ended || now.kind === "loading") return;
			held.failing.state = now.kind === "failed";
			this.#publish();
		};
		state.watch(this.#context).then(
			(watch) => {
				// A watch made as the holding ended is stopped already.
				if (this.#ended) return;
				seen(watch.value);
				watch.start(async (call) => {
					if (call.kind === "value") seen(call.value);
				});
			},
			// The holding ended (its context aborted): nothing is published after.
			() => {},
		);
	}

	/**
	 * Follows `held`'s member `which` (`member`), telling each value to `seen` and publishing, until the holding ends or
	 * the reference goes. A failure after a value (its object refused, ended or failed: its thing gone) marks that
	 * member failing, so the list is published without the provider rather than with stale rows or waiting for it for
	 * good; the member's next value takes it back. A failure before a first value never reaches here (the watch waits
	 * through it): `#followState` sees an object that can't be made.
	 */
	#follow<V>(held: Held, which: "name" | "models", member: Watchable<V>, seen: (value: V) => void): void {
		const take = (value: V) => {
			if (this.#ended) return;
			held.failing[which] = false;
			seen(value);
			this.#publish();
		};
		const fail = () => {
			if (this.#ended) return;
			held.failing[which] = true;
			this.#publish();
		};
		member.watch(this.#context).then((watch) => {
			// A watch made as the holding ended is stopped already.
			if (this.#ended) return;
			take(watch.value);
			watch.start(async (call) => {
				if (call.kind === "value") take(call.value);
				else fail();
			});
		}, fail);
	}

	#publish(): void {
		if (this.#ended) return;
		const before = this.#out.value;
		// A provider that fails is left out, as one not given: never waited for.
		const pending = !this.#synced || this.#providers.some((thing) => !this.#ready(thing) && !this.#failing(thing));
		// While pending, only the providers listed before that are still given and have their rows.
		const listed = pending ? new Set(before.providers) : undefined;
		const providers: ProviderId[] = [];
		const rows: ProviderRows[] = [];
		for (const thing of this.#providers) {
			if ((listed !== undefined && !listed.has(thing)) || !this.#ready(thing)) continue;
			providers.push(thing);
			rows.push(this.#rowsOf(thing));
		}
		const same = before.complete === !pending && sameList(before.providers, providers) && sameList(before.rows, rows);
		if (!same) this.#out.set({ complete: !pending, providers, rows, kinds: this.#kinds });
	}

	/** Whether `thing`'s name and rows arrived and nothing of it fails now. */
	#ready(thing: ProviderId): boolean {
		const held = this.#held.get(thing);
		return held?.name !== undefined && held.models !== undefined && !this.#failing(thing);
	}

	/** Whether something of `thing` (its name, its rows, its object) fails now. */
	#failing(thing: ProviderId): boolean {
		const failing = this.#held.get(thing)?.failing;
		return failing !== undefined && (failing.name || failing.models || failing.state);
	}

	/**
	 * `thing`'s rows (it is ready), named by its thing's name (its provider's for a thing with none): the ones made
	 * before while the names and models are the same.
	 */
	#rowsOf(thing: ProviderId): ProviderRows {
		// Only called for a ready thing.
		const held = this.#held.get(thing)!;
		const providerName = held.name!;
		const own = this.#names[thing] ?? "";
		const name = own === "" ? providerName : own;
		const before = held.rows;
		if (
			before !== undefined &&
			before.name === name &&
			before.providerName === providerName &&
			before.models === held.models
		)
			return before;
		held.rows = { provider: thing, name, providerName, models: held.models as ModelInfo[] };
		return held.rows;
	}
}

/** Whether `a` and `b` hold the same items (by identity) in the same order. */
function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((item, i) => item === b[i]);
}

/** What a caller of `SessionModels` is granted: the worker's tick (`definition`, `list`) or nothing. */
type Granted = { granted: "worker"[] };

const WORKER: Admission<Granted> = allow({ granted: ["worker"] });
const READER: Admission<Granted> = allow({ granted: [] });
const NOT_LET_IN = deny("providers: not let in on this session's agent", messages.message("notInSession"));
const NOT_PRESENT = deny("providers: not present in this workspace", messages.message("notPresent"));

/**
 * Admits by which agents the caller asks for: the server with the worker's tick; for `own`, the session's own worker with
 * it and anyone the session's agent thing lets in (`SessionAccess`) without it; for `new`, anyone present in the
 * workspace (their answer on its own row) without it. Live.
 */
function admitAgents(
	{ workspace, agents }: { readonly workspace: WorkspaceId; readonly agents: "own" | "new" },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Granted>> {
	if (principal.kind === "server") return constant(WORKER);
	if (agents === "new") {
		const given = givesTo(self, workspace, callerOfPrincipal(principal));
		return self.derive([given], ([now]) => (Object.hasOwn(now, workspace) ? READER : NOT_PRESENT));
	}
	if (principal.kind === "worker" && principal.session === workspace) return constant(WORKER);
	const agent = self.get(SessionAccess, { session: sessionOf(workspace), callerKey: callerKey(principal) }).answer;
	return self.derive([agent], ([answer]) => (answer === null ? NOT_LET_IN : READER));
}
