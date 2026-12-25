// The server's open links by sign-in (`src/links.ts`): a link is recorded under its sign-in and dropped
// when it closes; `close` closes every open link of one sign-in and no other's; nothing is kept for a sign-in once its
// links closed (no growth). And what `nameLinks` (`src/server.ts`) makes of each link's principal: the name alone, of
// the people named (what Chord does with it: `host-principal-update.test.ts` there; end to end:
// `plugins/sign-in/test/renamed.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SignInId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { SignInLinks } from "../src/links.ts";
import { nameLinks } from "../src/server.ts";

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

describe("naming open links", () => {
	it("changes the name of the people named alone: each link's sign-in stays, and everyone else's principal", () => {
		const [ann, kim] = [ids.person("ann"), ids.person("kim")];
		const laptop = { kind: "person", person: ann, name: "Ann", signIn: ids.signIn("s1") } as const;
		const phone = { kind: "person", person: ann, name: "Ann", signIn: ids.signIn("s2") } as const;
		const named = { kind: "person", person: ann, name: "Ann Lee", signIn: ids.signIn("s3") } as const;
		const links: PiRoamPrincipal[] = [
			laptop,
			phone,
			named,
			{ kind: "person", person: kim, name: "Kim", signIn: ids.signIn("s4") },
			{ kind: "worker", session: ids.session("w1") },
		];
		let answers: unknown[] = [];
		const host = {
			updatePrincipal: (update: (principal: PiRoamPrincipal) => PiRoamPrincipal | undefined) => {
				answers = links.map(update);
			},
		};
		nameLinks(host, new Map([[ann, "Ann Lee"]]), context);
		// One that has the name already is left as it is.
		const renamed = [laptop, phone].map((link) => ({ ...link, name: "Ann Lee" }));
		assert.deepEqual(answers, [...renamed, undefined, undefined, undefined], "each link's name, nothing else");
	});
});
