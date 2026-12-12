// pi-ai's login texts in the person's words: the model providers' OAuth flows ask, tell and fail in pi-ai's English
// (the coding agent's terminal reads the same texts, so pi-ai keeps them), and the sign-in form shows each known one as
// one of Auth's messages, the provider named by the form. A question, choice or note not listed shows as the flow said it
// (another flow's own words, the MCP server's); a failure not listed says the sign-in failed, the flow's text kept below
// as its detail. The tables list pi-ai's texts as its source writes them: `test/pi-ai-texts.test.ts` checks each against
// pi-ai's source, so a changed text fails a test instead of falling through.

import type { MessageData } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** pi-ai's texts, each a whole text or a pattern, and the message they become, given the provider's name. */
export type TextRule = {
	readonly said: readonly (string | RegExp)[];
	readonly as: (provider: string) => MessageData;
};

/**
 * A failure's rule: as a `TextRule`, and whether pi-ai's text stays below the message as its detail (`shown`: it
 * carries what the provider answered, which helps whoever looks into it; `hidden`: it says nothing more).
 */
export type FailureRule = TextRule & { readonly detail: "shown" | "hidden" };

/** A failure as the person reads it: the message, and pi-ai's text below it when kept. */
export type Failure = { readonly message: MessageData; readonly detail: string | undefined };

/** The questions pi-ai's flows ask (a prompt's message). */
export const QUESTIONS: readonly TextRule[] = [
	{
		said: ["Select Anthropic login method:", "Select OpenAI Codex login method:", /^Sign in to .+:$/],
		as: () => messages.message("chooseMethod"),
	},
	{
		said: ["GitHub Enterprise URL/domain (blank for github.com)"],
		as: () => messages.message("enterpriseAddress"),
	},
	{
		said: ["Paste the code Anthropic shows after you sign in:"],
		as: (provider) => messages.message("pasteProviderCode", provider),
	},
	{
		said: [
			"Complete login in your browser, or paste the authorization code / redirect URL here:",
			"Complete login in your browser, or paste the final redirect URL here:",
			"Complete sign-in in your browser, or paste the authorization code / redirect URL here:",
		],
		as: () => messages.message("pasteAddress"),
	},
];

/** The choices of pi-ai's questions (an option's label). */
export const OPTIONS: readonly TextRule[] = [
	{
		said: ["Browser login (default)", "Sign in with browser (recommended)"],
		as: () => messages.message("withBrowser"),
	},
	{ said: ["Copy code login (headless)"], as: () => messages.message("pasteCode") },
	{
		said: ["Device code login (headless)", "Sign in with device code (when signing in from another device)"],
		as: () => messages.message("codeElsewhere"),
	},
];

/** What pi-ai's flows tell on the way (an address's instructions, progress, information). */
export const NOTES: readonly TextRule[] = [
	{
		said: ["Complete login in your browser, then copy the code Anthropic shows and paste it here."],
		as: (provider) => messages.message("copyProviderCode", provider),
	},
	{
		said: [
			"Complete login in your browser. If the browser is on another machine, paste the final redirect URL here.",
			"A browser window should open. Complete login to finish.",
			"Complete sign-in in your browser. If the callback does not complete, paste the final redirect URL here.",
			"Complete sign-in in your browser. If the browser is on another machine, paste the final redirect URL here.",
			"Continue in your browser.",
		],
		as: (provider) => messages.message("signInThere", provider),
	},
	{
		said: ["Exchanging authorization code for tokens...", "Exchanging authorization code for an API key..."],
		as: () => messages.message("finishing"),
	},
	{ said: [/^Listening for (OpenRouter )?OAuth callback on /], as: () => messages.message("waitingForYou") },
	{ said: ["Enabling models..."], as: () => messages.message("enablingModels") },
	{
		said: ["Enabling Meta Model API access..."],
		as: (provider) => messages.message("enablingAccess", provider),
	},
];

/**
 * How pi-ai's flows fail (an error's message), first match wins: the specific texts before the patterns that would
 * also take them (a GitHub Enterprise address before "Invalid …", Radius's device start before "… authorization
 * failed: …").
 */
export const FAILURES: readonly FailureRule[] = [
	{
		said: ["OAuth state mismatch", "State mismatch", "Sign-in state mismatch"],
		as: (provider) => messages.message("olderCode", provider),
		detail: "hidden",
	},
	{
		said: ["Missing authorization code"],
		as: (provider) => messages.message("noCode", provider),
		detail: "hidden",
	},
	{
		said: ["Paste the full callback URL from the browser", "Missing OAuth state"],
		as: () => messages.message("wholeAddress"),
		detail: "hidden",
	},
	{
		said: [/^The pasted callback URL must start with /],
		as: () => messages.message("otherAddress"),
		detail: "hidden",
	},
	{
		said: [/^Port \d+ is in use/],
		as: (provider) => messages.message("portTaken", provider),
		detail: "hidden",
	},
	{
		said: ["Invalid GitHub Enterprise URL/domain"],
		as: () => messages.message("notEnterprise"),
		detail: "hidden",
	},
	{
		said: [/^Device flow timed out after one or more slow_down responses/],
		as: (provider) => messages.message("clockDrift", provider),
		detail: "hidden",
	},
	{
		said: [
			"Device flow timed out",
			"Kimi Code device authorization expired. Please restart login.",
			"xAI device code expired",
			"Device authorization expired.",
			"Meta device authorization expired. Please restart login.",
		],
		as: () => messages.message("codeRanOut"),
		detail: "hidden",
	},
	{
		said: [
			"Kimi Code login was denied.",
			"xAI device authorization was denied",
			"Device authorization was denied.",
			"Meta login was denied.",
		],
		as: (provider) => messages.message("declined", provider),
		detail: "hidden",
	},
	{ said: ["Login cancelled"], as: () => messages.message("cancelled"), detail: "hidden" },
	{
		said: [/^.+ sign-in timed out$/, "OpenRouter OAuth token exchange timed out"],
		as: (provider) => messages.message("slowAnswer", provider),
		detail: "hidden",
	},
	{
		said: ["OAuth callback did not complete."],
		as: (provider) => messages.message("noReturn", provider),
		detail: "hidden",
	},
	{
		said: [/^OpenAI Codex device code login is not enabled for this server/],
		as: (provider) => messages.message("noCodeSignIn", provider),
		detail: "hidden",
	},
	{
		said: [/^Meta did not issue an API key\./],
		as: (provider) => messages.message("noApiKey", provider),
		detail: "shown",
	},
	// Its text tells the coding agent's command to run.
	{
		said: [/^Meta session expired /],
		as: (provider) => messages.message("notAccepted", provider),
		detail: "hidden",
	},
	{
		said: [
			/^Token exchange request failed\./,
			/^OpenAI Codex token exchange failed /,
			/^OpenAI OAuth token request failed /,
			/^OpenRouter OAuth key exchange failed /,
			/^Radius OAuth token request failed/,
			/^Meta API key mint failed /,
		],
		as: (provider) => messages.message("notCompleted", provider),
		detail: "shown",
	},
	{
		said: [
			/^OpenAI Codex device code request failed /,
			/^OpenAI Codex device auth failed /,
			/^Kimi Code device authorization failed /,
			/^Kimi Code device token request failed /,
			/^Meta device authorization failed /,
			/^Meta device token request failed /,
			/^Radius OAuth device authorization failed/,
			/^Could not load Radius OAuth config /,
			/^xAI OAuth .+ failed \(HTTP /,
			/^Device flow failed: /,
		],
		as: (provider) => messages.message("notStarted", provider),
		detail: "shown",
	},
	{
		said: [/^[^:]+ authorization failed: /],
		as: (provider) => messages.message("refused", provider),
		detail: "shown",
	},
	{
		said: [
			/^Invalid /,
			/ response missing fields/,
			/ returned invalid JSON/,
			/^Untrusted verification/,
			"Failed to extract accountId from token",
			"OpenAI OAuth token response must be an object",
			/^OpenAI OAuth token response has invalid /,
			"OpenAI OAuth token response did not contain an ID token",
			"OpenAI OAuth registration callback did not contain an issued client ID",
			/^OpenAI OAuth grant did not include /,
			'OpenRouter OAuth response carries no "key"',
			"Radius OAuth device authorization response is missing required fields",
		],
		as: (provider) => messages.message("notUnderstood", provider),
		detail: "shown",
	},
	// Node's own text for a request that reached no server (pi-ai's fetch).
	{
		said: [/^fetch failed$/],
		as: (provider) => messages.message("unreachable", provider),
		detail: "shown",
	},
];

/** Question `said` in the person's words, asked for `provider`; `undefined`: show it as the flow said it. */
export function questionOf(said: string, provider: string): MessageData | undefined {
	return ruleOf(QUESTIONS, said)?.as(provider);
}

/** Choice `said` in the person's words; `undefined`: show it as the flow said it. */
export function optionOf(said: string, provider: string): MessageData | undefined {
	return ruleOf(OPTIONS, said)?.as(provider);
}

/** Note `said` in the person's words, told for `provider`; `undefined`: show it as the flow said it. */
export function noteOf(said: string, provider: string): MessageData | undefined {
	return ruleOf(NOTES, said)?.as(provider);
}

/** Failure `said` in the person's words, for `provider`: a known one's message, else that the sign-in failed. */
export function failureOf(said: string, provider: string): Failure {
	const rule = ruleOf(FAILURES, said);
	if (rule === undefined) return { message: messages.message("failed"), detail: said };
	return { message: rule.as(provider), detail: rule.detail === "shown" ? said : undefined };
}

/** The first of `rules` that has `said`, as a whole text or a pattern. */
function ruleOf<R extends TextRule>(rules: readonly R[], said: string): R | undefined {
	const text = said.trim();
	return rules.find((rule) =>
		rule.said.some((known) => (typeof known === "string" ? known === text : known.test(text))),
	);
}
