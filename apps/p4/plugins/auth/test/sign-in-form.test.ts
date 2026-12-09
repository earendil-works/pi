// A third-party page switches an active sign-in to another service using only the public Auth components.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { CredentialSignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/p4/v1/testing";
import { FLOWS } from "../../../test/plugins/auth-probe/contract.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/auth-probe/", import.meta.url));

it(
	"switches to another flow while its form stays mounted, then hands that flow's attempt to the consumer",
	{ skip: BROWSER_SKIP },
	async () => {
		const page = await openPage(
			{
				plugins: [PROBE],
				leaveOut: ["chrome", "home", "providers"],
				viewport: DESKTOP,
				as: { kind: "person", person: ids.person("ann"), name: "Ann" },
			},
			context,
		);
		try {
			const { browser } = page;
			await page.open("/");
			await browser.wait(`document.querySelector('[data-auth-sign-in="${FLOWS[0]}"] [data-auth-prompt]') !== null`);
			const own = await page.server.host.get(CredentialSignIns, { person: page.as.person }, context);
			const before = own.attempt.value;
			assert.ok(before?.status === "working");
			await browser.click("[data-switch-flow]");
			await browser.wait(`document.querySelector('[data-auth-sign-in="${FLOWS[1]}"] [data-auth-prompt]') !== null`);
			const switched = own.attempt.value;
			assert.ok(switched?.status === "working" && switched.flow === FLOWS[1] && switched.attempt !== before.attempt);
			await browser.type("[data-auth-prompt]", "synthetic-mail-grant");
			await browser.click("[data-auth-submit]");
			await browser.wait('document.querySelector("[data-finished-attempt]").textContent !== ""');
			const after = own.attempt.value;
			assert.ok(after?.status === "done" && after.flow === FLOWS[1]);
			assert.equal(await browser.text("[data-finished-attempt]"), after.attempt);
			assert.deepEqual(await own.adopt({ attempt: after.attempt, flow: FLOWS[1] }, context), {
				grant: "synthetic-mail-grant",
			});
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	},
);

it("retries a replaced flow with its new method", { skip: BROWSER_SKIP }, async () => {
	const root = await mkdtemp(join(tmpdir(), "p4-auth-probe-"));
	try {
		const plugin = join(root, "auth-probe");
		await cp(PROBE, plugin, { recursive: true });
		const page = await openPage(
			{
				plugins: [plugin],
				leaveOut: ["chrome", "home", "providers"],
				viewport: DESKTOP,
				as: { kind: "person", person: ids.person("ann"), name: "Ann" },
			},
			context,
		);
		try {
			const { browser } = page;
			await page.open("/");
			await browser.wait('document.querySelector("[data-auth-prompt]") !== null');
			const own = await page.server.host.get(CredentialSignIns, { person: page.as.person }, context);
			assert.equal(own.attempt.value?.method, "token");
			const file = join(plugin, "server.ts");
			const source = await readFile(file, "utf8");
			assert.ok(source.includes('method: "token"'));
			await writeFile(file, source.replace('method: "token"', 'method: "grant"'));
			await page.server.apply(context);
			await browser.wait('document.querySelector("[data-auth-retry]") !== null');
			await browser.click("[data-auth-retry]");
			await browser.wait('document.querySelector("[data-auth-prompt]") !== null');
			assert.equal(own.attempt.value?.method, "grant");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
