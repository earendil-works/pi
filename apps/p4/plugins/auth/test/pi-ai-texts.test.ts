// pi-ai's login texts in the person's words (`pi-ai-texts.ts`): each text the tables list becomes its own rule's
// message (no earlier rule shadows it), each pattern takes pi-ai's texts as its flows make them, a failure keeps pi-ai's
// text as its detail exactly where its rule says so, and texts the tables don't list show as said (questions, choices,
// notes) or as "The sign-in failed." with the text as the detail (failures). Pinned to pi-ai's source: every text the
// tables list, and every sample below, is found in pi-ai's OAuth flows, so a wording change in pi-ai fails here.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	FAILURES,
	type FailureRule,
	failureOf,
	NOTES,
	noteOf,
	OPTIONS,
	optionOf,
	QUESTIONS,
	questionOf,
	type TextRule,
} from "../pi-ai-texts.ts";

const PROVIDER = "Anthropic";

/** pi-ai's OAuth flows' source, by file name. */
const OAUTH = fileURLToPath(new URL("../../../../../packages/ai/src/auth/oauth/", import.meta.url));
const SOURCES = new Map(globSync("*.ts", { cwd: OAUTH }).map((file) => [file, readFileSync(OAUTH + file, "utf8")]));

/**
 * A text as one of pi-ai's flows makes it at run time, the message key it becomes, and where pi-ai writes it (a file of
 * its OAuth flows and a fragment of its source there; none: Node's own text).
 */
type Sample = { readonly said: string; readonly key: string; readonly from?: readonly [string, string] };

const QUESTION_SAMPLES: readonly Sample[] = [
	{ said: "Sign in to Radius:", key: "chooseMethod", from: ["radius.ts", "message: `Sign in to "] },
];

const NOTE_SAMPLES: readonly Sample[] = [
	{
		said: "Listening for OAuth callback on http://localhost:53693/callback",
		key: "waitingForYou",
		from: ["radius.ts", "`Listening for OAuth callback on "],
	},
	{
		said: "Listening for OpenRouter OAuth callback on http://localhost:3000/callback",
		key: "waitingForYou",
		from: ["openrouter.ts", "`Listening for OpenRouter OAuth callback on "],
	},
];

/** A failure sample: as `Sample`, and whether pi-ai's text stays as the detail. */
type FailureSample = Sample & { readonly detail: boolean };

const FAILURE_SAMPLES: readonly FailureSample[] = [
	{
		said: "The pasted callback URL must start with http://localhost:1455/auth/callback",
		key: "otherAddress",
		detail: false,
		from: ["openai-chatgpt.ts", "`The pasted callback URL must start with "],
	},
	{
		said: "Port 1455 is in use, probably by an unfinished login in another pi session or by the Codex CLI. Cancel that login and try again.",
		key: "portTaken",
		detail: false,
		from: ["openai-chatgpt.ts", " is in use, probably by an unfinished login"],
	},
	{
		said: "Device flow timed out after one or more slow_down responses. This is often caused by clock drift in WSL or VM environments. Please sync or restart the VM clock and try again.",
		key: "clockDrift",
		detail: false,
		from: ["device-code.ts", '"Device flow timed out after one or more slow_down responses.'],
	},
	{
		said: "Anthropic sign-in timed out",
		key: "slowAnswer",
		detail: false,
		from: ["callback-server.ts", " sign-in timed out`"],
	},
	{
		said: "OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL.",
		key: "noCodeSignIn",
		detail: false,
		from: [
			"openai-codex.ts",
			'"OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL."',
		],
	},
	{
		said: "Meta did not issue an API key. Complete setup at https://developers.meta.com/setup",
		key: "noApiKey",
		detail: true,
		from: ["meta.ts", "`Meta did not issue an API key."],
	},
	{
		said: "Meta session expired (status 401). Run `/login meta` to sign in again.",
		key: "notAccepted",
		detail: false,
		from: ["meta.ts", "`Meta session expired (status "],
	},
	{
		said: "Token exchange request failed. url=https://platform.claude.com/v1/oauth/token; redirect_uri=x; response_type=authorization_code; details=Error: HTTP request failed. status=400",
		key: "notCompleted",
		detail: true,
		from: ["anthropic.ts", "`Token exchange request failed. url="],
	},
	{
		said: "OpenAI Codex token exchange failed (400): invalid_grant",
		key: "notCompleted",
		detail: true,
		from: ["openai-codex.ts", "`OpenAI Codex token "],
	},
	{
		said: "OpenAI OAuth token request failed (400): invalid_grant",
		key: "notCompleted",
		detail: true,
		from: ["openai-chatgpt.ts", "`OpenAI OAuth token request failed ("],
	},
	{
		said: "OpenRouter OAuth key exchange failed (HTTP 400): bad code",
		key: "notCompleted",
		detail: true,
		from: ["openrouter.ts", "`OpenRouter OAuth key exchange failed (HTTP "],
	},
	{
		said: "Radius OAuth token request failed: invalid_grant",
		key: "notCompleted",
		detail: true,
		from: ["radius.ts", '"Radius OAuth token request failed"'],
	},
	{
		said: "Meta API key mint failed with status 500",
		key: "notCompleted",
		detail: true,
		from: ["meta.ts", "`Meta API key mint failed with status "],
	},
	{
		said: "OpenAI Codex device code request failed with status 500: down",
		key: "notStarted",
		detail: true,
		from: ["openai-codex.ts", "`OpenAI Codex device code request failed with status "],
	},
	{
		said: "OpenAI Codex device auth failed with status 500",
		key: "notStarted",
		detail: true,
		from: ["openai-codex.ts", "`OpenAI Codex device auth failed with status "],
	},
	{
		said: "Kimi Code device authorization failed with status 500",
		key: "notStarted",
		detail: true,
		from: ["kimi-coding.ts", "`Kimi Code device authorization failed with status "],
	},
	{
		said: "Kimi Code device token request failed with status 500",
		key: "notStarted",
		detail: true,
		from: ["kimi-coding.ts", "`Kimi Code device token request failed with status "],
	},
	{
		said: "Kimi Code device token request failed (status 400): invalid_request",
		key: "notStarted",
		detail: true,
		from: ["kimi-coding.ts", "`Kimi Code device token request failed (status "],
	},
	{
		said: "Meta device authorization failed with status 500",
		key: "notStarted",
		detail: true,
		from: ["meta.ts", "`Meta device authorization failed with status "],
	},
	{
		said: "Meta device token request failed with status 500",
		key: "notStarted",
		detail: true,
		from: ["meta.ts", "`Meta device token request failed with status "],
	},
	{
		said: "Radius OAuth device authorization failed: invalid_client",
		key: "notStarted",
		detail: true,
		from: ["radius.ts", '"Radius OAuth device authorization failed"'],
	},
	{
		said: "Could not load Radius OAuth config from https://radius.example: 503 down",
		key: "notStarted",
		detail: true,
		from: ["radius.ts", "`Could not load Radius OAuth config from "],
	},
	{
		said: "xAI OAuth device authorization failed (HTTP 500)",
		key: "notStarted",
		detail: true,
		from: ["xai.ts", "`xAI OAuth "],
	},
	{
		said: "Device flow failed: access_denied: The user denied the request",
		key: "notStarted",
		detail: true,
		from: ["github-copilot.ts", "`Device flow failed: "],
	},
	{
		said: "ChatGPT authorization failed: access_denied",
		key: "refused",
		detail: true,
		from: ["openai-chatgpt.ts", "`ChatGPT authorization failed: "],
	},
	{
		said: "OpenAI authorization failed: The user denied access",
		key: "refused",
		detail: true,
		from: ["callback-server.ts", " authorization failed: "],
	},
	{
		said: "Invalid device code response",
		key: "notUnderstood",
		detail: true,
		from: ["github-copilot.ts", '"Invalid device code response"'],
	},
	{
		said: 'Invalid OpenAI Codex device code response: {"user_code":"X"}',
		key: "notUnderstood",
		detail: true,
		from: ["openai-codex.ts", "`Invalid OpenAI Codex device code response: "],
	},
	{
		said: "Kimi Code token exchange response missing fields: {}",
		key: "notUnderstood",
		detail: true,
		from: ["kimi-coding.ts", " response missing fields:"],
	},
	{
		said: "Token exchange returned invalid JSON. url=https://platform.claude.com/v1/oauth/token; body=<html>",
		key: "notUnderstood",
		detail: true,
		from: ["anthropic.ts", "`Token exchange returned invalid JSON. url="],
	},
	{
		said: "xAI OAuth returned invalid JSON (HTTP 502)",
		key: "notUnderstood",
		detail: true,
		from: ["xai.ts", "`xAI OAuth returned invalid JSON (HTTP "],
	},
	{
		said: "Untrusted verification_uri in device code response",
		key: "notUnderstood",
		detail: true,
		from: ["github-copilot.ts", '"Untrusted verification_uri in device code response"'],
	},
	{
		said: "OpenAI OAuth token response has invalid access_token",
		key: "notUnderstood",
		detail: true,
		from: ["openai-chatgpt.ts", "`OpenAI OAuth token response has invalid "],
	},
	{
		said: "OpenAI OAuth grant did not include api.responses.write",
		key: "notUnderstood",
		detail: true,
		from: ["openai-chatgpt.ts", "`OpenAI OAuth grant did not include "],
	},
	// Node's own text for a fetch that reached no server.
	{ said: "fetch failed", key: "unreachable", detail: true },
];

/** The texts a table lists as whole texts, each with its rule. */
function listed<R extends TextRule>(rules: readonly R[]): (readonly [string, R])[] {
	return rules.flatMap((rule) =>
		rule.said.flatMap((said) => (typeof said === "string" ? [[said, rule] as const] : [])),
	);
}

/** The key of rule `rule`'s message. */
const keyOf = (rule: TextRule) => rule.as(PROVIDER).key;

describe("pi-ai's questions, choices and notes", () => {
	const tables = [
		["question", QUESTIONS, questionOf],
		["choice", OPTIONS, optionOf],
		["note", NOTES, noteOf],
	] as const;
	for (const [what, rules, of] of tables) {
		for (const [said, rule] of listed(rules)) {
			it(`say the ${what} "${said}" as ${keyOf(rule)}`, () => {
				assert.equal(of(said, PROVIDER)?.key, keyOf(rule));
			});
		}
	}

	for (const sample of QUESTION_SAMPLES) {
		it(`say the question "${sample.said}" as ${sample.key}`, () => {
			assert.equal(questionOf(sample.said, PROVIDER)?.key, sample.key);
		});
	}

	for (const sample of NOTE_SAMPLES) {
		it(`say the note "${sample.said}" as ${sample.key}`, () => {
			assert.equal(noteOf(sample.said, PROVIDER)?.key, sample.key);
		});
	}

	it("name the provider the form signs in to", () => {
		assert.deepEqual(questionOf("Paste the code Anthropic shows after you sign in:", "Claude")?.params, ["Claude"]);
	});

	it("leave a text they don't list as the flow said it (the MCP server's own)", () => {
		assert.equal(questionOf("Paste the address your browser ended on.", PROVIDER), undefined);
		assert.equal(optionOf("Bearer token", PROVIDER), undefined);
		assert.equal(noteOf("Finishing the sign-in…", PROVIDER), undefined);
	});
});

describe("pi-ai's failures", () => {
	for (const [said, rule] of listed<FailureRule>(FAILURES)) {
		it(`say "${said}" as ${keyOf(rule)}`, () => {
			const failure = failureOf(said, PROVIDER);
			assert.equal(failure.message.key, keyOf(rule));
			assert.equal(failure.detail, rule.detail === "shown" ? said : undefined);
		});
	}

	for (const sample of FAILURE_SAMPLES) {
		it(`say "${sample.said}" as ${sample.key}${sample.detail ? ", its text as the detail" : ""}`, () => {
			const failure = failureOf(sample.said, PROVIDER);
			assert.equal(failure.message.key, sample.key);
			assert.equal(failure.detail, sample.detail ? sample.said : undefined);
		});
	}

	it("say a state mismatch as a code from an older sign-in, naming the provider", () => {
		assert.deepEqual(failureOf("OAuth state mismatch", PROVIDER), {
			message: { namespace: "pi.auth", key: "olderCode", params: [PROVIDER] },
			detail: undefined,
		});
	});

	it("say a failure they don't list as a failed sign-in, its text kept as the detail", () => {
		assert.deepEqual(failureOf(" Unknown Anthropic login method: x ", PROVIDER), {
			message: { namespace: "pi.auth", key: "failed", params: [] },
			detail: " Unknown Anthropic login method: x ",
		});
	});
});

describe("the tables, pinned to pi-ai's source", () => {
	it("find every text they list in pi-ai's OAuth flows", () => {
		const missing = [QUESTIONS, OPTIONS, NOTES, FAILURES]
			.flatMap((rules) => listed<TextRule>(rules).map(([said]) => said))
			.filter((said) => ![...SOURCES.values()].some((source) => source.includes(said)));
		assert.deepEqual(missing, []);
	});

	it("find every sample where it says it comes from", () => {
		const samples = [...QUESTION_SAMPLES, ...NOTE_SAMPLES, ...FAILURE_SAMPLES];
		const missing = samples.filter(({ from }) => from !== undefined && !SOURCES.get(from[0])?.includes(from[1]));
		assert.deepEqual(
			missing.map(({ said }) => said),
			[],
		);
	});

	it("take a sample for every pattern", () => {
		const tables = [
			[QUESTIONS, QUESTION_SAMPLES],
			[NOTES, NOTE_SAMPLES],
			[FAILURES, FAILURE_SAMPLES],
		] as const;
		const untaken = tables.flatMap(([rules, samples]) =>
			rules.flatMap((rule: TextRule) =>
				rule.said.filter(
					(said): said is RegExp => typeof said !== "string" && !samples.some((sample) => said.test(sample.said)),
				),
			),
		);
		assert.deepEqual(untaken.map(String), []);
	});
});
