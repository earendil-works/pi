// The ssh plugin's page side (`web.tsx`, `ssh-host-settings.tsx`, `address-form.tsx`) in a browser on the real store,
// at the phone's and the desktop's widths, light and dark: an SSH host's Settings part shows Anna, an Editor (Edit), its
// address in the form and the public key of Pi's key, and saves the user she adds without a new host-key check (the
// host and port stay); Anna as a Participant (Use only) sees no form. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { SshHost, type SshHostId, type SshHostInput } from "../contract.ts";
import { SshStore } from "../store.ts";

/** A host key as a make hands it over. */
const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ";

/** Makes the SSH host "Build box" in `w`'s team, with a key Pi makes, as server code. */
function buildBox(w: PageWorld): Promise<SshHostId> {
	return w.page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input: SshHostInput = {
			address: { host: "build.example", key: { kind: "managed" } },
			hostKeys: [HOST_KEY],
		};
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		return (await makeThing(things, SshHost, { workspace: w.team, name: "Build box", input, by }, ctx)).thing;
	}, context);
}

/** SSH host `box`'s stored data in `w`'s store now. */
async function stored(w: PageWorld, box: SshHostId) {
	return (await w.page.server.host.get(SshStore, {}, context)).hosts.get(box, context);
}

describe("the ssh plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`shows Anna, an Editor, the address and public key, and saves her change (${look})`, async () => {
			const w = await pageWorld({ viewport, colorScheme });
			try {
				const box = await buildBox(w);
				await w.probe("settings-thing", { t: box });
				await w.shows("[data-ssh-settings] [data-ssh-host]");
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-ssh-host]").value`),
					"build.example",
				);
				const publicKey = (await stored(w, box))?.publicKey;
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-ssh-public-key]")?.textContent`),
					publicKey,
				);
				await w.page.browser.type("[data-ssh-user]", "root");
				await w.page.browser.screenshot(join(SHOTS, `ssh-host-settings-${look.replace(", ", "-")}.png`));
				await w.page.browser.click("[data-ssh-submit]");
				await eventually(
					() => stored(w, box),
					(row) => row?.address.user === "root",
				);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows Anna as a Participant, with Use only, no form", async () => {
		const w = await pageWorld({ ...LOOKS[0]!, as: "participant" });
		try {
			const box = await buildBox(w);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-things-settings]");
			assert.ok(await w.gone("[data-ssh-settings]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
