// Which model providers reach agents, on the server (target §14): `SessionModels { session }`, the ones session
// `session`'s agent may Use, and `NewSessionModels { workspace }`, the ones a new session's agents in `workspace` would
// get (a new session's own agents' Use there, `NEW_AGENTS`). Each is one computation for every holder (`SessionModelSet`,
// `NewSessionModelSet`, p3's `SessionHolding`): it follows the agents' answers (`givesTo`, as the server: answers carry
// the closure of their ticks, so a Use another tick gives counts), holds each listed model provider's
// `ModelProviderModels` as the server while it is listed, and publishes the list nearest last, complete only once
// every listed provider's rows are in; while not, only providers listed before stay listed, so a provider is never
// listed before its models, and what takes away applies at once. `SessionModels` gives the session's own worker and the
// server one model's definition and the merged rows filtered by a search.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	type Host,
	idOf,
	type KindName,
	type P4Principal,
	PluginError,
	type Self,
	type SessionId,
	type ThingId,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import { callerKey, givesTo, NEW_AGENTS, ServerRuntime, SessionAccess } from "@earendil-works/p4/v1/server";
import { ModelDefinitions, NewSessionModelSet, SessionModelSet } from "./contract.server.ts";
import {
	type ModelId,
	type ModelInfo,
	ModelProviderModels,
	ModelProviderV1,
	NewSessionModels,
	NOT_OFFERED,
	type ProviderId,
	type ProviderRows,
	SessionModels,
} from "./contract.ts";
import { messages } from "./messages.ts";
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
		}
	>
>;

/** What a provider set publishes: whether it is complete, the providers nearest last, their rows and kinds. */
type Published = {
	readonly complete: boolean;
	readonly providers: ProviderId[];
	readonly rows: ProviderRows[];
	readonly kinds: Record<string, KindName>;
};

/** Nothing yet: not complete before the agents' answers are known. */
const EMPTY: Published = { complete: false, providers: [], rows: [], kinds: {} };

/** Serves the provider sets, `SessionModels` and `NewSessionModels` on `host`. */
export function serveSessionModels(host: FacetHost<P4Principal>): void {
	host.serve(SessionModelSet, ({ session }, self) =>
		providerSet(self, givesTo(self, session, { kind: "agent", session })),
	);
	host.serve(NewSessionModelSet, ({ workspace }, self) => providerSet(self, givesTo(self, workspace, NEW_AGENTS)));
	host.serve(
		SessionModels,
		({ session }, _principal, _admitted, self) => {
			const set = self.get(SessionModelSet, { session });
			const definitions = self.registry(ModelDefinitions);
			return {
				complete: set.complete,
				providers: set.providers,
				definition: async ({ provider, model }, ctx) => {
					// The listed provider's rows now: a model it no longer lists is refused, never defined.
					const rows = set.rows.value.find((row) => row.provider === provider);
					if (rows === undefined || !rows.models.some((info) => info.model === model))
						throw notOffered(provider, model);
					// Defined by the thing's kind (its kind's entry: a built-in kind's reads its account).
					const kind = set.kinds.value[provider];
					const source = kind === undefined ? undefined : definitions.value.get(kind)?.value;
					const found = await source?.definition(provider, model, ctx);
					if (found === undefined) throw notOffered(provider, model);
					return found;
				},
				list: async ({ query }) => filtered(set.rows.value, query),
			};
		},
		{ admit: admitSession },
	);
	host.serve(
		NewSessionModels,
		({ workspace }, _principal, _admitted, self) => {
			const set = self.get(NewSessionModelSet, { workspace });
			return { complete: set.complete, providers: set.providers };
		},
		{ admit: admitPresent },
	);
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
function providerSet(self: Self<P4Principal>, answers: Watchable<Answers>) {
	const runtime = self.registry(ServerRuntime);
	const published = self.writable<Published>(EMPTY);
	const holding = self.open(
		async (context) => new ProviderHolding(runtime.value.host, published, context),
		(open) => open.release(),
	);
	self.on(answers, ({ value }) => holding.value.sync(value));
	return {
		complete: self.derive([published], ([now]) => now.complete),
		providers: self.derive([published], ([now]) => now.providers),
		rows: self.derive([published], ([now]) => now.rows),
		kinds: self.derive([published], ([now]) => now.kinds),
	};
}

/** One listed provider's object, as held: its reference, and its name and rows once they arrived. */
type Held = {
	readonly ref: { release(): void };
	name: string | undefined;
	models: readonly ModelInfo[] | undefined;
	/** Its rows as last published (kept while its name and models are the same objects). */
	rows: ProviderRows | undefined;
};

/**
 * The model providers that reach some agents, held as the server: it follows their answers (`sync`) and publishes the
 * list whenever a held value or the set changes; never a provider before its rows (round 1 of p3's model lists).
 */
class ProviderHolding {
	readonly #host: Host<P4Principal>;
	readonly #out: Writable<Published>;
	readonly #context: Context;
	/** The providers the agents may Use, nearest last, and each one's kind. */
	#providers: readonly ProviderId[] = [];
	#kinds: Record<string, KindName> = {};
	#synced = false;
	readonly #held = new Map<ProviderId, Held>();
	#ended = false;

	constructor(host: Host<P4Principal>, out: Writable<Published>, context: Context) {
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
				const provider = idOf(ModelProviderV1, { thing: thing as ThingId, kind, implements: face });
				return provider === undefined ? [] : [provider];
			});
		this.#kinds = Object.fromEntries(this.#providers.map((provider) => [provider, answers[provider]!.kind]));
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
		const held: Held = { ref, name: undefined, models: undefined, rows: undefined };
		this.#follow(ref.providerName, (name) => {
			held.name = name;
		});
		// `models` is computed and sent only while followed: this follow is what keeps it.
		this.#follow(ref.models, (models) => {
			held.models = models;
		});
		return held;
	}

	/** Follows `member`, telling each value to `seen` and publishing, until the holding ends or the reference goes. */
	#follow<V>(member: Watchable<V>, seen: (value: V) => void): void {
		const take = (value: V) => {
			if (this.#ended) return;
			seen(value);
			this.#publish();
		};
		member.watch(this.#context).then(
			(watch) => {
				// A watch made as the holding ended is stopped already.
				if (this.#ended) return;
				take(watch.value);
				watch.start(async (call) => {
					if (call.kind === "value") take(call.value);
				});
			},
			// Its object refused or ended before a value (its thing gone meanwhile): the next answers drop it.
			() => undefined,
		);
	}

	#publish(): void {
		if (this.#ended) return;
		const before = this.#out.value;
		const pending = !this.#synced || this.#providers.some((thing) => !this.#ready(thing));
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

	/** Whether `thing`'s name and rows arrived. */
	#ready(thing: ProviderId): boolean {
		const held = this.#held.get(thing);
		return held?.name !== undefined && held.models !== undefined;
	}

	/** `thing`'s rows (it is ready): the ones made before while its name and models are the same objects. */
	#rowsOf(thing: ProviderId): ProviderRows {
		// Only called for a ready thing.
		const held = this.#held.get(thing)!;
		const before = held.rows;
		if (before !== undefined && before.providerName === held.name && before.models === held.models) return before;
		held.rows = { provider: thing, providerName: held.name!, models: held.models as ModelInfo[] };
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

/**
 * Admits the server and the session's own worker with the worker's tick, and anyone the session's agent thing lets in
 * (`SessionAccess`, live) without it.
 */
function admitSession(
	{ session }: { readonly session: SessionId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Granted>> {
	if (principal.kind === "server" || (principal.kind === "worker" && principal.session === session)) {
		return constant(WORKER);
	}
	const agent = self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer;
	return self.derive([agent], ([answer]) => (answer === null ? NOT_LET_IN : READER));
}

const PRESENT: Admission<Record<never, never>> = allow({});
const NOT_PRESENT = deny("providers: not present in this workspace", messages.message("notPresent"));

/** Admits the server and anyone present in the workspace (their answer on the workspace's own row, live). */
function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<object>> {
	if (principal.kind === "server") return constant(PRESENT);
	const caller =
		principal.kind === "person"
			? { kind: "person" as const, person: principal.person }
			: { kind: "agent" as const, session: principal.session };
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([now]) => (now[workspace] === undefined ? NOT_PRESENT : PRESENT));
}
