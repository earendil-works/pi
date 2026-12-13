// The login import card (`import-logins.tsx`) in a browser, on the home app of a fresh Pi with every built-in plugin,
// the server's machine a stand-in (`environment.ts`: a key in the login shell's startup file, one in the server's own
// environment, and pi's auth.json with a key and a subscription): the owner looks, gets a row per distinct key with
// where it was and its last four characters, never a secret, every row ticked (two different OpenAI keys are two rows),
// the login shell's variable's named by it and said to follow it, the server's own variable's and auth.json's said to
// be copies, the subscription not offered; imports them, and Pi has a login of each provider, so the
// first-login card goes; looking again offers the same rows ticked the same way; a member present in Pi gets no card.
// Desktop and phone.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { BUILT_IN_MODEL_PROVIDERS, BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	person,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { standIn } from "./environment.ts";

let dir: string;
let restore: () => void;

before(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-page-"));
	const home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	await writeFile(
		join(home, ".pi", "agent", "auth.json"),
		JSON.stringify({
			openai: { type: "api_key", key: "sk-openai-5678" },
			anthropic: { type: "oauth", access: "access", refresh: "refresh-oauth-7777", expires: 1 },
		}),
	);
	// The login shell's startup file: Anthropic's key, followed. The in-process server's environment: the home and
	// OpenAI's key, which no login shell has: a copy.
	await writeFile(join(home, ".profile"), "export ANTHROPIC_API_KEY=sk-ant-env-1234\n");
	restore = standIn({ HOME: home, OPENAI_API_KEY: "sk-env-openai-9999" });
});

after(async () => {
	restore();
	await rm(dir, { recursive: true, force: true });
});

/** A fresh Pi's page signed in as its owner, or as Leo, a member present in Pi; with Pi's id. */
async function freshPi(
	viewport: typeof DESKTOP,
	who: "owner" | "member",
): Promise<{ readonly page: OpenedPage; readonly pi: WorkspaceId }> {
	let pi = PI_WORKSPACE;
	const page = await openPage(
		{
			plugins: [],
			viewport,
			as: async (server, ctx) => {
				const store = await thingsStore(server.host, ctx);
				const top = (await store.children(PI_WORKSPACE, ctx))[0];
				assert.ok(top !== undefined, "Pi");
				pi = top.workspace;
				if (who === "owner")
					return { kind: "person", person: (await machineOwner(server, ctx)).person, name: "Anna" };
				return person(server, { name: "Leo", in: [pi] }, ctx);
			},
		},
		context,
	);
	return { page, pi };
}

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

/** The kind's name of pi-ai provider `providerType`. */
function kindName(providerType: string): KindName {
	const kind = BUILT_IN_MODEL_PROVIDERS[BUILT_IN_PROVIDERS.findIndex((p) => p.providerType === providerType)];
	assert.ok(kind !== undefined, providerType);
	return kind.name;
}

// POSIX only besides: on Windows the server's login shell is the machine's registry, which no test stands in for.
describe("the login import card", { skip: BROWSER_SKIP || process.platform === "win32" }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`finds the logins, shows where they were and never a secret, and imports the ticked ones (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-login-import-look]"));
				await browser.click("[data-login-import-look]");
				await browser.wait(
					`${present('[data-login-import-row="anthropic"]')} && ${present('[data-login-import-row="openai"]')}`,
				);
				// Two different OpenAI keys are two rows, both ticked, both copies: the server's own variable's, auth.json's.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll('[data-login-import-row="openai"]')].map((row) => [row.innerText.includes("9999"), row.innerText.includes("From OPENAI_API_KEY"), row.querySelector("[data-login-import-follows]") !== null, row.querySelector('[role="checkbox"]')?.getAttribute("aria-checked")])`,
					),
					[
						[true, true, false, "true"],
						[false, false, false, "true"],
					],
					"two OpenAI rows, both ticked: the server's variable's named by it, a copy; auth.json's a copy",
				);
				// Anthropic's key in its variable only: its subscription in auth.json is not offered.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll('[data-login-import-row="anthropic"]')].map((row) => [row.innerText.includes("From ANTHROPIC_API_KEY"), row.querySelector('[role="checkbox"]')?.getAttribute("aria-checked")])`,
					),
					[[true, "true"]],
					"the variable's key, ticked; no subscription",
				);
				const text = String(await browser.evaluate("document.body.innerText"));
				assert.equal(text.includes("…1234") && text.includes("…5678"), true, "a row shows a key's last characters");
				assert.equal(
					text.includes("sk-ant-env-1234") ||
						text.includes("sk-openai-5678") ||
						text.includes("sk-env-openai-9999") ||
						text.includes("refresh-oauth-7777"),
					false,
					"no secret on the page",
				);
				await browser.click("[data-login-import-go]");
				await browser.wait(present("[data-login-import-done]"));
				assert.match(
					String(await browser.evaluate(`document.querySelector("[data-login-import-done]").textContent`)),
					/3 logins imported/,
					"every ticked login imported",
				);
				const kinds = await page.server.host.root(async (ctx) => {
					const store = await thingsStore(page.server.host, ctx);
					return (await store.placesIn(pi, ctx)).map(({ kind }) => kind);
				}, context);
				assert.ok(
					kinds.includes(kindName("anthropic")) && kinds.includes(kindName("openai")),
					"a login of each in Pi",
				);
				await browser.wait(`!${present("[data-sessions-first-login]")}`);
				// Looking again shows what is found again, the same way: every row offered, ticked as the first time.
				await browser.click("[data-login-import-look]");
				await browser.wait(present('[data-login-import-row="anthropic"]'));
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll('[data-login-import-row] [role="checkbox"]')].map((box) => [box.getAttribute("aria-checked"), box.hasAttribute("disabled") || box.getAttribute("aria-disabled") === "true"])`,
					),
					[
						["true", false],
						["true", false],
						["true", false],
					],
					"looking again: every row offered, ticked as the first time",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`shows a member present in Pi no card (${form})`, async () => {
			const { page } = await freshPi(viewport, "member");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-sessions-first-login]"));
				assert.equal(await browser.evaluate(present("[data-login-import]")), false, "no card for a member");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
