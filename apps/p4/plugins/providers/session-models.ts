// Which model providers reach agents, on the server (D377, D384, D386): `SessionModels { session }`, the ones session
// `session`'s agent may Use, and `NewSessionModels { workspace }`, the ones a new session's agents in `workspace` would
// get (the Agents party's Use there). Each is one computation for every holder (`SessionModelSet`,
// `NewSessionModelSet`, p3's `SessionHolding`): it follows the agents' answers (`givesTo`, as the server: answers carry
// the closure of their ticks, so a Use another tick gives counts), holds each listed model provider's
// `ModelProviderModels` as the server while it is listed, and publishes the list nearest first, complete only once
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
	invalid,
	type JsonValue,
	type P4Principal,
	type Self,
	type Watchable,
	type Writable,
} from "@earendil-works/p4/v1";
import { AGENTS, callerKey, givesTo, ServerRuntime, SessionAgent } from "@earendil-works/p4/v1/server";
import { ModelProviderAccount, NewSessionModelSet, SessionModelSet } from "./contract.server.ts";
import {
	type ModelInfo,
	ModelProviderModels,
	ModelProviderV1,
	NewSessionModels,
	type ProviderRows,
	SessionModels,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** The answers of a caller in a workspace (`givesTo`), by thing: what this file reads of each. */
type Answers = Readonly<
	Record<string, { readonly implements: string; readonly ticks: readonly string[]; readonly depth: number }>
>;

/** What a provider set publishes: whether it is complete, the providers nearest first, and their rows. */
type Published = { readonly complete: boolean; readonly providers: string[]; readonly rows: ProviderRows[] };

/** Nothing yet: not complete before the agents' answers are known. */
const EMPTY: Published = { complete: false, providers: [], rows: [] };

/** Serves the provider sets, `SessionModels` and `NewSessionModels` on `host`. */
export function serveSessionModels(host: FacetHost<P4Principal>): void {
	host.serve(SessionModelSet, ({ session }, self) =>
		providerSet(self, givesTo(self, session, { kind: "agent", session })),
	);
	host.serve(NewSessionModelSet, ({ workspace }, self) => providerSet(self, givesTo(self, workspace, AGENTS)));
	host.serve(
		SessionModels,
		({ session }, _principal, _admitted, self) => {
			const set = self.get(SessionModelSet, { session });
			return {
				complete: set.complete,
				providers: set.providers,
				definition: async ({ provider, model }, ctx) => {
					// The listed provider's rows now: a model it no longer lists is refused, never defined.
					const rows = set.rows.value.find(({ id }) => id === provider);
					if (rows === undefined || !rows.models.some(({ id }) => id === model)) throw notOffered(provider, model);
					const account = (await ctx.get(ModelProviderAccount, { thing: provider })).account.value;
					const at = account?.infos.findIndex(({ id }) => id === model) ?? -1;
					if (account === null || at < 0) throw notOffered(provider, model);
					return account.models[at] as JsonValue;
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

/** The refusal of a model a provider does not offer (or a provider not listed). */
function notOffered(provider: string, model: string) {
	return invalid("args", `providers: ${provider} offers no model ${model} here`, {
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
	/** The providers the agents may Use, nearest first. */
	#providers: readonly string[] = [];
	#synced = false;
	readonly #held = new Map<string, Held>();
	#ended = false;

	constructor(host: Host<P4Principal>, out: Writable<Published>, context: Context) {
		this.#host = host;
		this.#out = out;
		this.#context = context;
	}

	/** Holds what `answers` give: the model providers with Use, nearest first (by depth, then id). */
	sync(answers: Answers): void {
		if (this.#ended) return;
		this.#synced = true;
		this.#providers = Object.entries(answers)
			.filter(([, answer]) => answer.implements === ModelProviderV1.name && answer.ticks.includes("use"))
			.sort(([a, one], [b, other]) => one.depth - other.depth || (a < b ? -1 : a > b ? 1 : 0))
			.map(([thing]) => thing);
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

	/** Holds `thing`'s `ModelProviderModels` and follows its name and rows. */
	#hold(thing: string): Held {
		const ref = this.#host.hold(ModelProviderModels, { provider: thing }, this.#context);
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
		const providers: string[] = [];
		const rows: ProviderRows[] = [];
		for (const thing of this.#providers) {
			if ((listed !== undefined && !listed.has(thing)) || !this.#ready(thing)) continue;
			providers.push(thing);
			rows.push(this.#rowsOf(thing));
		}
		const same = before.complete === !pending && sameList(before.providers, providers) && sameList(before.rows, rows);
		if (!same) this.#out.set({ complete: !pending, providers, rows });
	}

	/** Whether `thing`'s name and rows arrived. */
	#ready(thing: string): boolean {
		const held = this.#held.get(thing);
		return held?.name !== undefined && held.models !== undefined;
	}

	/** `thing`'s rows (it is ready): the ones made before while its name and models are the same objects. */
	#rowsOf(thing: string): ProviderRows {
		// Only called for a ready thing.
		const held = this.#held.get(thing)!;
		const before = held.rows;
		if (before !== undefined && before.providerName === held.name && before.models === held.models) return before;
		held.rows = { id: thing, providerName: held.name!, models: held.models as ModelInfo[] };
		return held.rows;
	}
}

/** Whether `a` and `b` hold the same items (by identity) in the same order. */
function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((item, i) => item === b[i]);
}

/**
 * `rows` filtered by `query`: each word a prefix of a word of the provider's name, the model's name or its id
 * (case-insensitive); a provider with no model left is left out. No query: all of them.
 */
export function filtered(rows: readonly ProviderRows[], query: string | undefined): ProviderRows[] {
	const words = wordsOf(query ?? "");
	if (words.length === 0) return [...rows];
	const result: ProviderRows[] = [];
	for (const row of rows) {
		const provider = wordsOf(row.providerName);
		const models = row.models.filter((model) => {
			const own = [...provider, ...wordsOf(model.name), ...wordsOf(model.id)];
			return words.every((word) => own.some((candidate) => candidate.startsWith(word)));
		});
		if (models.length > 0) result.push({ ...row, models });
	}
	return result;
}

/** The words of `text`, lowercased: runs of letters and digits. */
function wordsOf(text: string): string[] {
	return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** What a caller of `SessionModels` is granted: the worker's tick (`definition`, `list`) or nothing. */
type Granted = { granted: "worker"[] };

const WORKER: Admission<Granted> = allow({ granted: ["worker"] });
const READER: Admission<Granted> = allow({ granted: [] });
const NOT_LET_IN = deny("providers: not let in on this session's agent", messages.message("notInSession"));

/**
 * Admits the server and the session's own worker with the worker's tick, and anyone the session's agent thing lets in
 * (`SessionAgent`, live) without it.
 */
function admitSession(
	{ session }: { readonly session: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Granted>> {
	if (principal.kind === "server" || (principal.kind === "worker" && principal.session === session)) {
		return constant(WORKER);
	}
	const agent = self.get(SessionAgent, { session, caller: callerKey(principal) }).answer;
	return self.derive([agent], ([answer]) => (answer === null ? NOT_LET_IN : READER));
}

const PRESENT: Admission<Record<never, never>> = allow({});
const NOT_PRESENT = deny("providers: not present in this workspace", messages.message("notPresent"));

/** Admits the server and anyone present in the workspace (their answer on the workspace's own row, live). */
function admitPresent(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<object>> {
	if (principal.kind === "server") return constant(PRESENT);
	const caller =
		principal.kind === "person"
			? { kind: "person" as const, person: principal.id }
			: { kind: "agent" as const, session: principal.session };
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([now]) => (now[workspace] === undefined ? NOT_PRESENT : PRESENT));
}
