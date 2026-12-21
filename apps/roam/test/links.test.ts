// The server's open links by sign-in (`src/links.ts`): a link is recorded under its sign-in and dropped
// when it closes; `close` closes every open link of one sign-in and no other's; nothing is kept for a sign-in once its
// links closed (no growth).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SignInId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { SignInLinks } from "../src/links.ts";

describe("the links by sign-in", () => {
	it("closes every open link of one sign-in, none of another's, and keeps nothing once they closed", () => {
		const links = new SignInLinks();
		const closed: string[] = [];
		const drops = new Map<string, () => void>();
		const open = (signIn: SignInId, name: string) => {
			const drop = links.record(signIn, () => {
				closed.push(name);
				// A link that closes drops itself, as the base's disposer does.
				drops.get(name)?.();
			});
			drops.set(name, drop);
		};
		open(ids.signIn("s1"), "laptop-a");
		open(ids.signIn("s1"), "laptop-b");
		open(ids.signIn("s2"), "phone");
		assert.equal(links.size, 2);
		links.close(ids.signIn("s1"));
		assert.deepEqual(closed.toSorted(), ["laptop-a", "laptop-b"]);
		assert.equal(links.size, 1);
		drops.get("phone")!();
		assert.equal(links.size, 0);
		links.close(ids.signIn("s2"));
		assert.deepEqual(closed.toSorted(), ["laptop-a", "laptop-b"]);
	});
});
