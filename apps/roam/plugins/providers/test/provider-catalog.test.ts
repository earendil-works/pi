// A pi-ai provider's live catalog (`provider-catalog.ts`): pi-ai's shipped models with pi.dev's catalog over them,
// fetched from the server's catalog origin (a stand-in here: the provider's path, the types and pi-ai's version, its
// User-Agent) when nothing is saved, saved in the cache directory and read from there when the object activates (no
// fetch while the saved one is fresh), revalidated with its ETag once stale; a catalog pi.dev no longer has (404) gone
// at once, as an empty list (a catalog with no models) does; a failed check (an error, a non-empty answer with nothing
// usable) keeps the last catalog, its file and its time, and waits a quarter of an hour while there is no catalog at
// all, else four hours, also when only its save failed; models Pi Roam can't use left out of pi.dev's answer and of the
// file, each id listed once; an unreadable file counts as missing; only built-in providers but Radius are fetched, and
// nothing while the server fetches no catalog; an account's models follow the catalog live, and its cut (a provider
// that cuts, as Copilot) is made from the live catalog at sign-in and at a token's rotation. A Refresh (`refresh`, a
// kind's `refreshModels` under Manage) checks at once whatever the last check's time, and fails with words the page
// shows.

import assert from "node:assert/strict";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	type Credential,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type NativeWatchable,
	type PiRoamPrincipal,
	PluginError,
	type PluginFacet,
	type Provider,
	type Reference,
	until,
} from "@earendil-works/pi-roam/v1";
import { formatUserAgent, getBuiltinModelDataGeneratedAt, PI_AI_VERSION } from "@earendil-works/pi-roam/v1/server";
import { refused, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import { ModelProviderTypes } from "../contract.server.ts";
import { builtInModelProviders, type ProviderId } from "../contract.ts";
import {
	ModelProviderAccount,
	ModelProviderStore,
	ProviderCatalog,
	type ProviderCatalogModels,
} from "../own.server.ts";
import { CATALOG_REFRESH_MS, CATALOG_RETRY_MS, failedCheckWait, savedDueAt } from "../provider-catalog.ts";
import { type CatalogAnswer, type CatalogStandIn, catalogStandIn } from "./catalog-stand-in.ts";
import { own } from "./own-ids.ts";
import { holdProviderSignIn, type ProvidersServer, providersServer } from "./server-world.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;
const ANTHROPIC = own.providerType("anthropic");

let stand: CatalogStandIn;
let s: ProvidersServer;

beforeEach(async () => {
	stand = await catalogStandIn();
	s = await providersServer([], [], { modelCatalogOrigin: stand.origin });
});

afterEach(async () => {
	await s.close();
	await stand.close();
});

/** A chat model of pi.dev's catalog of Anthropic. */
function remoteModel(id: string, name = id) {
	return {
		id,
		name,
		api: "anthropic-messages",
		provider: "anthropic",
		baseUrl: "https://api.anthropic.com",
		reasoning: true,
		input: ["text"],
		cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 200_000,
		maxTokens: 8_000,
	};
}

/** A catalog answer of `models`, published at `at`, with `etag`. */
function catalog(models: unknown[], etag = '"one"', at = "Tue, 01 Dec 2099 12:00:00 GMT"): CatalogAnswer {
	return { status: 200, headers: { "last-modified": at, etag }, body: models };
}

/** Runs `fn` with `providerType`'s catalog held (Anthropic's by default). */
function holdingCatalog<T>(
	fn: (ref: Reference<typeof ProviderCatalog>) => Promise<T>,
	providerType = ANTHROPIC,
): Promise<T> {
	return s.host.root(async (ctx) => fn(await ctx.get(ProviderCatalog, { providerType })), context);
}

/** A catalog's models' summaries (none unless listed). */
function infosOf(now: ProviderCatalogModels): readonly { readonly model: string; readonly name: string }[] {
	return now.kind === "listed" ? now.models.map(({ info }) => info) : [];
}

/** The ids of a catalog's models now. */
function idsOf(ref: Reference<typeof ProviderCatalog>): string[] {
	return infosOf(ref.models.value).map(({ model }) => model);
}

/** Waits until `ref`'s catalog has model `id`. */
function hasModel(ref: Reference<typeof ProviderCatalog>, id: string) {
	return until(ref.models, (now) => infosOf(now).some(({ model }) => model === id), within(id, context));
}

/** The requests for `providerType`'s catalog so far. */
function requestsOf(providerType: string) {
	return stand.requests.filter(({ url }) => url.pathname === `/api/models/providers/${providerType}`);
}

/** The cache file of Anthropic's catalog. */
function cacheFile(): string {
	return join(s.cacheDir, "models", "anthropic.json");
}

/** Saves `entry` as Anthropic's catalog, as a fetch an earlier server made would. */
async function save(entry: object): Promise<void> {
	await mkdir(join(s.cacheDir, "models"), { recursive: true });
	await writeFile(cacheFile(), JSON.stringify(entry));
}

/** The saved catalog of Anthropic as its file holds it. */
async function saved(): Promise<unknown> {
	return JSON.parse(await readFile(cacheFile(), "utf8"));
}

/** Published long after any shipped data. */
const PUBLISHED = Date.parse("2099-12-01T12:00:00Z");

/** A saved catalog checked a minute ago: the schedule checks nothing for hours. */
const fresh = () => ({
	models: [remoteModel("claude-saved")],
	lastModified: PUBLISHED,
	checkedAt: Date.now() - 60_000,
	etag: '"saved"',
});

/** Waits until `ref`'s catalog, never saved, was checked (pi.dev's 404 saved). */
async function checkedOnce(ref: Reference<typeof ProviderCatalog>): Promise<void> {
	await until(ref.refreshedAt, ({ kind }) => kind === "refreshed", within("the first check", context));
}

/** Asserts that `refresh` was refused as a check that failed, with the words the page shows. */
function refreshFailed(refresh: Promise<unknown>): Promise<void> {
	return assert.rejects(refresh, (error: unknown) => {
		assert.ok(error instanceof PluginError);
		assert.equal(error.code, "pi.providers.refresh-failed");
		assert.equal((error.details as { message?: { key?: string } } | undefined)?.message?.key, "refreshFailed");
		return true;
	});
}

describe("the catalog", () => {
	it("fetches pi.dev's catalog when nothing is saved, and lays it over the shipped models", async () => {
		stand.answer = () => catalog([remoteModel("claude-catalog-new")]);
		await holdingCatalog(async (ref) => {
			const shipped = idsOf(ref);
			await hasModel(ref, "claude-catalog-new");
			assert.deepEqual(idsOf(ref), [...shipped, "claude-catalog-new"], "the shipped models, then the new one");
		});
		const [request] = stand.requests;
		assert.equal(request?.url.pathname, "/api/models/providers/anthropic");
		assert.equal(request?.url.searchParams.get("types"), "chat,image,classifier");
		assert.equal(request?.url.searchParams.get("pi-version"), PI_AI_VERSION);
		assert.equal(
			request?.headers["user-agent"],
			formatUserAgent({ userAgent: "detailed", version: PI_AI_VERSION, client: "pi-roam" }),
		);
	});

	it("puts a catalog's model in the place of the shipped model of its id", async () => {
		let shipped: string[] = [];
		await holdingCatalog(async (ref) => {
			shipped = idsOf(ref);
		});
		const replaced = shipped[0]!;
		stand.answer = () => catalog([remoteModel(replaced, "Renamed by pi.dev")], '"two"');
		await holdingCatalog(async (ref) => {
			await ref.refresh({}, context);
			assert.equal(infosOf(ref.models.value)[0]?.name, "Renamed by pi.dev", "the renamed model in its place");
			assert.deepEqual(idsOf(ref), shipped, "the same models in the same order");
		});
	});

	it("reads the saved catalog when it activates, and fetches nothing while it is fresh", async () => {
		await save(fresh());
		await holdingCatalog(async (ref) => {
			assert.ok(idsOf(ref).includes("claude-saved"), "live with the saved catalog");
			// Another provider's catalog, never saved, is checked at once: its check ends after this one's schedule ran.
			await holdingCatalog(checkedOnce, own.providerType("openai"));
		});
		assert.equal(requestsOf("anthropic").length, 0, "fetched while the saved catalog is fresh");
	});

	it("ignores a saved catalog older than the shipped models", async () => {
		const shippedAt = getBuiltinModelDataGeneratedAt();
		assert.ok(shippedAt !== undefined, "the manifest has its generation time");
		await save({ ...fresh(), models: [remoteModel("claude-older")], lastModified: shippedAt - 60_000 });
		await holdingCatalog(async (ref) => {
			assert.ok(!idsOf(ref).includes("claude-older"), "the shipped models alone");
		});
	});

	it("saves a fetched catalog, which the next server reads", async () => {
		stand.answer = () => catalog([remoteModel("claude-catalog-new")]);
		await holdingCatalog(async (ref) => {
			await hasModel(ref, "claude-catalog-new");
			await until(ref.refreshedAt, ({ kind }) => kind === "refreshed", within("the saved check", context));
		});
		assert.equal(((await saved()) as { etag?: string }).etag, '"one"');
		s = await s.restart();
		await holdingCatalog(async (ref) => {
			assert.ok(idsOf(ref).includes("claude-catalog-new"), "the restarted server has it at once");
		});
		assert.equal(stand.requests.length, 1, "fetched once");
	});

	it("revalidates a stale saved catalog with its ETag, and keeps it on 304", async () => {
		await save({ ...fresh(), checkedAt: 1 });
		stand.answer = () => ({ status: 304 });
		await holdingCatalog(async (ref) => {
			assert.ok(idsOf(ref).includes("claude-saved"));
			await until(
				ref.refreshedAt,
				(at) => at.kind === "refreshed" && at.at > 1,
				within("the revalidation saved", context),
			);
			assert.ok(idsOf(ref).includes("claude-saved"), "kept after the 304");
		});
		assert.equal(stand.requests[0]?.headers["if-none-match"], '"saved"');
	});

	it("removes a catalog pi.dev no longer has (404) at once, and saves it as none", async () => {
		stand.answer = () => catalog([remoteModel("claude-catalog-new")]);
		await holdingCatalog(async (ref) => {
			await hasModel(ref, "claude-catalog-new");
			const before = await until(ref.refreshedAt, ({ kind }) => kind === "refreshed", within("saved", context));
			stand.answer = () => ({ status: 404 });
			await ref.refresh({}, context);
			assert.ok(!idsOf(ref).includes("claude-catalog-new"), "gone without a restart");
			const after = ref.refreshedAt.value;
			assert.ok(
				after.kind === "refreshed" && before.kind === "refreshed" && after.at >= before.at,
				"pi.dev answered",
			);
		});
		const file = (await saved()) as { models: unknown[]; etag?: string; lastModified?: number };
		assert.deepEqual(file.models, []);
		assert.equal(file.etag, undefined);
		assert.ok((file.lastModified ?? 0) > 0);
	});

	it("keeps the last catalog, its file and the time shown when a check fails", async () => {
		const entry = fresh();
		await save(entry);
		stand.answer = () => ({ status: 500 });
		await holdingCatalog(async (ref) => {
			await refreshFailed(ref.refresh({}, context));
			assert.ok(idsOf(ref).includes("claude-saved"), "kept");
			assert.deepEqual(ref.refreshedAt.value, { kind: "refreshed", at: entry.checkedAt }, "the time shown");
		});
		assert.deepEqual(await saved(), entry, "the file as it was");
	});

	it("takes an empty list as a catalog with no models: saved, its models gone at once, its time moved", async () => {
		stand.answer = () => catalog([remoteModel("claude-catalog-new")]);
		await holdingCatalog(async (ref) => {
			await hasModel(ref, "claude-catalog-new");
			const before = await until(ref.refreshedAt, ({ kind }) => kind === "refreshed", within("saved", context));
			stand.answer = () => catalog([], '"empty"');
			await ref.refresh({}, context);
			assert.ok(!idsOf(ref).includes("claude-catalog-new"), "gone without a restart");
			const after = ref.refreshedAt.value;
			assert.ok(
				after.kind === "refreshed" && before.kind === "refreshed" && after.at >= before.at,
				"pi.dev answered",
			);
		});
		const file = (await saved()) as { models: unknown[]; etag?: string; lastModified?: number };
		assert.deepEqual(file.models, []);
		assert.equal(file.etag, '"empty"');
		assert.equal(file.lastModified, PUBLISHED);
	});

	it("counts a non-empty answer with nothing usable as a failed check", async () => {
		const entry = fresh();
		await save(entry);
		stand.answer = () => catalog([{ id: "claude-broken" }, { name: "no id" }], '"two"');
		await holdingCatalog(async (ref) => {
			await refreshFailed(ref.refresh({}, context));
			assert.ok(idsOf(ref).includes("claude-saved"), "kept");
			assert.deepEqual(ref.refreshedAt.value, { kind: "refreshed", at: entry.checkedAt }, "the time shown");
		});
		assert.deepEqual(await saved(), entry, "nothing written");
	});

	it("waits before the next check when a check's save failed, using what pi.dev answered", async () => {
		const folder = join(s.cacheDir, "models");
		await mkdir(folder, { recursive: true });
		// Read-only: every save fails.
		await chmod(folder, 0o500);
		try {
			stand.answer = () => catalog([remoteModel("claude-catalog-new")]);
			await holdingCatalog(async (ref) => {
				await hasModel(ref, "claude-catalog-new");
				await refreshFailed(ref.refresh({}, context));
				assert.equal(stand.requests.length, 2, "the schedule's check and the Refresh's, no more");
				assert.deepEqual(ref.refreshedAt.value, { kind: "never" }, "nothing saved: the time not shown");
				assert.ok(idsOf(ref).includes("claude-catalog-new"), "the answer used");
			});
		} finally {
			await chmod(folder, 0o700);
		}
	});

	it("leaves out a model of pi.dev's answer that Pi Roam can't use, and lists each id once", async () => {
		stand.answer = () =>
			catalog([
				remoteModel("claude-good", "First"),
				{ ...remoteModel("claude-bad"), contextWindow: "large" },
				{ ...remoteModel("claude-no-cost"), cost: undefined },
				remoteModel("claude-good", "Second"),
			]);
		await holdingCatalog(async (ref) => {
			await hasModel(ref, "claude-good");
			const ids = idsOf(ref);
			assert.ok(!ids.includes("claude-bad") && !ids.includes("claude-no-cost"), "left out");
			assert.deepEqual(
				infosOf(ref.models.value).filter(({ model }) => model === "claude-good"),
				[{ ...infosOf(ref.models.value).find(({ model }) => model === "claude-good")!, name: "First" }],
				"once, the first of its id",
			);
		});
	});

	// #13464
	it("lists a model's thinking levels from its map, leaving out a model whose map is malformed", async () => {
		const deepseek = { off: null, minimal: null, low: "low", medium: null, high: "high", xhigh: null, max: "max" };
		const malformed = ["text", null, 3, [], { high: 3 }, { off: { effort: "none" } }];
		stand.answer = () =>
			catalog([
				{ ...remoteModel("claude-sparse"), thinkingLevelMap: deepseek },
				{ ...remoteModel("claude-plain"), reasoning: false },
				...malformed.map((map, n) => ({ ...remoteModel(`claude-malformed-${n}`), thinkingLevelMap: map })),
			]);
		await holdingCatalog(async (ref) => {
			await hasModel(ref, "claude-sparse");
			const now = ref.models.value;
			const levelsOf = (id: string) =>
				now.kind === "listed" ? now.models.find(({ info }) => info.model === id)?.info.thinkingLevels : undefined;
			assert.deepEqual(levelsOf("claude-sparse"), ["low", "high", "max"]);
			assert.deepEqual(levelsOf("claude-plain"), ["off"], "no reasoning");
			assert.deepEqual(
				idsOf(ref).filter((id) => id.startsWith("claude-malformed")),
				[],
			);
		});
	});

	it("leaves out a model of the saved file that Pi Roam can't use", async () => {
		await save({ ...fresh(), models: [remoteModel("claude-saved"), { id: "claude-broken" }, "no model"] });
		await holdingCatalog(async (ref) => {
			assert.ok(idsOf(ref).includes("claude-saved"), "the rest of the file used");
			assert.ok(!idsOf(ref).includes("claude-broken"));
		});
	});

	it("lists a model of a shipped id once, also when pi.dev lists it twice", async () => {
		let shipped: string[] = [];
		await holdingCatalog(async (ref) => {
			shipped = idsOf(ref);
		});
		const [first] = shipped;
		await save({ ...fresh(), models: [remoteModel(first!, "Saved"), remoteModel(first!, "Again")] });
		s = await s.restart();
		await holdingCatalog(async (ref) => {
			const ids = idsOf(ref);
			assert.equal(new Set(ids).size, ids.length, "each id once");
			assert.deepEqual(ids, shipped, "the shipped ids, in their order");
			assert.equal(infosOf(ref.models.value)[0]?.name, "Saved");
		});
	});

	it("counts an unreadable saved file as missing, and fetches", async () => {
		await mkdir(join(s.cacheDir, "models"), { recursive: true });
		await writeFile(cacheFile(), "{ not json");
		stand.answer = () => catalog([remoteModel("claude-catalog-new")]);
		await holdingCatalog((ref) => hasModel(ref, "claude-catalog-new"));
	});

	it("is fetched for pi-ai's built-in providers only, Radius not", async () => {
		await holdingCatalog(async (radius) => {
			assert.deepEqual(radius.refreshedAt.value, { kind: "none" });
			// Anthropic's catalog, never saved, is checked at once: its check ends after Radius's schedule would have run.
			await holdingCatalog(checkedOnce);
		}, own.providerType("radius"));
		assert.equal(requestsOf("radius").length, 0);
	});
});

describe("a server that fetches no catalog", () => {
	it("lists the shipped models and the saved catalog, has nothing to refresh, and asks nobody", async () => {
		await s.close();
		s = await providersServer();
		await save(fresh());
		await holdingCatalog(async (ref) => {
			assert.ok(idsOf(ref).includes("claude-saved"), "the saved catalog");
			assert.deepEqual(ref.refreshedAt.value, { kind: "none" });
			await refused(ref.refresh({}, context), "invalid", "noCatalog");
		});
		assert.equal(stand.requests.length, 0);
	});
});

describe("a Refresh", () => {
	it("checks at once however fresh the catalog is, revalidating it, and moves its time", async () => {
		await save(fresh());
		stand.answer = () => catalog([remoteModel("claude-catalog-new")], '"two"');
		await holdingCatalog(async (ref) => {
			const before = ref.refreshedAt.value;
			await ref.refresh({}, context);
			assert.equal(stand.requests.length, 1, "the Refresh's check alone");
			assert.equal(stand.requests[0]?.headers["if-none-match"], '"saved"', "the Refresh asked pi.dev");
			assert.ok(idsOf(ref).includes("claude-catalog-new"), "the new catalog at once");
			const after = ref.refreshedAt.value;
			assert.ok(after.kind === "refreshed" && before.kind === "refreshed" && after.at > before.at, "its time moved");
		});
	});

	it("is refused for a provider without a catalog (Radius)", async () => {
		await holdingCatalog(async (radius) => {
			await refused(radius.refresh({}, context), "invalid", "noCatalog");
		}, own.providerType("radius"));
	});

	it("is a model provider's `refreshModels` under Manage", async () => {
		await save(fresh());
		stand.answer = () => catalog([remoteModel("claude-catalog-new")], '"two"');
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		await s.host.root(
			async (ctx) => {
				const ref = await ctx.get(Anthropic.contract, { workspace: s.pi, thing });
				assert.ok(ref.refreshModels !== undefined, "Ann manages what she made");
				assert.equal(ref.modelsRefreshedAt.value.kind, "refreshed");
				await ref.refreshModels({}, ctx);
				await modelListed(ref.models, "claude-catalog-new", ctx);
			},
			context,
			{ principal: ann },
		);
	});
});

describe("how long a failed check waits", () => {
	it("is a quarter of an hour while there is no catalog at all, else four hours", () => {
		assert.equal(failedCheckWait(undefined), CATALOG_RETRY_MS, "nothing saved");
		assert.equal(failedCheckWait({ models: [], checkedAt: 1_000 }), CATALOG_RETRY_MS, "no catalog came");
		assert.equal(failedCheckWait({ models: [], checkedAt: 1_000, lastModified: 5 }), CATALOG_REFRESH_MS);
	});
});

describe("when a saved catalog is due a check", () => {
	it("is at once without one, soon after a check that brought none, else four hours after", () => {
		assert.equal(savedDueAt(undefined), 0);
		assert.equal(savedDueAt({ models: [], checkedAt: 1_000 }), 1_000 + CATALOG_RETRY_MS, "no catalog came");
		assert.equal(savedDueAt({ models: [], checkedAt: 1_000, lastModified: 5 }), 1_000 + CATALOG_REFRESH_MS);
	});
});

describe("an account", () => {
	it("follows its provider's catalog live", async () => {
		const gate = Promise.withResolvers<void>();
		stand.answer = async () => {
			await gate.promise;
			return catalog([remoteModel("claude-catalog-new")]);
		};
		const ann = await s.person("Ann");
		const thing = await s.make(ann, s.pi, Anthropic);
		await s.host.root(
			async (ctx) => {
				const account = await ctx.get(ModelProviderAccount, { provider: thing, providerType: ANTHROPIC });
				const model = own.model("claude-catalog-new");
				assert.equal(await account.definition({ model }, ctx), null, "the shipped models while pi.dev answers");
				gate.resolve();
				const ref = await ctx.get(Anthropic.contract, { workspace: s.pi, thing });
				await modelListed(ref.models, "claude-catalog-new", ctx);
				assert.equal(((await account.definition({ model }, ctx)) as { id?: string } | null)?.id, model);
			},
			context,
			{ principal: ann },
		);
	});
});

describe("an account's cut", () => {
	/** The cutting provider's state: how many refreshes rotated its credential. */
	let rotations = 0;
	/**
	 * A provider of the built-in id `github-copilot` that cuts, as Copilot does: an account has the models whose ids
	 * start with "allowed"; its OAuth credential rotates at each refresh.
	 */
	const copilot: Provider = {
		...fauxProvider({ provider: "github-copilot", models: [{ id: "allowed-shipped" }, { id: "denied-shipped" }] })
			.provider,
		auth: {
			oauth: {
				name: "Test Copilot",
				login: async () => EXPIRED,
				refresh: async (credential) => ({
					...credential,
					access: `access-${++rotations}`,
					expires: Date.now() + 3_600_000,
				}),
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
		filterModels: (models) => models.filter(({ id }) => id.startsWith("allowed")),
	};
	const COPILOT = own.providerType("github-copilot");
	const FLOW = own.flow("test.copilot");
	/** An OAuth credential whose access has expired: the next request's auth refreshes it. */
	const EXPIRED = { type: "oauth", access: "old-access", refresh: "refresh", expires: 1 } as const;
	/** The cutting provider in the providers registry, ahead of the built-in one (its plugin name sorts first). */
	const copilotType: PluginFacet<PiRoamPrincipal> = {
		name: "a-test-copilot",
		facet: defineFacet((_host, self) =>
			self.contribute(ModelProviderTypes, [{ providerType: COPILOT, name: "Copilot", load: async () => copilot }]),
		),
	};

	/** pi.dev's catalog of Copilot: one model an account may use, one it may not. */
	const copilotCatalog = () =>
		catalog([
			{ ...remoteModel("allowed-new"), provider: "github-copilot" },
			{ ...remoteModel("denied-new"), provider: "github-copilot" },
		]);

	beforeEach(async () => {
		rotations = 0;
		await s.close();
		s = await providersServer([{ flow: FLOW, provider: copilot }], [copilotType], {
			modelCatalogOrigin: stand.origin,
		});
	});

	/** Gives a new model provider a Copilot account signed in with `credential`; its id. */
	async function signedIn(credential: Credential): Promise<ProviderId> {
		const thing = await s.thing();
		const store = await s.host.get(ModelProviderStore, {}, context);
		const signIn = await holdProviderSignIn(
			s.host,
			{ provider: thing, providerType: COPILOT, flow: FLOW, credential },
			context,
		);
		await store.create(signIn, context);
		return thing;
	}

	/** The ids of model provider `thing`'s cut, as its row keeps them. */
	async function cutOf(thing: ProviderId): Promise<readonly string[] | null | undefined> {
		const store = await s.host.get(ModelProviderStore, {}, context);
		return (await store.rows.one.page({ provider: thing }, 1, context)).items[0]?.models;
	}

	it("is made from the live catalog at sign-in", async () => {
		stand.answer = copilotCatalog;
		await holdingCatalog((ref) => hasModel(ref, "allowed-new"), COPILOT);
		const thing = await signedIn({ type: "api_key", key: "k" });
		assert.deepEqual(await cutOf(thing), ["allowed-shipped", "allowed-new"]);
	});

	it("is made again from the live catalog at a token's rotation", async () => {
		const thing = await signedIn(EXPIRED);
		assert.deepEqual(await cutOf(thing), ["allowed-shipped"], "pi.dev has no catalog yet");
		stand.answer = copilotCatalog;
		await holdingCatalog(async (ref) => {
			await ref.refresh({}, context);
			const store = await s.host.get(ModelProviderStore, {}, context);
			assert.equal((await store.authorize({ provider: thing }, context)).auth.apiKey, "access-1", "rotated");
		}, COPILOT);
		assert.deepEqual(await cutOf(thing), ["allowed-shipped", "allowed-new"]);
	});
});

/** Waits until `models` (a model provider's list, read while watched) has model `id`. */
async function modelListed<T extends { readonly rows: readonly { readonly model: string }[] }>(
	models: NativeWatchable<T>,
	id: string,
	ctx: Context,
): Promise<void> {
	const watch = await models.watch(ctx);
	try {
		await until(models, ({ rows }) => rows.some(({ model }) => model === id), within(`the account's ${id}`, ctx));
	} finally {
		await watch.stop();
	}
}
