// The Google AI Ultra plan's model provider on pi-ai's real sign-in, Google's token endpoint stubbed: it signs in with
// pi's own Google client; the page gets Google's Unpaid Services notice with its link beside the address; it finishes by
// the browser's return to this machine, or by the address pasted from another device; its credential keeps the DPoP key
// in the vault through a rotation, and the nonce a refresh brought goes with the next one.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type Attempt, type AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { builtInKindOf, ModelProvider } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { type ProvidersServer, providersServer } from "./server-world.ts";

const Ultra = builtInKindOf("google-ai-ultra")!;
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "openid https://www.googleapis.com/auth/generative-language.peruserquota";

/** A token request as Google gets it: its form and its DPoP proof's key and nonce. */
type TokenRequest = { readonly form: URLSearchParams; readonly key: unknown; readonly nonce: string | undefined };

const real = globalThis.fetch;
let s: ProvidersServer;
let requests: TokenRequest[];
/** The sign-in page's address the attempt told last: the ID token repeats its nonce. */
let page: URL;

beforeEach(async () => {
	requests = [];
	globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
		if (String(input instanceof Request ? input.url : input) !== TOKEN_URL) return real(input, init);
		const [header, claims] = new Headers(init?.headers).get("dpop")!.split(".", 2).map(decoded);
		const form = new URLSearchParams(String(init?.body));
		requests.push({ form, key: header!.jwk, nonce: claims!.nonce as string | undefined });
		return answer(form);
	};
	s = await providersServer();
});

afterEach(async () => {
	globalThis.fetch = real;
	await s.close();
});

/** A token's part `part`, read. */
function decoded(part: string): Record<string, unknown> {
	return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

/** Google's answer to token request `form`: tokens that expire at once, so every request auth refreshes. */
function answer(form: URLSearchParams): Response {
	if (form.get("grant_type") === "refresh_token") {
		const n = requests.length;
		return Response.json({ access_token: `access-${n}`, expires_in: 1 }, { headers: { "dpop-nonce": `nonce-${n}` } });
	}
	const claims = {
		iss: "https://accounts.google.com",
		aud: page.searchParams.get("client_id"),
		nonce: page.searchParams.get("nonce"),
		exp: Math.floor(Date.now() / 1000) + 3600,
	};
	return Response.json({
		access_token: "access-0",
		refresh_token: "refresh-0",
		expires_in: 1,
		scope: SCOPE,
		id_token: `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.`,
	});
}

/**
 * Signs a new person in: the attempt as it waited for them, and its id once done. `finish` brings the address Google
 * sends the browser to back: loaded on this machine (`browser`), or pasted (`paste`).
 */
async function signIn(finish: "browser" | "paste") {
	const person = await s.person("Ann");
	const { waiting, attempt } = await s.signInAs(person, async (sign, ctx) => {
		const attempt: AttemptId = await sign.start({ flow: flowOf(Ultra), method: "oauth" }, ctx);
		const waiting = await until(
			sign.attempt,
			(value) => value?.attempt === attempt && (value.status !== "working" || value.prompt !== null),
			within("the sign-in's question", context),
		);
		assert.ok(waiting?.status === "working" && waiting.prompt?.type === "manual_code");
		const told = waiting.notices[0];
		assert.ok(told?.type === "auth_url");
		page = new URL(told.url);
		const back = new URL(page.searchParams.get("redirect_uri")!);
		back.searchParams.set("state", page.searchParams.get("state")!);
		back.searchParams.set("code", "4/code");
		if (finish === "paste") await sign.answer({ prompt: waiting.prompt.prompt, value: back.href }, ctx);
		else assert.equal((await real(back)).status, 200);
		const ended = await until(
			sign.attempt,
			(value) => value?.attempt === attempt && value.status !== "working",
			within("the sign-in's end", context),
		);
		assert.equal(ended?.status, "done", JSON.stringify(ended));
		return { waiting: waiting as Extract<Attempt, { status: "working" }>, attempt };
	});
	return { person, waiting, attempt };
}

describe("signing in to the Google AI Ultra plan", () => {
	it("shows Google's address, then its Unpaid Services notice with the link, and waits for the return to this machine", async () => {
		const { waiting } = await signIn("browser");
		assert.deepEqual(waiting.notices.slice(1), [
			{
				type: "info",
				said: {
					kind: "theirs",
					text: "Requests on the Google AI Ultra plan follow Google's Unpaid Services terms: Google may log and review prompts and responses.",
				},
				links: [{ label: "Unpaid Services terms", url: "https://ai.google.dev/gemini-api/terms#unpaid-services" }],
			},
		]);
		assert.ok(waiting.prompt?.type === "manual_code");
		assert.deepEqual(waiting.prompt.said, { kind: "known", key: "pasteAddress" });
		// The address the page checks: a browser elsewhere is asked to paste it.
		assert.match(waiting.prompt.returnTo ?? "", /^http:\/\/127\.0\.0\.1:\d+\/oauth2callback$/);
	});

	it("finishes by the address pasted from another device, with pi's own Google client", async () => {
		await signIn("paste");
		assert.equal(requests[0]?.form.get("code"), "4/code");
		const pi = readFileSync(
			new URL("../../../../../packages/coding-agent/src/core/client-identity.ts", import.meta.url),
			"utf8",
		);
		assert.equal(requests[0]?.form.get("client_id"), /clientId: "([^"]+)"/.exec(pi)?.[1]);
		assert.equal(requests[0]?.form.get("client_secret"), /clientSecret: "([^"]+)"/.exec(pi)?.[1]);
	});
});

describe("its stored credential", () => {
	it("keeps its DPoP key through rotations, and a refresh's nonce for the next one", async () => {
		const { person, attempt } = await signIn("paste");
		const made = await s.things.make(
			{
				kind: Ultra.name,
				name: "Ultra",
				workspace: s.pi,
				input: { attempt },
				by: { kind: "person", person: person.person },
			},
			context,
		);
		const provider = ids.thing(made, ModelProvider);
		const store = await s.host.get(ModelProviderStore, {}, context);
		const auths = [await store.authorize({ provider }, context), await store.authorize({ provider }, context)];
		const [exchange, first, second] = requests;
		assert.deepEqual(
			auths.map(({ auth }) => auth.headers),
			[{ Authorization: "Bearer access-2" }, { Authorization: "Bearer access-3" }],
		);
		assert.ok(exchange?.key, "the exchange supplied a proof key");
		assert.deepEqual([first?.key, second?.key], [exchange.key, exchange.key]);
		assert.deepEqual([first?.nonce, second?.nonce], [undefined, "nonce-2"]);
		assert.equal(second?.form.get("refresh_token"), "refresh-0");
	});
});
