// The model choice's mention types on the session's worker (target §6, "Mentions"): what the model reads of a mentioned
// model and of a mentioned thinking level. A model is readable while the session's model providers offer it to its
// agents now (`SessionModels.definition`, held for the call as the session's worker and asked once its list is complete:
// a provider the agents may not Use, or a model it no longer offers, is refused `NOT_OFFERED`, so the mention is
// unavailable, saying why (`NOT_OFFERED_REASON`), and no id reaches the model; the composer's check takes at most
// `CHECK_MS`). Its block carries the ids a `ModelChoice` takes with the names people know, each name cut to `NAME_MAX`
// (`<mention … provider model name providerName …/>`), no content. A thinking level is always readable: it names no
// thing, and the harness clamps it to the model it is used with; its block carries the level.

import {
	type Context,
	type Ctx,
	type FacetSelf,
	type P4Principal,
	PluginError,
	type Reference,
	until,
	withCancel,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	type Availability,
	type ExpandAt,
	type MentionTypeWorker,
	mentionExpander,
} from "@earendil-works/p4/v1/worker/mentions";
import { SessionModels } from "./contract.ts";
import { ModelMention, type ModelSubject, ThinkingMention, type ThinkingSubject } from "./model-mention.ts";
import { ModelProviderModels, NOT_OFFERED } from "./own.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/**
 * Why a mentioned model is unavailable, as the model reads it: fixed words, naming no provider or model (the agents may
 * not know them), and what would make it readable.
 */
export const NOT_OFFERED_REASON =
	"not offered to this session's agents: no model provider they may use here offers it; a person can give them one that does";

/** A mentioned model the agents can't read (see `NOT_OFFERED_REASON`). */
const NOT_OFFERED_HERE = { kind: "unavailable", reason: NOT_OFFERED_REASON } as const;

/** Registers the model choice's mention types on the worker: models (`MODEL_EXPANDER`) and thinking levels. */
export function modelMentionWorker(self: FacetSelf): void {
	mentionExpander(self, ModelMention, MODEL_EXPANDER);
	mentionExpander(self, ThinkingMention, THINKING_EXPANDER);
}

/** A model's worker side: readable while the session's model providers offer it to the agents. */
export const MODEL_EXPANDER: MentionTypeWorker<ModelSubject> = {
	available: async (subject, at, ctx) => {
		// The composer asks about all its chips at once: a provider whose rows never come, or a hold or a definition that
		// stalls, must not hold back the marks of the others, so the whole check is bounded here (the send's own deadline
		// bounds `expand`). At the bound the list's wait is cancelled; what is still asked ends with the check's scope.
		const { context, cancel } = withCancel(ctx);
		let timer: ReturnType<typeof setTimeout> | undefined;
		const bound = new Promise<Availability>((resolve) => {
			timer = setTimeout(() => {
				resolve(UNAVAILABLE);
				cancel();
			}, CHECK_MS);
		});
		const asked = offered(subject, at, ctx, context).then((found) => (found === undefined ? UNAVAILABLE : READABLE));
		try {
			return await Promise.race([asked, bound]);
		} finally {
			clearTimeout(timer);
			cancel();
			// Past the bound its answer, or its failure, counts for nothing.
			asked.catch(() => {});
		}
	},
	expand: async (subject, at, _budget, ctx) => {
		const found = await offered(subject, at, ctx, ctx);
		if (found === undefined) return NOT_OFFERED_HERE;
		const { providerName } = await ctx.get(ModelProviderModels, { provider: subject.provider });
		// A Use taken back while the provider's name was read has left the list by now: no id goes out. (The name is read
		// after the offer, not before: a provider the session doesn't list may be no model provider at all, and holding
		// its `ModelProviderModels` would be refused only at the hold's deadline.)
		if (!found.listed.providers.value.includes(subject.provider)) return NOT_OFFERED_HERE;
		const model = found.model;
		return {
			kind: "expanded",
			attributes: [
				["provider", subject.provider],
				["model", subject.model],
				["name", bounded(model.name)],
				["providerName", bounded(providerName.value)],
			],
			content: [],
		};
	},
};

/** What the block reads of a model's definition (pi-ai's `Model`). */
type Defined = { readonly name: string };

/** How long the composer's check of a model takes at most before it marks the model unreadable. */
const CHECK_MS = 5_000;

/**
 * Model `subject`'s definition as the session's model providers offer it to the agents now, asked as the session's
 * worker for this call once the list is complete (waited for until `waiting` ends), with the list as held; `undefined`
 * when they don't offer it (the server's refusal, `NOT_OFFERED`).
 */
async function offered(
	subject: ModelSubject,
	at: ExpandAt,
	ctx: Ctx<P4Principal>,
	waiting: Context,
): Promise<{ readonly model: Defined; readonly listed: Reference<typeof SessionModels> } | undefined> {
	const models = withTicks(
		await ctx.get(SessionModels, { workspace: at.objects.here.info.value.workspace, agents: "own" }),
		"worker",
	);
	// The session's own worker is granted `worker`: a hold without it can define nothing.
	if (models === undefined) return undefined;
	// A hold made for this call may come before the agents' answers and the providers' rows: until then the server
	// refuses every model as not offered.
	await until(models.complete, (complete) => complete, waiting);
	try {
		// The server answers pi-ai's definition of a model it offers (`SessionModels.definition`): it has a name.
		return { model: (await models.definition(subject, ctx)) as Defined, listed: models };
	} catch (error) {
		if (error instanceof PluginError && error.code === NOT_OFFERED) return undefined;
		throw error;
	}
}

/** The longest name a block carries: a provider's account may name its models and itself at any length. */
const NAME_MAX = 200;

/** `name` cut to `NAME_MAX` characters, so the block's own text stays small whatever an account names. */
function bounded(name: string): string {
	return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX)}…` : name;
}

/** A thinking level's worker side: always readable, its block the level. */
export const THINKING_EXPANDER: MentionTypeWorker<ThinkingSubject> = {
	available: () => READABLE,
	expand: async ({ level }) => ({ kind: "expanded", attributes: [["level", level]], content: [] }),
};
