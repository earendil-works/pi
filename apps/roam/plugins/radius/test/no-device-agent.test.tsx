// This device's Radius agent where the platform has none (no pi-env daemon for this computer, as `relay-fixture.ts`
// leaves it), in a page of its own on the real server, the Pi signed in: neither Global → Radius's machines
// (`device-agent-rows.tsx`) nor This device's Settings (`this-device-part.tsx`) draw anything of it.
// roam-test: server plugins/radius/test/relay-fixture.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { present } from "../../../test/world-page.tsx";
import { AccountPart, accountPage } from "./account-world.tsx";
import { signedIn } from "./relay-case.node.ts";
import { deviceParts } from "./this-device-world.tsx";

describe("This device's agent in Global → Radius", () => {
	it("draws nothing where the platform has no agent", async () => {
		const { page, at } = await accountPage({ owner: true, signIn: signedIn });
		page.render(<AccountPart {...at} />);
		await present("[data-radius-sync]");
		await page.loaded();
		assert.ok(document.querySelector("[data-radius-device]") === null);
	});
});

describe("This device's Radius agent on a machine's Settings", () => {
	it("draws nothing where the platform has none", async () => {
		await deviceParts({ before: signedIn });
		assert.match((await present("[data-answered]")).dataset.answered ?? "", / unavailable$/);
		assert.ok(document.querySelector("[data-radius-this-device]") === null);
	});
});
