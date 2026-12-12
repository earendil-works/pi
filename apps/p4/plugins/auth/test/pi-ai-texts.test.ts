// pi-ai's login texts in the person's words (`pi-ai-texts.ts`), site by site (`pi-ai-sites.ts`): each text pi-ai makes
// becomes its message (a note that only repeats the step above left out), a failure said for what its flow asked to
// paste (a code alone only in Anthropic's copy-code sign-in); a failure's text leaves the server only as far as its
// entry matches it (no server's body: a token endpoint's never reaches a page); Try again repeats the person's way
// only after a failure that way may survive; texts no table lists are another flow's, shown as said. Pinned to pi-ai's
// source both ways: every site's whole expression is found in its file and its text fits that expression's literal,
// every table entry is made by a site, and every failure pi-ai's OAuth flows throw is a site or named as one no
// sign-in reaches, so a changed or new text fails here instead of reaching the page raw. Copilot's device flow runs
// for real, on stubbed answers from GitHub.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { AuthEvent, AuthPrompt } from "@earendil-works/p4/v1";
import { loadProvider } from "@earendil-works/p4/v1/server";
import {
	FAILURES,
	failureOf,
	NOTES,
	noteOf,
	OPTIONS,
	optionOf,
	type Pasted,
	pastedOf,
	placeholderOf,
	publicText,
	QUESTIONS,
	questionOf,
	signInFailure,
} from "../pi-ai-texts.ts";
import { DYNAMIC, FLOW_FILES, OUTSIDE_TEXTS, SITES, type Site, UNREACHED } from "./pi-ai-sites.ts";

const PROVIDER = "Anthropic";

/** What a server answered, in the sites' texts: it must never leave the server. */
const SECRET = "tok-SECRET";

/** pi-ai's source, by file under `packages/ai/src/`. */
const SOURCE = fileURLToPath(new URL("../../../../../packages/ai/src/", import.meta.url));
const SOURCES: ReadonlyMap<string, string> = new Map(
	[
		...new Set([...FLOW_FILES, ...SITES.flatMap((site) => [site.file, ...(site.with ?? []).map(([file]) => file)])]),
	].map((file) => [file, readFileSync(SOURCE + file, "utf8")]),
);

/** The key the form says for `text` of `kind` (a failure after the flow asked to paste `pasted`); `hidden` for none. */
function keyOf(kind: Site["kind"], text: string, pasted: Pasted): string | undefined {
	switch (kind) {
		case "question":
			return questionOf(text, PROVIDER)?.key;
		case "option":
			return optionOf(text)?.key;
		case "note": {
			const note = noteOf(text, PROVIDER);
			return note === "hidden" ? "hidden" : note?.key;
		}
		case "failure":
			return failureOf(text, PROVIDER, pasted)?.message.key;
	}
}

describe("pi-ai's texts, site by site", () => {
	for (const site of SITES) {
		it(`say ${site.file}'s "${site.said}" as ${site.key}`, () => {
			assert.equal(keyOf(site.kind, site.said, site.pasted ?? "address"), site.key);
		});
	}

	for (const text of OUTSIDE_TEXTS) {
		it(`say "${text.said}", from outside pi-ai's source, as ${text.key}`, () => {
			assert.equal(keyOf(text.kind, text.said, "address"), text.key);
		});
	}

	it("name the provider the form signs in to", () => {
		assert.deepEqual(questionOf("Paste the code Anthropic shows after you sign in:", "Claude")?.params, ["Claude"]);
		assert.deepEqual(failureOf("Missing authorization code", "Claude", "code")?.message.params, ["Claude"]);
	});

	it("leave a text no table lists as the flow said it (the MCP server's own)", () => {
		assert.equal(questionOf("Paste the address your browser ended on.", PROVIDER), undefined);
		assert.equal(optionOf("Bearer token"), undefined);
		assert.equal(noteOf("Finishing the sign-in…", PROVIDER), undefined);
		assert.equal(
			failureOf(
				"Pi couldn't complete the server's sign-in. A pasted address must be the whole address.",
				PROVIDER,
				"address",
			),
			undefined,
		);
	});

	it("leave out pi-ai's technical placeholders, keep an example the person reads", () => {
		assert.equal(placeholderOf("Paste the code Anthropic shows after you sign in:", "code#state"), undefined);
		assert.equal(
			placeholderOf(
				"Complete login in your browser, or paste the final redirect URL here:",
				"http://127.0.0.1:1455/auth/callback",
			),
			undefined,
		);
		assert.equal(
			placeholderOf("GitHub Enterprise URL/domain (blank for github.com)", "company.ghe.com"),
			"company.ghe.com",
		);
		assert.equal(placeholderOf("Paste the address your browser ended on.", "https://…"), "https://…");
	});
});

describe("what a flow asked to paste", () => {
	const notes = (file: string) =>
		SITES.filter((site) => site.kind === "note" && site.file === file && site.key === "hidden");

	it("is a code alone after Anthropic's copy-code note, an address after any other", () => {
		assert.equal(
			pastedOf(["Complete login in your browser, then copy the code Anthropic shows and paste it here."]),
			"code",
		);
		for (const site of SITES.filter(
			(site) => site.kind === "note" && site.key === "hidden" && site.said.includes("redirect URL"),
		)) {
			assert.equal(pastedOf([site.said]), "address", site.file);
		}
		assert.equal(pastedOf([]), "address");
	});

	it("says ChatGPT's old or code-less return address in address words, never to paste a code (Astra)", () => {
		const chatGpt = pastedOf(notes("auth/oauth/openai-chatgpt.ts").map((site) => site.said));
		assert.equal(chatGpt, "address");
		assert.equal(failureOf("OAuth state mismatch", "OpenAI", chatGpt)?.message.key, "olderAddress");
		assert.equal(failureOf("Missing authorization code", "OpenAI", chatGpt)?.message.key, "noCodeInAddress");
		assert.equal(
			failureOf("Paste the full callback URL from the browser", "OpenAI", chatGpt)?.message.key,
			"wholeAddress",
		);
	});

	it("says Anthropic's copy-code failures in code words", () => {
		assert.equal(failureOf("OAuth state mismatch", PROVIDER, "code")?.message.key, "olderCode");
		assert.equal(failureOf("Missing authorization code", PROVIDER, "code")?.message.key, "noCode");
	});
});

describe("a failure's text leaving the server", () => {
	for (const site of SITES.filter((site) => site.kind === "failure")) {
		it(`passes on ${site.file}'s "${site.said}" without a server's answer, still said as ${site.key}`, () => {
			const sent = publicText(site.said);
			assert.ok(!sent.includes(SECRET), sent);
			const failure = failureOf(sent, PROVIDER, site.pasted ?? "address");
			assert.equal(failure?.message.key, site.key);
			assert.ok(!(failure?.detail ?? "").includes(SECRET));
		});
	}

	it("keeps a token endpoint's serialized response on the server (Astra: Codex's missing fields)", () => {
		const said = "OpenAI Codex token exchange response missing fields: {}";
		assert.equal(publicText(said), "OpenAI Codex token exchange response missing fields");
		assert.equal(
			failureOf(said, "OpenAI Codex", "address")?.detail,
			"OpenAI Codex token exchange response missing fields",
		);
	});

	it("keeps Kimi's sign-in poll's serialized answer on the server (Astra: the poll, not the exchange)", () => {
		const said = "Kimi Code token poll response missing fields: {}";
		assert.equal(publicText(said), "Kimi Code token poll response missing fields");
		assert.equal(failureOf(publicText(said), "Kimi For Coding", "address")?.message.key, "notUnderstood");
	});

	it("keeps GitHub's status whatever its reason phrase, never what follows (Astra: a teapot)", () => {
		const said = "418 I'm a teapot: {}";
		assert.equal(publicText(said), "418");
		assert.equal(failureOf(publicText(said), "GitHub Copilot", "address")?.message.key, "notCompleted");
	});

	it("passes on a failure no table lists as it is (another flow's own words)", () => {
		assert.equal(publicText("The server refused the sign-in."), "The server refused the sign-in.");
	});
});

describe("a pi-ai login's failure, as its flow ends with it", () => {
	it("is pi-ai's text as far as a rule passes it", () => {
		assert.equal(signInFailure(new Error("Missing authorization code")).message, "Missing authorization code");
		assert.equal(
			signInFailure(new Error(`Meta API key mint failed with status 500: ${SECRET}`)).message,
			"Meta API key mint failed with status 500",
		);
	});

	it("is general words with at most the status a text no rule takes held, never its text (Astra)", () => {
		for (const [said, sent] of [
			[`418 I'm a teapot ${SECRET}`, "HTTP 418"],
			[`Something failed. status=502; body=${SECRET}`, "HTTP 502"],
			[`Something failed (HTTP 503): ${SECRET}`, "HTTP 503"],
			[`Something failed (status 400): ${SECRET}`, "HTTP 400"],
			["Unexpected end of JSON input", ""],
			[`Token ${SECRET} is 12345 long`, ""],
		] as const) {
			assert.equal(signInFailure(new Error(said)).message, sent, said);
		}
		assert.equal(signInFailure("not an Error").message, "");
	});

	it("says a status alone as a failed sign-in, the status its detail", () => {
		assert.deepEqual(failureOf("HTTP 418", PROVIDER, "address"), {
			message: { namespace: "pi.auth", key: "failed", params: [] },
			detail: "HTTP 418",
			retry: "choose",
		});
	});
});

describe("what Try again does", () => {
	it("repeats the person's way after a wrong or old paste or the moment's", () => {
		for (const said of [
			"OAuth state mismatch",
			"Missing authorization code",
			"Device flow timed out",
			"Login cancelled",
		]) {
			assert.equal(failureOf(said, PROVIDER, "code")?.retry, "same", said);
		}
	});

	it("asks again when the way itself failed or another way may work (Astra: Codex's device code not enabled)", () => {
		for (const said of [
			"OpenAI Codex device code login is not enabled for this server. Use browser login or verify the server URL.",
			"OAuth callback did not complete.",
			"OpenRouter sign-in timed out",
			"OpenAI Codex device code request failed with status 500",
			"fetch failed",
		]) {
			assert.equal(failureOf(said, PROVIDER, "address")?.retry, "choose", said);
		}
	});
});

/** Copilot's login on `answers` for GitHub's endpoints (by path), the failure's text it ends with. */
async function copilotFailure(answers: (path: string) => Response): Promise<string> {
	const oauth = (await loadProvider("github-copilot"))?.auth.oauth;
	assert.ok(oauth !== undefined);
	const real = globalThis.fetch;
	globalThis.fetch = async (input: string | URL | Request) =>
		answers(new URL(input instanceof Request ? input.url : input).pathname);
	try {
		await oauth.login({
			signal: AbortSignal.timeout(60_000),
			notify: (_event: AuthEvent) => {},
			prompt: async (_prompt: AuthPrompt) => "",
		});
	} catch (error) {
		return (error as Error).message;
	} finally {
		globalThis.fetch = real;
	}
	assert.fail("the login succeeded");
}

/** GitHub's device code, then `token` for every poll. */
const deviceThen = (token: () => Response) => (path: string) =>
	path === "/login/device/code"
		? Response.json({
				device_code: "device",
				user_code: "ABCD-1234",
				verification_uri: "https://github.com/login/device",
				expires_in: 30,
				interval: 1,
			})
		: token();

describe("Copilot's device flow, driven", () => {
	it("says a denied device code as declined (Astra)", async () => {
		const said = await copilotFailure(deviceThen(() => Response.json({ error: "access_denied" })));
		assert.equal(failureOf(publicText(said), "GitHub Copilot", "address")?.message.key, "declined");
	});

	it("says an expired device code as run out (Astra)", async () => {
		const said = await copilotFailure(deviceThen(() => Response.json({ error: "expired_token" })));
		assert.equal(failureOf(publicText(said), "GitHub Copilot", "address")?.message.key, "codeRanOut");
	});

	it("keeps GitHub's status, never its body, and the body never decides the failure (Astra: a 503)", async () => {
		const said = await copilotFailure(
			() => new Response(`upstream sign-in timed out ${SECRET}`, { status: 503, statusText: "Service Unavailable" }),
		);
		const failure = failureOf(publicText(said), "GitHub Copilot", "address");
		assert.equal(failure?.message.key, "notCompleted");
		assert.equal(failure?.detail, "503");
	});
});

/** The sites whose expression `sources` no longer hold, each as its file and text. */
function unpinned(sources: ReadonlyMap<string, string>): string[] {
	return SITES.filter((site) =>
		[[site.file, site.source] as const, ...(site.with ?? [])].some(
			([file, source]) => !(sources.get(file) ?? "").includes(source),
		),
	).map((site) => `${site.file}: ${site.said}`);
}

describe("the sites, pinned to pi-ai's source", () => {
	it("find every site's whole expression in its file", () => {
		assert.deepEqual(unpinned(SOURCES), []);
	});

	it("fail when a text changes inside its literal (Astra: Anthropic's question extended, Radius's colon)", () => {
		const changed = new Map(SOURCES);
		const edit = (file: string, from: string, to: string) => {
			const source = changed.get(file)!;
			assert.ok(source.includes(from));
			changed.set(file, source.replace(from, to));
		};
		edit(
			"auth/oauth/anthropic.ts",
			'message: "Select Anthropic login method:"',
			'message: "Select Anthropic login method: choose one"',
		);
		// biome-ignore lint/suspicious/noTemplateCurlyInString: pi-ai's source, quoted.
		edit("auth/oauth/radius.ts", "`Sign in to ${options.name}:`", "`Sign in to ${options.name}?`");
		assert.deepEqual(unpinned(changed), [
			"auth/oauth/anthropic.ts: Select Anthropic login method:",
			"auth/oauth/radius.ts: Sign in to Radius:",
		]);
	});

	it("make each site's text from its expression's literal", () => {
		const misfits = SITES.filter(
			(site) => !new RegExp(`^${lastLiteral(site.source)}${site.with === undefined ? "$" : ""}`).test(site.said),
		);
		assert.deepEqual(
			misfits.map((site) => `${site.file}: ${site.said}`),
			[],
		);
	});

	it("make every text and pattern the tables list at some site", () => {
		const texts = [...SITES, ...OUTSIDE_TEXTS].map((site) => site.said);
		const unmade = [QUESTIONS, OPTIONS, NOTES, FAILURES].flatMap((rules) =>
			rules.flatMap((rule) =>
				rule.said.filter((known) =>
					typeof known === "string" ? !texts.includes(known) : !texts.some((text) => known.test(text)),
				),
			),
		);
		assert.deepEqual(unmade.map(String), []);
	});

	it("take every failure pi-ai's OAuth flows throw: a site of it, or named as one no sign-in reaches", () => {
		assert.deepEqual(untaken(SOURCES), []);
	});

	it("fail when a flow throws a failure no site takes (a new literal)", () => {
		const added = new Map(SOURCES);
		added.set(
			"auth/oauth/anthropic.ts",
			`${SOURCES.get("auth/oauth/anthropic.ts")!}\nthrow new Error("Anthropic is out of tea");\n`,
		);
		assert.deepEqual(untaken(added), [`auth/oauth/anthropic.ts: ${patternOf("Anthropic is out of tea")}`]);
	});

	it("fail when a flow throws a failure whose text no literal gives, unless it is named with why (Astra: a reason in a variable)", () => {
		const added = new Map(SOURCES);
		const source = SOURCES.get("auth/oauth/anthropic.ts")!;
		const at = source.indexOf("\tconst parsed = parseAuthorizationInput(input);");
		assert.ok(at > 0);
		added.set(
			"auth/oauth/anthropic.ts",
			`${source.slice(0, at)}\tconst reason = "Please enter a code.";\n\tif (!input.trim()) throw new Error(reason);\n${source.slice(at)}`,
		);
		assert.deepEqual(untaken(added), ["auth/oauth/anthropic.ts: new Error(reason)"]);
	});
});

/**
 * The failures `sources`' OAuth flows make that nothing takes: a literal no site or `UNREACHED` entry gives (as its
 * pattern), or a failure made from no literal (a thrown value, a text from elsewhere) `DYNAMIC` doesn't name.
 */
function untaken(sources: ReadonlyMap<string, string>): string[] {
	return FLOW_FILES.flatMap((file) => {
		const literals = new Set([
			...SITES.filter((site) => site.file === file && site.kind === "failure").map((site) =>
				lastLiteral(site.source),
			),
			...UNREACHED.filter(([at]) => at === file).map(([, source]) => lastLiteral(source)),
		]);
		// Each named failure takes one site: a second one of the same expression needs its own entry.
		const named = DYNAMIC.filter(([at]) => at === file).map(([, made]) => made);
		return thrown(sources.get(file)!)
			.filter((made) => {
				if (made.kind === "literal") return !literals.has(made.literal);
				const at = named.indexOf(made.made);
				if (at >= 0) named.splice(at, 1);
				return at < 0;
			})
			.map((made) => `${file}: ${made.kind === "literal" ? made.literal : made.made}`);
	});
}

/** A failure a flow makes: from one literal (as its pattern), or from anything else (the expression, as written). */
type Thrown =
	| { readonly kind: "literal"; readonly literal: string }
	| { readonly kind: "dynamic"; readonly made: string };

/**
 * Every failure `source` makes, at every syntax that makes one: an `Error`'s text, a Radius response error's words, a
 * device poll's `failed` message, a poller's `…_MESSAGE` constant, and a `throw` of anything but a new `Error` or a
 * Radius response error (each one literal, or the expression as written, whitespace folded).
 */
function thrown(source: string): Thrown[] {
	const found: Thrown[] = [];
	const made = (start: number, stops: string, shown: (expression: string) => string) => {
		// A call's arguments may end with a comma.
		const expression = expressionAt(source, start, stops).trim().replace(/,$/, "");
		const literal = wholeLiteral(expression);
		found.push(
			literal === undefined
				? { kind: "dynamic", made: shown(expression.replace(/\s+/g, " ")) }
				: { kind: "literal", literal },
		);
	};
	for (const match of source.matchAll(/\bnew Error\(/g))
		made(match.index + match[0].length, ")", (e) => `new Error(${e})`);
	for (const match of source.matchAll(/\breadOAuthResponseError\(response, /g))
		made(match.index + match[0].length, ")", (e) => `readOAuthResponseError(response, ${e})`);
	for (const match of source.matchAll(/status: "failed",\s*message: /g))
		made(match.index + match[0].length, ",}", (e) => `{ status: "failed", message: ${e} }`);
	for (const match of source.matchAll(/const [A-Z_]+_MESSAGE =\s*/g))
		made(match.index + match[0].length, ";", (e) => e);
	for (const match of source.matchAll(/\bthrow (?!new Error\(|await readOAuthResponseError\()/g)) {
		const expression = expressionAt(source, match.index + match[0].length, ";")
			.trim()
			.replace(/\s+/g, " ");
		found.push({ kind: "dynamic", made: `throw ${expression}` });
	}
	return found;
}

/** The expression from `at` up to the first of `stops` outside brackets and literals, or its enclosing bracket's end. */
function expressionAt(source: string, at: number, stops: string): string {
	let depth = 0;
	let i = at;
	while (i < source.length) {
		const c = source[i]!;
		if (c === '"' || c === "'" || c === "`") {
			i = (c === "`" ? template(source, i) : quoted(source, i))[1];
			continue;
		}
		if (depth === 0 && stops.includes(c)) break;
		if ("([{".includes(c)) depth++;
		if (")]}".includes(c)) {
			if (depth === 0) break;
			depth--;
		}
		i++;
	}
	return source.slice(at, i);
}

/** `expression` as the pattern of its texts when it is one literal and nothing else, else `undefined`. */
function wholeLiteral(expression: string): string | undefined {
	const c = expression[0];
	if (c !== '"' && c !== "'" && c !== "`") return undefined;
	const [pattern, end] = c === "`" ? template(expression, 0) : quoted(expression, 0);
	return end === expression.length ? pattern : undefined;
}

/**
 * The last literal `source` holds (a string, or a template with its placeholders), as a pattern of the texts it makes:
 * a template's `${…}` any text.
 */
function lastLiteral(source: string): string {
	let last = "";
	let at = 0;
	while (at < source.length) {
		const c = source[at]!;
		if (c === '"' || c === "'") [last, at] = quoted(source, at);
		else if (c === "`") [last, at] = template(source, at);
		else at++;
	}
	return last;
}

/** The quoted string at `at` as a pattern, and where it ends. */
function quoted(source: string, at: number): [string, number] {
	const quote = source[at];
	let text = "";
	let i = at + 1;
	while (source[i] !== quote) {
		text += source[i] === "\\" ? source[++i] : source[i];
		i++;
	}
	return [patternOf(text), i + 1];
}

/** The template at `at` as a pattern (each placeholder any text), and where it ends. */
function template(source: string, at: number): [string, number] {
	let pattern = "";
	let i = at + 1;
	while (source[i] !== "`") {
		if (source[i] === "\\") {
			pattern += patternOf(source[i + 1]!);
			i += 2;
		} else if (source[i] === "$" && source[i + 1] === "{") {
			i = placeholderEnd(source, i + 2);
			pattern += "[\\s\\S]*?";
		} else {
			pattern += patternOf(source[i]!);
			i++;
		}
	}
	return [pattern, i + 1];
}

/** Where the placeholder whose expression starts at `at` ends (past its `}`), over nested strings and templates. */
function placeholderEnd(source: string, at: number): number {
	let depth = 1;
	let i = at;
	while (depth > 0) {
		const c = source[i]!;
		if (c === "`") i = template(source, i)[1];
		else if (c === '"' || c === "'") i = quoted(source, i)[1];
		else {
			if (c === "{") depth++;
			if (c === "}") depth--;
			i++;
		}
	}
	return i;
}

/** `text` as a pattern matching itself. */
function patternOf(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
