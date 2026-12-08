// The login import card (`import-logins.tsx`) in a browser, on the home app of a fresh Pi with every built-in plugin,
// this device's login shell a stand-in (two keys in its environment, one in pi 1.0's auth.json): the owner looks, gets
// a row per distinct key with where it was and its last four characters, never a key, the most authoritative key of
// each provider ticked (two different OpenAI keys are two rows, the second unticked); imports them, and
// Pi has a login of each, so the first-login card goes; looking again offers the same rows, none disabled, those Pi
// now has a login of unticked; a member present in Pi gets no card. Desktop and phone.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, PHONE, person } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";

let dir: string;
let shell: string | undefined;

before(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-page-"));
	const home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	await writeFile(
		join(home, ".pi", "agent", "auth.json"),
		JSON.stringify({ openai: { type: "api_key", key: "sk-openai-5678" } }),
	);
	// This device's login shell, for the in-process server: only HOME, PATH and one key in its environment.
	const path = join(dir, "shell");
	const vars = `HOME='${home}' PATH=/usr/bin:/bin ANTHROPIC_API_KEY='sk-ant-env-1234' OPENAI_API_KEY='sk-env-openai-9999'`;
	await writeFile(path, `#!/bin/sh\nexec env -i ${vars} /bin/sh -c "$4"\n`);
	await chmod(path, 0o755);
	shell = process.env.SHELL;
	process.env.SHELL = path;
});

after(async () => {
	if (shell === undefined) delete process.env.SHELL;
	else process.env.SHELL = shell;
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
				const store = await server.host.get(ThingsStore, {}, ctx);
				const top = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0];
				assert.ok(top !== undefined, "Pi");
				pi = top.workspace;
				if (who === "owner")
					return { kind: "person", person: (await store.machineOwner({}, ctx)).person, name: "Anna" };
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

describe("the login import card", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`finds the keys, shows where they were and never a key, and imports the picked ones (${form})`, async () => {
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-login-import-look]"));
				await browser.click("[data-login-import-look]");
				await browser.wait(
					`${present('[data-login-import-row="anthropic"]')} && ${present('[data-login-import-row="openai"]')}`,
				);
				// Two different OpenAI keys are two rows; only the most authoritative (this device's environment) is ticked.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll('[data-login-import-row="openai"]')].map((row) => [row.innerText.includes("9999"), row.querySelector('[role="checkbox"]')?.getAttribute("aria-checked")])`,
					),
					[
						[true, "true"],
						[false, "false"],
					],
					"two OpenAI rows, the environment's key ticked, pi 1.0's not",
				);
				const text = String(await browser.evaluate("document.body.innerText"));
				assert.equal(text.includes("ANTHROPIC_API_KEY"), true, "a row names the variable its key was in");
				assert.equal(text.includes("…1234") && text.includes("…5678"), true, "a row shows a key's last characters");
				assert.equal(
					text.includes("sk-ant-env-1234") ||
						text.includes("sk-openai-5678") ||
						text.includes("sk-env-openai-9999"),
					false,
					"no key on the page",
				);
				await browser.click("[data-login-import-go]");
				await browser.wait(present("[data-login-import-done]"));
				assert.match(
					String(await browser.evaluate(`document.querySelector("[data-login-import-done]").textContent`)),
					/2 logins imported/,
					"both API keys imported",
				);
				const kinds = await page.server.host.root(async (ctx) => {
					const store = await ctx.get(ThingsStore, {});
					return (await store.places.here.page({ workspace: pi }, 100, ctx)).items.map(({ kind }) => kind);
				}, context);
				assert.ok(
					kinds.includes(kindName("anthropic")) && kinds.includes(kindName("openai")),
					"a login of each in Pi",
				);
				await browser.wait(`!${present("[data-home-first-login]")}`);
				// Looking again shows what is found again: no row disabled, those Pi now has a login of unticked.
				await browser.click("[data-login-import-look]");
				await browser.wait(present('[data-login-import-row="anthropic"]'));
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll('[data-login-import-row] [role="checkbox"]')].map((box) => [box.getAttribute("aria-checked"), box.hasAttribute("disabled") || box.getAttribute("aria-disabled") === "true"])`,
					),
					[
						["false", false],
						["false", false],
						["false", false],
					],
					"looking again: every row offered, none ticked, as Pi has a login of each provider",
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
				await browser.wait(present("[data-home-first-login]"));
				assert.equal(await browser.evaluate(present("[data-login-import]")), false, "no card for a member");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
