// Port forwards in the coding app's Global and Session Settings, with the in-memory carrier alone opening ports; and,
// signed in to a stand-in Radius's sign-in side with remote access off, This device's forwards waiting for it, the
// owner turning it on in place through Radius's offer (`RemoteAccessOffer`), after which This device forwards.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { messages as radius } from "@earendil-works/pi-roam/v1/radius";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo, press } from "../../../test/page-tools.ts";
import { Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { signInRadius, startOAuthRadius } from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { PortsKind } from "../contract.ts";

describe("Port forwards in Settings", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`keeps existing forwards when setup is needed and scopes inherited rows to their session (${look})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/ports-carrier"]);
			try {
				const { browser, server } = w.page;
				const snap = (step: string) => browser.screenshot(join(SHOTS, `ports-${step}-${look}.png`));
				const box = await w.store((store, ctx) =>
					store.make({ workspace: w.pi, kind: Box.name, name: "Build box", input: {}, by: BY }, ctx),
				);
				// Made as Box, whose forwards the test carrier keeps in memory.
				const machine = box as MachineId;
				const carrier = (await server.host.registry(ForwardCarriers, context)).value.get(Box.name)!
					.value as TestCarrier;
				const things = await w.store((store, ctx) => store.placesIn(w.pi, ctx));
				const ports = things.find(({ kind }) => kind === PortsKind.name)!.thing;
				await w.page.open(pathTo([w.pi], "/-/~settings?app=pi.coding.app"));
				await press(w, `[data-things-interface-group="${AgentTools.name}"]`);
				await press(w, `[data-things-kind-item="${ports}"]`);
				const create = `[data-ports-forward-port="${box}"]`;
				await browser.settled(create);
				await browser.settled('[data-ports-unavailable="forwardsSignedOut"]');
				await browser.settled("[data-ports-setup]");
				await snap("global");
				await browser.click("[data-ports-setup]");
				await browser.wait(`document.querySelector('[data-radius-account="signedOut"]') !== null`);
				await snap("setup");
				await browser.back();
				await browser.settled(create);
				await browser.click(create);
				await browser.settled("[data-ports-open-sheet]");
				const frame = await browser.box("[data-ports-open-sheet]");
				assert.ok(frame.height < viewport.height * 0.8, "the creation form fits its contents");
				if (viewport.phone) assert.equal(Math.round(frame.y + frame.height), viewport.height);
				await browser.settled("[data-ports-port]");
				await browser.type("[data-ports-port]", "5173");
				await browser.type("[data-ports-name]", "Preview");
				await browser.click("[data-ports-open-public]");
				await snap("create");
				await browser.click("[data-ports-submit]");
				await browser.settled('[data-ports-forward="f1"][data-ports-public]');
				carrier.setStatus(machine, {
					kind: "unavailable",
					problem: { message: radius.message("forwardsRemoteOff"), details: "Remote access is off" },
				});
				// Remote access off: the owner gets Radius's offer, which links to Global → Radius while signed out.
				await browser.settled(`[data-ports-machine="${box}"] [data-radius-remote-offer]`);
				assert.equal(
					await browser.evaluate(
						"document.querySelectorAll('[data-ports-setup], [data-radius-remote-offer]').length",
					),
					1,
					"one way to set up for both machines",
				);
				await snap("off");
				await press(w, '[data-ports-forward="f1"]');
				await browser.settled('[data-ports-open="public"]');
				await snap("detail");
				await browser.click('[data-ports-public-switch="f1"]');
				await browser.wait(`!document.querySelector('[data-ports-open="public"]')`);
				// The phone closes while unavailable; on desktop a ready machine still offers creation.
				if (!viewport.phone) {
					carrier.setStatus(machine, { kind: "ready" });
					await browser.wait(`document.querySelector('[data-ports-forward-port="${box}"]') !== null`);
				}
				await browser.click('[data-ports-close="f1"]');
				await browser.wait(`!document.querySelector('[data-ports-forward="f1"]')`);
				if (!viewport.phone)
					await browser.wait(`document.activeElement?.matches('[data-ports-forward-port="${box}"]')`);
				carrier.setStatus(machine, {
					kind: "unavailable",
					problem: { message: radius.message("forwardsFailed"), details: "Carrier offline" },
				});
				await press(w, "[data-ports-details-toggle]");
				await browser.settled("[data-ports-details]");
				await snap("failure");
				carrier.setStatus(machine, { kind: "ready" });
				for (const [session, port] of [
					[w.deployFix, 3000],
					[w.loose, 4000],
				] as const) {
					await carrier.open(
						machine,
						{ port, opened: { kind: "agent", session, conversation: ids.conversation("1") } },
						context,
					);
				}
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.settled("[data-coding-session] [data-composer]");
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
				}
				await press(w, `[data-coding-item="${w.deployFix}"] [data-coding-more]`);
				await press(w, '[data-coding-action="pi.coding.settings"]');
				if (viewport.phone) await browser.wait(`!document.querySelector('[data-coding-drawer]')`);
				// Session Settings groups things by kind as a project's do: the forwards sit in the Agent tools group.
				await press(
					w,
					`[data-coding-session-settings="things"] [data-things-interface-group="${AgentTools.name}"]`,
				);
				await press(w, `[data-coding-session-settings="things"] [data-things-kind-item="${ports}"]`);
				await browser.settled('[data-ports-settings="session"] [data-ports-forward="f2"]');
				await browser.wait(`document.querySelector('[data-ports-settings="session"] [data-ports-setup]') !== null`);
				await snap("session");
				assert.ok(
					await browser.evaluate(
						`!document.querySelector('[data-ports-forward="f3"], [data-ports-forward-port]')`,
					),
				);
				await press(w, '[data-ports-forward="f2"]');
				if (viewport.phone) {
					await browser.settled('[data-ports-inline="f2"]');
					assert.ok(
						await browser.evaluate(
							`document.querySelector('[data-coding-session-settings-drawer] [data-ports-inline="f2"]') && !document.querySelector('[data-ports-sheet]')`,
						),
						"details remain inside the same drawer",
					);
				} else {
					await browser.settled('[data-ports-sheet="f2"]');
				}
				await snap("inherited");
				assert.ok(await browser.evaluate(`!document.querySelector('[data-ports-close]')`));
				if (viewport.phone) {
					await browser.click('[data-ports-forward="f2"]');
					await browser.wait(`!document.querySelector('[data-ports-inline="f2"]')`);
				} else {
					await browser.escape();
					await browser.wait(`document.activeElement?.matches('[data-ports-forward="f2"]')`);
				}
				await press(w, '[data-ports-settings="session"] [data-ports-setup]');
				await browser.wait(`document.querySelector('[data-radius-account="signedOut"]') !== null`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("Port forwards with remote access off", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`the owner turns remote access on in place, and This device forwards (${look})`, async () => {
			const radiusStandIn = await startOAuthRadius();
			process.env.PI_ROAM_RADIUS_GATEWAY = radiusStandIn.gateway;
			try {
				const w = await codingWorld(viewport, "light", "owner");
				try {
					const { browser, server } = w.page;
					const snap = (step: string) => browser.screenshot(join(SHOTS, `ports-remote-${step}-${look}.png`));
					await signInRadius(server.host, context);
					const things = await w.store((store, ctx) => store.placesIn(w.pi, ctx));
					const ports = things.find(({ kind }) => kind === PortsKind.name)!.thing;
					await w.page.open(pathTo([w.pi], "/-/~settings?app=pi.coding.app"));
					await press(w, `[data-things-interface-group="${AgentTools.name}"]`);
					await press(w, `[data-things-kind-item="${ports}"]`);
					// Signed in to Radius with remote access off: This device can't forward, and Radius offers remote access.
					await browser.settled('[data-ports-unavailable="forwardsRemoteOff"]');
					await browser.settled("[data-radius-remote-on]");
					assert.equal(await browser.evaluate("document.querySelector('[data-ports-setup]') === null"), true);
					await snap("off");
					await browser.click("[data-radius-remote-on]");
					await browser.wait(
						`document.querySelector('[data-ports-unavailable]') === null && document.querySelector('[data-ports-forward-port]') !== null`,
					);
					await browser.settled("[data-ports-forward-port]");
					await snap("on");
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(server.errors, []);
				} finally {
					await w.close();
				}
			} finally {
				delete process.env.PI_ROAM_RADIUS_GATEWAY;
				await radiusStandIn.close();
			}
		});
	}
});
