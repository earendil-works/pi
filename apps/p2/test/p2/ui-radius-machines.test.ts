// Real browser checks of Radius machines in the Envs sheet: every machine of the owner at the fake Radius listed as an
// environment without a "Use" step, its own screen, "Add machine through Radius" showing the install commands, and
// Remove removing it at Radius. No machine connects.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT } from "@p2/app/v1";
import { Envs } from "../../plugins/envs/contract.ts";
import { writeRadiusConfig } from "../../src/runtime/radius-config.ts";
import { Browser, browserTests, COMPOSER } from "./browser.ts";
import { type Fixture, startFixture } from "./helpers.ts";
import { fakeRadius } from "./radius-fixture.ts";

const SERVER = "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b";
const button = (text: string) =>
	`[...document.querySelectorAll('[role=dialog] button')].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const dialog = `document.querySelector('[role=dialog]').textContent`;

describe("Radius machines UI", { skip: !browserTests }, () => {
	let fixture: Fixture, browser: Browser, radius: Awaited<ReturnType<typeof fakeRadius>>;
	const press = async (text: string) => {
		await browser.wait(button(text));
		await browser.evaluate(`${button(text)}.click()`);
	};
	before(async () => {
		process.env.P2_RADIUS = "0";
		radius = await fakeRadius({ channels: true });
		radius.addMachine(SERVER, "Mario's Laptop");
		fixture = await startFixture({ web: true });
		await writeRadiusConfig(fixture.dataDir, {
			gateway: radius.gateway,
			serverId: crypto.randomUUID(),
			credential: { type: "oauth", access: "fixture-token", refresh: "unused", expires: Date.now() + 3_600_000 },
		});
		browser = await Browser.start();
		await browser.signIn(fixture.owner);
		await browser.metrics(390, 844);
	});
	after(async () => {
		await browser?.close();
		await fixture?.close();
		await radius?.close();
		delete process.env.P2_RADIUS;
	});

	it("lists the owner's machines as environments, shows the install commands and removes one at Radius", async () => {
		await browser.open(`http://127.0.0.1:${fixture.server.port}/new`);
		await browser.wait(`document.querySelector('${COMPOSER}') && !document.querySelector('.offline')`);
		await browser.openSettings("Environments");
		// Opening the sheet lists the machines: the laptop is an environment at once, named after it.
		await browser.wait(`${dialog}.includes("mario-s-laptop Mario's Laptop")`);
		assert.match(await browser.evaluate<string>(dialog), /Offline/);
		assert.doesNotMatch(await browser.evaluate<string>(dialog), /Your machines/);
		await press("Add machine through Radius");
		await browser.wait(`document.querySelector('.env-enrollment textarea')`);
		assert.match(
			await browser.evaluate<string>(`document.querySelector('.env-enrollment textarea').value`),
			/install\.sh \| sh -s -- --gateway http:\/\/127\.0\.0\.1:\d+ --code CODE-1$/,
		);
		await press("Done");
		await press("mario-s-laptop");
		await browser.wait(`document.querySelector('[role=dialog] [aria-label=mario-s-laptop] .env-form')`);
		const screen = await browser.evaluate<string>(dialog);
		assert.match(screen, /Radius machine · Mario's Laptop · offline · seen/);
		assert.match(screen, new RegExp(SERVER));
		await press("Remove machine");
		await browser.wait(`${dialog}.includes('Remove "mario-s-laptop" from Radius?')`);
		await press("Remove");
		await browser.wait(`${dialog}.includes("No environments yet.")`);
		const envs = fixture.browser().hold(Envs, {}, BACKGROUND_CONTEXT);
		try {
			const listing = await envs.refreshMachines({}, BACKGROUND_CONTEXT);
			assert.deepEqual(listing, { kind: "listed", machines: [] });
		} finally {
			envs.release();
		}
	});
});
