import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model, OAuthCredential, Provider } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vitest";
import {
	AgentSessionRuntime,
	type AgentSessionServices,
	type CreateAgentSessionRuntimeFactory,
} from "../../../src/core/agent-session-runtime.ts";
import { AuthStorage } from "../../../src/core/auth-storage.ts";
import { ModelRuntime } from "../../../src/core/model-runtime.ts";
import { createHarness, type Harness } from "../harness.ts";

const providerId = "rotating-oauth";

function oauthProvider(
	refresh: (credential: OAuthCredential) => Promise<OAuthCredential>,
): Provider<"openai-completions"> {
	const model: Model<"openai-completions"> = {
		id: "model",
		name: "Model",
		api: "openai-completions",
		provider: providerId,
		baseUrl: "https://example.test/v1",
		reasoning: false,
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 1000,
		maxTokens: 100,
	};
	return {
		id: providerId,
		name: providerId,
		auth: {
			oauth: {
				name: "OAuth",
				login: async () => {
					throw new Error("unused");
				},
				refresh,
				toAuth: async (credential) => ({ apiKey: credential.access }),
			},
		},
		getModels: () => [model],
		// Like the built-in catalogs, the model list does not need the credential, but the catalog
		// refresh still resolves (and so refreshes) an expired one.
		refreshModels: async () => {},
		stream: () => {
			throw new Error("unused");
		},
		streamSimple: () => {
			throw new Error("unused");
		},
	};
}

/**
 * An expired login in an auth.json file and a token endpoint whose response the test releases. A file,
 * not the in-memory store: reads of the in-memory store wait for a write in progress, so a new session
 * would wait for the old refresh, which pi's file store does not do.
 */
function createRotatingLogin(dir: string) {
	const authPath = join(dir, "auth.json");
	writeFileSync(
		authPath,
		JSON.stringify({
			[providerId]: { type: "oauth", access: "old-access", refresh: "old-refresh", expires: Date.now() - 1000 },
		}),
	);
	const credentials = AuthStorage.create(authPath);
	let refreshCount = 0;
	let markRefreshStarted!: () => void;
	const refreshStarted = new Promise<void>((resolve) => {
		markRefreshStarted = resolve;
	});
	let respond!: () => void;
	const response = new Promise<void>((resolve) => {
		respond = resolve;
	});
	const provider = oauthProvider(async () => {
		// The token endpoint has already spent "old-refresh" when this request is in flight.
		refreshCount++;
		markRefreshStarted();
		await response;
		return { type: "oauth", access: "new-access", refresh: "new-refresh", expires: Date.now() + 3_600_000 };
	});
	return { credentials, provider, refreshStarted, respond, refreshCount: () => refreshCount };
}

async function createModelRuntime(credentials: AuthStorage, provider: Provider): Promise<ModelRuntime> {
	const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null, allowModelNetwork: false });
	modelRuntime.registerNativeProvider(provider);
	return modelRuntime;
}

function servicesFor(harness: Harness, modelRuntime: ModelRuntime): AgentSessionServices {
	return {
		cwd: harness.tempDir,
		agentDir: harness.tempDir,
		modelRuntime,
		settingsManager: harness.settingsManager,
		resourceLoader: harness.session.resourceLoader,
		diagnostics: [],
	};
}

async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
	let settled = false;
	void promise.then(
		() => {
			settled = true;
		},
		() => {
			settled = true;
		},
	);
	await new Promise((resolve) => setTimeout(resolve, ms));
	return settled;
}

describe("regression #11692: OAuth refresh in flight at shutdown", () => {
	const harnesses: Harness[] = [];
	const authDirs: string[] = [];

	afterEach(() => {
		while (harnesses.length > 0) {
			harnesses.pop()?.cleanup();
		}
		while (authDirs.length > 0) {
			rmSync(authDirs.pop() ?? "", { recursive: true, force: true });
		}
	});

	function rotatingLogin() {
		const dir = mkdtempSync(join(tmpdir(), "pi-11692-"));
		authDirs.push(dir);
		return createRotatingLogin(dir);
	}

	async function harness(): Promise<Harness> {
		const created = await createHarness();
		harnesses.push(created);
		return created;
	}

	/** A session runtime whose replacements get the model runtime that `nextModelRuntime` returns. */
	async function createSessionRuntime(modelRuntime: ModelRuntime, nextModelRuntime: () => Promise<ModelRuntime>) {
		const first = await harness();
		const factory: CreateAgentSessionRuntimeFactory = async () => {
			const next = await harness();
			return {
				session: next.session,
				extensionsResult: next.session.resourceLoader.getExtensions(),
				services: servicesFor(next, await nextModelRuntime()),
				diagnostics: [],
			};
		};
		return new AgentSessionRuntime(first.session, servicesFor(first, modelRuntime), factory);
	}

	/** Every replacement gets a new model runtime on the same credentials, as in pi itself. */
	async function createReplacingSessionRuntime(login: ReturnType<typeof createRotatingLogin>) {
		const modelRuntime = await createModelRuntime(login.credentials, login.provider);
		const runtime = await createSessionRuntime(modelRuntime, () =>
			createModelRuntime(login.credentials, login.provider),
		);
		return { runtime, modelRuntime };
	}

	it("dispose waits until the rotated token from a background catalog refresh is saved", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);

		// The RPC startup catalog refresh runs in the background and is not awaited by shutdown.
		const catalogRefresh = modelRuntime.refresh({ allowNetwork: true, providers: [providerId] });
		await login.refreshStarted;

		const disposing = runtime.dispose();
		expect(await settlesWithin(disposing, 20)).toBe(false);

		login.respond();
		await disposing;
		expect(await login.credentials.read(providerId)).toMatchObject({ access: "new-access", refresh: "new-refresh" });
		await catalogRefresh;
	});

	it("dispose waits for a refresh started on a model runtime that a new session replaced", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);

		const catalogRefresh = modelRuntime.refresh({ allowNetwork: true, providers: [providerId] });
		await login.refreshStarted;

		// The replacement does not wait for the old runtime's refresh.
		expect(await settlesWithin(runtime.newSession(), 200)).toBe(true);
		expect(runtime.services.modelRuntime).not.toBe(modelRuntime);

		const disposing = runtime.dispose();
		expect(await settlesWithin(disposing, 20)).toBe(false);

		login.respond();
		await disposing;
		expect(await login.credentials.read(providerId)).toMatchObject({ access: "new-access", refresh: "new-refresh" });
		expect(login.refreshCount()).toBe(1);
		await catalogRefresh;
	});

	it("a replaced model runtime starts no new OAuth refresh", async () => {
		const login = rotatingLogin();
		const { runtime, modelRuntime } = await createReplacingSessionRuntime(login);

		await runtime.newSession();
		// A background catalog refresh or a stale reference reaching the old runtime after the replacement.
		const refreshResult = await modelRuntime.refresh({ allowNetwork: true, providers: [providerId] });
		await expect(modelRuntime.getAuth(providerId)).rejects.toThrow();
		await runtime.dispose();

		expect(refreshResult.aborted).toBe(true);
		expect(login.refreshCount()).toBe(0);
		expect(await login.credentials.read(providerId)).toMatchObject({ refresh: "old-refresh" });
	});

	it("a model runtime shared by every session stays usable after a replacement", async () => {
		const login = rotatingLogin();
		const modelRuntime = await createModelRuntime(login.credentials, login.provider);
		// SDK factories may pass the same model runtime to createAgentSessionServices() for every session.
		const runtime = await createSessionRuntime(modelRuntime, async () => modelRuntime);

		await runtime.newSession();
		const auth = modelRuntime.getAuth(providerId);
		await login.refreshStarted;
		login.respond();
		expect((await auth)?.auth.apiKey).toBe("new-access");
		await runtime.dispose();
	});
});
