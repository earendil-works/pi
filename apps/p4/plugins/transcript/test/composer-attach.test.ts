// A session's composer while its attachment permission loads: Chat stays where the reader aims when Attach arrives.
// A refusal gives the space back. Without the files plugin Chat starts first. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, within } from "@earendil-works/p4/v1/testing";
import { noErrors, visible } from "../../../test/coding-area.ts";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	PAINTED,
	press,
	recordFrames,
	releaseFrames,
} from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

const CHAT = "[data-composer-chat-mode]";
const ATTACH = "[data-composer-attach]";

/** Does Chat stand at the start of the row? */
const FIRST = `(() => {
	const chat = document.querySelector('${CHAT}');
	return chat.getBoundingClientRect().left === chat.parentElement.getBoundingClientRect().left;
})()`;

describe("Attach and Chat in the session composer", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`keeps Chat in place as Attach arrives (${form})`, async () => {
			const w = await codingWorld(viewport);
			const { page, loose } = w;
			const b = page.browser;
			try {
				await recordFrames(page);
				await page.open(w.at([w.pi, w.p3, w.deployFix]));
				await b.settled(ATTACH);
				if (viewport.phone) await b.click("[data-coding-rail-open]");
				await gateFrames(page, "pi.files.files");
				await press(w, `[data-coding-row='${loose}']`);
				await gatedFrames(page);
				const [request] = await heldFrames(page);
				assert.ok(
					request?.kind === "hold" && request.contract === "pi.files.files" && request.params.includes(loose),
				);
				await b.settled(`[data-coding-session='${loose}'] ${CHAT}`);
				await b.screenshot(join(SHOTS, `chat-before-attach-${form}.png`));
				assert.ok(await visible(page, CHAT));
				assert.ok(await b.evaluate(`!document.querySelector('${ATTACH}')`));
				const before = await b.box(CHAT);
				// No pointer or keyboard target at the centre of the first button's place.
				const empty = await b.evaluate(`(() => {
					const chat = document.querySelector('${CHAT}');
					const row = chat.parentElement.getBoundingClientRect();
					const hit = document.elementFromPoint(row.x + chat.offsetWidth / 2, row.y + row.height / 2);
					return hit === chat.parentElement && hit.tabIndex < 0;
				})()`);
				await b.evaluate(`void (window.chatFrames = new Promise(done => {
					const positions = new Set();
					const sample = () => {
						positions.add(document.querySelector('${CHAT}')?.getBoundingClientRect().x);
						if (document.querySelector('${ATTACH}')) done([...positions]);
						else requestAnimationFrame(sample);
					};
					sample();
				}))`);
				await releaseFrames(page);
				await b.settled(ATTACH);
				await b.evaluate(PAINTED);
				await b.screenshot(join(SHOTS, `chat-with-attach-${form}.png`));
				assert.deepEqual(await b.box(CHAT), before);
				assert.deepEqual(await b.evaluate("window.chatFrames"), [before.x]);
				assert.ok(empty);
				assert.ok(await visible(page, ATTACH));
				assert.ok((await b.box(ATTACH)).x < before.x);
				assert.ok(await b.evaluate(`document.querySelector('${ATTACH}').matches(':enabled')`));
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		for (const access of ["refused", "absent"] as const) {
			it(`leaves no space for Attach with Files ${access} (${form})`, async () => {
				const w = await codingWorld(viewport, "light", "member", [], access === "absent" ? ["files"] : []);
				const { page } = w;
				const b = page.browser;
				try {
					if (access === "refused") await refuseFiles(w);
					await page.open(w.at([w.pi, w.p3, w.deployFix]));
					await b.settled(CHAT);
					if (access === "refused") {
						await gatedFrames(page);
						await b.screenshot(join(SHOTS, `chat-pending-refusal-${form}.png`));
						assert.ok(await b.evaluate(`!document.querySelector('${ATTACH}')`));
						await releaseFrames(page);
						await b.wait(FIRST);
					} else assert.ok(await b.evaluate(FIRST));
					assert.ok(await visible(page, CHAT));
					assert.ok(await b.evaluate(`!document.querySelector('${ATTACH}')`));
					await b.screenshot(join(SHOTS, `chat-files-${access}-${form}.png`));
					noErrors(w);
				} finally {
					await w.close();
				}
			});
		}
	}
});

/** Leo writes in the session but has no Use on its machine. Hold the request from the first navigation. */
async function refuseFiles(w: CodingWorld) {
	const { page } = w;
	const one = await page.server.host.get(OneThing, { kind: ThisDevice.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("This device", context));
	const party = { kind: "person", person: page.as.person } as const;
	await w.store((s, ctx) => s.setRole({ workspace: w.pi, thing, party, role: "none", source: BY, by: BY }, ctx));
	await recordFrames(page);
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: 'window.gate.match = "pi.files.files"' });
}
