import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type Credential, InMemoryModelsStore } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, test } from "vitest";
import { parseArgs } from "../src/cli/args.ts";
import { runAuthLogin } from "../src/cli/auth-login.ts";
import { runAuthLogout } from "../src/cli/auth-logout.ts";
import type { LoginTerminal } from "../src/cli/auth-terminal.ts";
import { registerBuiltInAuthProviders } from "../src/cli/builtin-auth-providers.ts";
import { resolveCredentialForPrint } from "../src/cli/credential-print.ts";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";
import { LLAMA_PROVIDER_ID } from "../src/extensions/llama/provider.ts";

const servers: Server[] = [];

afterEach(async () => {
	await Promise.all(
		servers.splice(0).map(
			(server) =>
				new Promise<void>((resolve) => {
					server.close(() => resolve());
					server.closeAllConnections();
				}),
		),
	);
});

/** Minimal llama.cpp router that answers the catalog request made by the login flow. */
async function fakeLlamaServer(): Promise<{ url: string; authorizations: (string | undefined)[] }> {
	const authorizations: (string | undefined)[] = [];
	const server = createServer((request, response) => {
		authorizations.push(request.headers.authorization);
		if (request.url === "/models") {
			response.writeHead(200, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ data: [] }));
			return;
		}
		response.writeHead(404);
		response.end();
	});
	servers.push(server);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address() as AddressInfo;
	return { url: `http://127.0.0.1:${address.port}`, authorizations };
}

async function createRuntime(data: Record<string, Credential>, registerBuiltIns: boolean) {
	const credentials = AuthStorage.inMemory(data);
	const modelRuntime = await ModelRuntime.create({
		credentials,
		modelsPath: null,
		modelsStore: new InMemoryModelsStore(),
		allowModelNetwork: false,
	});
	if (registerBuiltIns) registerBuiltInAuthProviders(modelRuntime);
	return { credentials, modelRuntime };
}

function scriptedTerminal(answers: string[]): LoginTerminal & { lines: string[]; errors: string[] } {
	const lines: string[] = [];
	const errors: string[] = [];
	const answer = async (message: string) => {
		const next = answers.shift();
		if (next === undefined) throw new Error(`Unexpected prompt: ${message}`);
		return next;
	};
	return {
		interactive: true,
		lines,
		errors,
		write: (line) => lines.push(line),
		error: (line) => errors.push(line),
		question: answer,
		secret: answer,
		openUrl: () => {},
	};
}

function login(modelRuntime: ModelRuntime, terminal: LoginTerminal) {
	return runAuthLogin([LLAMA_PROVIDER_ID], {
		modelRuntime,
		terminal,
		agentDir: "/nonexistent-agent-dir",
		cwd: "/nonexistent-cwd",
		getDeviceId: () => "device",
		signal: new AbortController().signal,
	});
}

function logout(modelRuntime: ModelRuntime) {
	const lines: string[] = [];
	const errors: string[] = [];
	const result = runAuthLogout([LLAMA_PROVIDER_ID], {
		modelRuntime,
		terminal: { write: (line) => lines.push(line), error: (line) => errors.push(line) },
		signal: new AbortController().signal,
	});
	return { result, lines, errors };
}

const storedLlamaCredential: Credential = {
	type: "api_key",
	key: "llama-test-key",
	env: { LLAMA_BASE_URL: "http://127.0.0.1:9931" },
};

// #12096: the auth CLI commands did not load built-in extensions, so llama.cpp was an unknown provider.
describe("built-in extension providers in auth CLI commands", () => {
	test("auth login reports llama.cpp as unknown without the built-in providers", async () => {
		const { modelRuntime } = await createRuntime({}, false);
		const terminal = scriptedTerminal([]);
		expect(await login(modelRuntime, terminal)).toBe(1);
		expect(terminal.errors[0]).toBe(`Unknown provider "${LLAMA_PROVIDER_ID}".`);
	});

	test("auth login stores the llama.cpp server URL and API key", async () => {
		const server = await fakeLlamaServer();
		const { credentials, modelRuntime } = await createRuntime({}, true);
		const terminal = scriptedTerminal([server.url, "llama-test-key"]);

		expect(await login(modelRuntime, terminal)).toBe(0);
		expect(terminal.errors).toEqual([]);
		expect(server.authorizations).toEqual(["Bearer llama-test-key"]);
		expect(await credentials.read(LLAMA_PROVIDER_ID)).toEqual({
			type: "api_key",
			key: "llama-test-key",
			env: { LLAMA_BASE_URL: server.url },
		});
	});

	test("auth logout removes the stored llama.cpp API key", async () => {
		const { credentials, modelRuntime } = await createRuntime({ [LLAMA_PROVIDER_ID]: storedLlamaCredential }, true);
		const { result, lines, errors } = logout(modelRuntime);

		expect(await result).toBe(0);
		expect(errors).toEqual([]);
		expect(lines).toEqual([
			"Removed stored API key for llama.cpp. Environment variables and models.json config are unchanged.",
		]);
		expect(await credentials.read(LLAMA_PROVIDER_ID)).toBeUndefined();
	});

	test("auth print-api-key reports llama.cpp as unknown without the built-in providers", async () => {
		const { modelRuntime } = await createRuntime({ [LLAMA_PROVIDER_ID]: storedLlamaCredential }, false);
		await expect(
			resolveCredentialForPrint(parseArgs(["--provider", LLAMA_PROVIDER_ID]), modelRuntime, "api_key"),
		).rejects.toThrow(`Unknown provider "${LLAMA_PROVIDER_ID}"`);
	});

	test("auth print-api-key prints the stored llama.cpp API key", async () => {
		const { modelRuntime } = await createRuntime({ [LLAMA_PROVIDER_ID]: storedLlamaCredential }, true);
		await expect(
			resolveCredentialForPrint(parseArgs(["--provider", LLAMA_PROVIDER_ID]), modelRuntime, "api_key"),
		).resolves.toBe("llama-test-key");
	});
});
