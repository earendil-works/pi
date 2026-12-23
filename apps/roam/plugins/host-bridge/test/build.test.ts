// The shared fixture every host loads (`spec/fixture/`, built by `build.ts`): what is committed is a fresh build, the
// signed-out script holds no schema code, the stand-in checks as the page does, and in Chromium (only when asked:
// `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`) the stand-in in an app speaks the handshake and shows the values.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { num, checkValue as pageCheck } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser } from "@earendil-works/pi-roam/v1/testing";
import { SIGNED_OUT_SCRIPT } from "../signed-out.generated.ts";
import {
	HOST_MESSAGES,
	NATIVE_HOST_CASES,
	NATIVE_PAGE_CASES,
	PAGE_MESSAGES,
	ROUTE_KEYS,
	TRACES,
	WINDOW_TRACES,
} from "../spec/conformance.ts";
import { fixtureFiles } from "../spec/fixture/build.ts";
import { checkValue as standInCheck } from "../spec/fixture/shim-v1.ts";
import { appBrowser, FIXTURE, type Served, serveFixture } from "./fixture-pages.ts";

describe("the shared fixture", () => {
	it("is committed as a fresh build makes it", async () => {
		for (const [name, text] of Object.entries(await fixtureFiles())) {
			assert.equal(await readFile(`${FIXTURE}${name}`, "utf8"), text, `${name} is stale: run spec/fixture/build.ts`);
		}
	});

	it("carries no schema code in the signed-out page's script, which every page's HTML holds", () => {
		assert.doesNotMatch(SIGNED_OUT_SCRIPT, /checkValue|Compiler/, "no schema validator");
		// A few KB minified (about 4.5k characters): a schema module an import pulled in would far exceed it.
		assert.ok(SIGNED_OUT_SCRIPT.length < 8_000, `${SIGNED_OUT_SCRIPT.length} characters`);
	});

	it("holds the conformance cases as they are written, character for character", async () => {
		// The formatter once wrote DEL as U+FFFD, and the fresh build did too: only parsing the file catches it.
		const committed: unknown = JSON.parse(await readFile(`${FIXTURE}conformance.json`, "utf8"));
		assert.deepEqual(committed, {
			spec: "ERNDL-1474",
			version: 1,
			hostMessages: HOST_MESSAGES,
			pageMessages: PAGE_MESSAGES,
			nativeHostMessages: NATIVE_HOST_CASES,
			nativePageMessages: NATIVE_PAGE_CASES,
			routeKeys: ROUTE_KEYS,
			traces: TRACES,
			windowTraces: WINDOW_TRACES,
		});
	});
});

describe("the stand-in's checks", () => {
	// The stand-in checks each pointer move: a schema compiled per message would cost it each time.
	it("compile a schema once, as the page's do: the second message reads nothing of it", () => {
		const readsOnSecond = (check: typeof pageCheck) => {
			let reads = 0;
			const schema = new Proxy(num({ min: 0, max: 100_000 }), {
				get(target, key, receiver) {
					if (key === "type") reads++;
					return Reflect.get(target, key, receiver);
				},
			});
			assert.equal(check(schema, 52), undefined);
			reads = 0;
			assert.equal(check(schema, 53), undefined);
			return reads;
		};
		assert.equal(readsOnSecond(pageCheck), 0);
		assert.equal(readsOnSecond(standInCheck), 0);
	});
});

describe("the stand-in in an app", { skip: BROWSER_SKIP }, () => {
	let fixture: Served;
	let origin: string;
	let browser: Browser;

	before(async () => {
		fixture = await serveFixture();
		origin = fixture.origin;
		browser = await appBrowser();
	});

	after(async () => {
		await browser?.close();
		await fixture?.close();
	});

	it("says hello, applies the host's hello, shows its values and says ready with their number; a change is applied", async () => {
		// The canvas checked below is the light one, whatever the machine's scheme.
		await browser.colorScheme("light");
		await browser.open(`${origin}/stand-in.html`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		const sent = await browser.evaluate<{ kind: string }[]>("window.__sent");
		assert.deepEqual(sent, [
			{ kind: "hello", version: 1, appearance: "system" },
			{ kind: "ready", version: 1, sequence: 1 },
		]);
		// Pi Roam's canvas, as the apps' covers paint it, so an uncover changes no colour.
		assert.equal(
			await browser.evaluate("getComputedStyle(document.documentElement).backgroundColor"),
			"rgb(248, 248, 248)",
		);
		const shown = () => browser.evaluate<string>(`document.querySelector("[data-stand-in-values]").textContent`);
		assert.equal(JSON.parse(await shown()).titlebarX, "80px");
		await browser.evaluate(
			`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "values", version: 1, sequence: 2, values: { ...window.__values, titlebarArea: { x: 90, y: 0, width: 900, height: 52 } } } }))`,
		);
		await browser.wait(
			`JSON.parse(document.querySelector("[data-stand-in-values]").textContent).titlebarX === "90px"`,
		);
		assert.equal((await browser.evaluate<unknown[]>("window.__sent")).length, 2, "a change is not answered");
	});
});
