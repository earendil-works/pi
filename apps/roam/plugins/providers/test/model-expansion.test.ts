// The model choice's mention types on the session's worker (`model-expansion.ts`), run as a real session's worker
// (`testHarness`) against the server's real `SessionModels`: a model the session's model providers offer its agents is
// readable and expands to the ids a `ModelChoice` takes with its name and its provider's name, no content; a model its
// provider doesn't offer, or a provider the session doesn't list, is unavailable and expands to nothing but why (fixed
// words, `NOT_OFFERED_REASON`); a thinking level is always readable and expands to its level. On stand-ins: a Use taken back while the provider's name is read leaves
// the mention unavailable (the list is read again after it); names are cut to 200 characters; the composer's check
// takes at most `CHECK_MS` (a list never complete, a definition never answered), then marks the model unreadable.

import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	PluginError,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	ids,
	owner as machineOwner,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Budget, ExpandAt } from "@earendil-works/pi-roam/v1/worker/mentions";
import { type ModelId, type ProviderId, SessionModels } from "../contract.ts";
import { MODEL_EXPANDER, NOT_OFFERED_REASON, THINKING_EXPANDER } from "../model-expansion.ts";
import { ModelProviderModels, NOT_OFFERED } from "../own.ts";

let t: TestServer;
let h: TestHarness;
let provider: ProviderId;

/** A mention's budget as the plugin gives one read mention (a model reads none of it). */
const BUDGET: Budget = { bytes: 50 * 1024, lines: 2_000, images: 1 };

/** The faux provider's plain model (`FAUX_MODELS`), named by its id. */
const FAUX_1 = "faux-1" as ModelId;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [] }, context);
	const by = await machineOwner(t, context);
	provider = await testModelProvider(t, { workspace: h.workspace, by, name: "Acme" }, context);
	// The session's models list the provider once the agents' Use on it reached the server's set.
	await h.host.root(async (ctx) => {
		const models = await ctx.get(SessionModels, { workspace: h.workspace, agents: "own" });
		await until(models.providers, (listed) => listed.includes(provider), within("the provider listed", ctx));
	}, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** Where a mention is read: only the session's workspace of its objects is read (the session). */
const at = (): ExpandAt => ({
	objects: { here: { info: { value: { workspace: h.workspace } } } } as unknown as SessionObjects,
	conversation: ROOT_CONVERSATION,
	tools: async () => undefined,
	envAt: async () => undefined,
});

/** Runs `fn` in a call scope of the session's worker, as the mentions plugin runs a type. */
const asWorker = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> => h.host.root(fn, context);

describe("a mentioned model", () => {
	it("is readable while offered and expands to its ids, its name and its provider's name, no content", async () => {
		const subject = { provider, model: FAUX_1 };
		assert.deepEqual(
			await asWorker(async (ctx) => MODEL_EXPANDER.available(subject, at(), ctx)),
			{ kind: "readable" },
			"an offered model is readable",
		);
		assert.deepEqual(MODEL_EXPANDER.ids(subject), [
			["provider", provider],
			["model", FAUX_1],
		]);
		assert.deepEqual(
			await asWorker((ctx) => MODEL_EXPANDER.expand(subject, at(), BUDGET, ctx)),
			{
				kind: "expanded",
				attributes: [
					["name", "faux-1"],
					["providerName", "Faux"],
				],
				content: [],
			},
			"the block names the provider's and the model's names",
		);
	});

	it("is unavailable, with nothing, for a model not offered or a provider not listed", async () => {
		for (const subject of [
			{ provider, model: "faux-missing" as ModelId },
			{ provider: ids.thing("nope") as ProviderId, model: FAUX_1 },
		]) {
			assert.deepEqual(
				await asWorker(async (ctx) => MODEL_EXPANDER.available(subject, at(), ctx)),
				{ kind: "unavailable" },
				"a model not offered is unavailable",
			);
			assert.deepEqual(
				await asWorker((ctx) => MODEL_EXPANDER.expand(subject, at(), BUDGET, ctx)),
				{ kind: "unavailable", reason: NOT_OFFERED_REASON },
				"its expansion says why, naming nothing",
			);
		}
	});
});

describe("a mentioned thinking level", () => {
	it("is always readable, its level its id", async () => {
		const subject = { level: "high" as const };
		assert.deepEqual(THINKING_EXPANDER.ids(subject), [["level", "high"]]);
		assert.deepEqual(await asWorker(async (ctx) => THINKING_EXPANDER.available(subject, at(), ctx)), {
			kind: "readable",
		});
		assert.deepEqual(await asWorker((ctx) => THINKING_EXPANDER.expand(subject, at(), BUDGET, ctx)), {
			kind: "expanded",
			attributes: [],
			content: [],
		});
	});
});

/** A watchable standing at `value`, never changing; its watch closes when its context ends. */
const standing = <T>(value: T) => ({
	watch: async (context: { readonly abortSignal?: AbortSignal }) => ({
		value,
		closed: new Promise((resolve) =>
			context.abortSignal?.addEventListener("abort", () => resolve({ kind: "ended" })),
		),
		start: () => {},
		stop: async () => {},
	}),
});

/**
 * A call scope on stand-ins: `SessionModels` with its list `complete` and a definition named `name` (refused as not
 * offered once `revoked()`, its list then empty), and the provider's name `providerName`, read after `whileNamed` ran.
 * Only what the expander reads of them is given.
 */
function stubScope(options: {
	readonly complete: boolean;
	readonly name?: string;
	readonly providerName?: string;
	readonly whileNamed?: () => void;
	readonly revoked?: () => boolean;
	readonly stalls?: boolean;
}): Ctx<PiRoamPrincipal> {
	const models = {
		granted: new Set(["worker"]),
		complete: standing(options.complete),
		providers: {
			get value() {
				return options.revoked?.() === true ? [] : [ids.thing("p1")];
			},
		},
		definition: async () => {
			if (options.stalls === true) await new Promise(() => {});
			if (options.revoked?.() === true) throw new PluginError(NOT_OFFERED, "providers: not offered");
			return { name: options.name ?? "faux-1" };
		},
	};
	return {
		...context,
		get: async (Type: { readonly name: string }) => {
			if (Type.name !== ModelProviderModels.name) return models;
			options.whileNamed?.();
			return { providerName: { value: options.providerName ?? "Faux" } };
		},
	} as unknown as Ctx<PiRoamPrincipal>;
}

const STUB_AT: ExpandAt = {
	objects: { here: { info: { value: { workspace: ids.workspace("s1") } } } } as unknown as SessionObjects,
	conversation: ROOT_CONVERSATION,
	tools: async () => undefined,
	envAt: async () => undefined,
};

describe("a mentioned model on stand-ins", () => {
	it("is unavailable when its Use is taken back while the provider's name is read", async () => {
		let revoked = false;
		const expanded = await MODEL_EXPANDER.expand(
			{ provider: ids.thing("p1") as ProviderId, model: FAUX_1 },
			STUB_AT,
			BUDGET,
			stubScope({
				complete: true,
				whileNamed: () => {
					revoked = true;
				},
				revoked: () => revoked,
			}),
		);
		assert.deepEqual(
			expanded,
			{ kind: "unavailable", reason: NOT_OFFERED_REASON },
			"no name goes out once the Use is gone",
		);
	});

	it("cuts the model's and the provider's names to 200 characters", async () => {
		const long = '"'.repeat(1_000);
		const expanded = await MODEL_EXPANDER.expand(
			{ provider: ids.thing("p1") as ProviderId, model: FAUX_1 },
			STUB_AT,
			BUDGET,
			stubScope({ complete: true, name: long, providerName: long }),
		);
		const names = expanded.kind === "expanded" ? expanded.attributes.map(([, value]) => value) : [];
		assert.deepEqual(names, [`${'"'.repeat(200)}…`, `${'"'.repeat(200)}…`], "each name cut to 200");
	});

	for (const [what, scope] of [
		["a list never complete", { complete: false }],
		["a definition never answered", { complete: true, stalls: true }],
	] as const) {
		it(`is marked unreadable by the composer's check after 5 seconds of ${what}`, async () => {
			mock.timers.enable({ apis: ["setTimeout"] });
			try {
				const checked = MODEL_EXPANDER.available(
					{ provider: ids.thing("p1") as ProviderId, model: FAUX_1 },
					STUB_AT,
					stubScope(scope),
				);
				// The check is under way before the bound runs out.
				await new Promise<void>((resolve) => setImmediate(resolve));
				mock.timers.tick(5_000);
				assert.deepEqual(await checked, { kind: "unavailable" }, "the check ends at its bound");
			} finally {
				mock.timers.reset();
			}
		});
	}
});
