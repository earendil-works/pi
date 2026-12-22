// The agent to agent page in a browser on the real store, at desktop and phone (the inbox's pick is an anchored menu on
// the desktop and a sheet on a phone): a person at Editor of a session sets its inbox from the Agent to agent thing's
// face on the session's Settings (stored, shown again after a reload); the session's Share says what its people may do
// through its agent, naming the agent network by the reader's word for Pi, Global. The rules (defaults, read only,
// none at a place, the note's cases) are `web.stand-ins.test.tsx`'s. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld, within } from "@earendil-works/pi-roam/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { MessagesKind } from "../contract.ts";
import { A2AStore } from "../own.server.ts";

/** Who makes the session: server code (no maker row). */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

describe("the agent to agent page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`sets a session's inbox from its Settings and says so on its Share (${look})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const session = sessionOf(
					await w.store((store, ctx) =>
						store.makeWorkspace(
							{ kind: SessionWorkspace.name, workspace: w.team, name: "Deploy", input: {}, by: BY },
							ctx,
						),
					),
				);
				await w.role(w.party, "editor", { workspace: w.team });
				const one = await w.page.server.host.get(OneThing, { kind: MessagesKind.name }, context);
				const seed = await until(one.thing, (id) => id !== "", within("the seeded thing", context));
				const { browser } = w.page;
				await w.probe("settings-thing", { w: session, t: seed });
				await w.shows('[data-a2a-inbox="open"]');
				await browser.click("[data-a2a-inbox-pick]");
				// The pick's two forms: a sheet on a phone, a menu anchored to its row on the desktop.
				await w.shows(viewport.phone ? "[data-pick-sheet]" : '[data-open] [data-pick-option="replies"]');
				await browser.click('[data-pick-option="replies"]');
				await w.shows('[data-a2a-inbox="replies"]');
				const store = await w.page.server.host.get(A2AStore, {}, context);
				assert.deepEqual(await store.inboxOf({ session }, context), { inbox: "replies", whilePrivate: false });
				await browser.reload();
				await w.shows('[data-a2a-inbox="replies"]');
				await w.probe("share", { w: session });
				await w.shows("[data-a2a-network]");
				assert.match(
					await browser.text("[data-a2a-network]"),
					/People here can use this session's agent to message the other sessions in the agent network of Global, read their answers and stop their work\./,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
