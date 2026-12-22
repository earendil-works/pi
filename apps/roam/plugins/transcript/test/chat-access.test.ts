// Chat mode follows who may send, not who has the page open. Exercise real role changes on the open composer.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";
import { agentThingOf } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";

const TOGGLE = "[data-composer-chat-mode]";
const MODE = `document.querySelector("${TOGGLE}")?.dataset.composerChatMode`;
const PLACEHOLDER = `document.querySelector("[data-message]")?.getAttribute("aria-placeholder")`;

describe("chat in the main composer", { skip: BROWSER_SKIP }, () => {
	it("offers chat with an offline participant, not a viewer, and keeps the choice across a loss of Send", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const workspace = w.deployFix;
			const thing = await agentThingOf(w.page.server.host, workspace, context);
			await w.page.open(w.at([w.pi, w.p3, workspace]));
			await browser.wait(`document.querySelector("[data-composer-attach]")`);
			assert.equal(await browser.evaluate(MODE), undefined);
			const person = await w.store((s, ctx) => s.createPerson({ name: "Ben", madeBy: BY }, ctx));
			const party = { kind: "person", person } as const;
			await w.store((s, ctx) => s.setRole({ workspace: w.p3, party, role: "participant", source: BY, by: BY }, ctx));
			await browser.wait(`${MODE} === "off"`);
			await browser.click(TOGGLE);
			await browser.wait(`${MODE} === "on"`);
			// The agent thing's Viewer overrides the inherited Participant.
			await w.store((s, ctx) => s.setRole({ workspace, thing, party, role: "viewer", source: BY, by: BY }, ctx));
			await browser.wait(`${MODE} === undefined`);
			assert.equal(await browser.evaluate(PLACEHOLDER), "Message Pi…");
			await w.store((s, ctx) => s.unsetRole({ workspace, thing, party }, ctx));
			await browser.wait(`${MODE} === "on"`);
			assert.equal(await browser.evaluate(PLACEHOLDER), "Message the people here, or mention @Pi…");
			await w.store((s, ctx) => s.unsetRole({ workspace: w.p3, party }, ctx));
			await browser.wait(`${MODE} === undefined`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("follows membership of a shared group and a member's own role", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const workspace = w.deployFix;
			const { group, person } = await w.store(async (s, ctx) => {
				const group = await s.makeWorkspaceGroup({ workspace: w.p3, name: "Team" }, ctx);
				const person = await s.createPerson({ name: "Ben", madeBy: BY }, ctx);
				await s.setRole(
					{ workspace, party: { kind: "group", group }, role: "participant", source: BY, by: BY },
					ctx,
				);
				await s.addToGroup({ group, person, source: BY }, ctx);
				return { group, person };
			});
			await w.page.open(w.at([w.pi, w.p3, workspace]));
			await browser.wait(`${MODE} === "off"`);
			const member = { group, person, source: BY };
			await w.store((s, ctx) => s.removeFromGroup(member, ctx));
			await browser.wait(`${MODE} === undefined`);
			await w.store((s, ctx) => s.addToGroup(member, ctx));
			await browser.wait(`${MODE} === "off"`);
			const party = { kind: "person", person } as const;
			await w.store((s, ctx) => s.setRole({ workspace, party, role: "viewer", source: BY, by: BY }, ctx));
			await browser.wait(`${MODE} === undefined`);
			await w.store((s, ctx) => s.unsetRole({ workspace, party }, ctx));
			await browser.wait(`${MODE} === "off"`);
			await w.store((s, ctx) => s.setRole({ workspace, party, role: "none", source: BY, by: BY }, ctx));
			await browser.wait(`${MODE} === undefined`);
			await w.store((s, ctx) => s.unsetRole({ workspace, party }, ctx));
			await browser.wait(`${MODE} === "off"`);
			const thing = await agentThingOf(w.page.server.host, workspace, context);
			await w.store((s, ctx) => s.setRole({ workspace, thing, party, role: "none", source: BY, by: BY }, ctx));
			await browser.wait(`${MODE} === undefined`);
			// With two members, either one can be the only other sender, regardless of their order in the group.
			const lee = await w.store((s, ctx) => s.createPerson({ name: "Lee", madeBy: BY }, ctx));
			await w.store((s, ctx) => s.addToGroup({ group, person: lee, source: BY }, ctx));
			await browser.wait(`${MODE} === "off"`);
			await w.store((s, ctx) =>
				s.setRole({ workspace, party: { kind: "person", person: lee }, role: "none", source: BY, by: BY }, ctx),
			);
			await browser.wait(`${MODE} === undefined`);
			await w.store((s, ctx) => s.unsetRole({ workspace, thing, party }, ctx));
			await browser.wait(`${MODE} === "off"`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
