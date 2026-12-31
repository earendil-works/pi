// Versions in the base (`src/plugin-sources/versions.ts`): the `@earendil-works/pi-roam` peer range a package declares
// and whether it admits the running Pi Roam, whether a plugin's version is new enough, what `npm view` answered checked at its boundary, and the one update a
// source's offers make.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type NpmArtifact,
	type NpmOffer,
	npmOffers,
	npmUpdate,
	peerRangeFits,
	piRoamPeerRange,
	versionAtLeast,
} from "../../src/plugin-sources/versions.ts";

describe("versionAtLeast", () => {
	it("holds from the version asked for on, a prerelease before its release; a version that is none never does", () => {
		for (const version of ["1.2.0", "1.10.0", "2.0.0-rc.1", "v1.2.0", "1.2"])
			assert.ok(versionAtLeast(version, "1.2.0"));
		for (const version of ["1.1.9", "1.2.0-rc.1", "1", "next", ""])
			assert.equal(versionAtLeast(version, "1.2.0"), false, version);
	});
});

describe("peerRangeFits", () => {
	it("^1.12.0 admits 1.12.5, 1.13.0 and its prerelease; refuses 1.11.9 and 2.0.0", () => {
		for (const version of ["1.12.0", "1.12.5", "1.13.0", "1.13.0-rc.1"]) assert.ok(peerRangeFits("^1.12.0", version));
		for (const version of ["1.11.9", "2.0.0"]) assert.equal(peerRangeFits("^1.12.0", version), false, version);
	});
});

describe("piRoamPeerRange", () => {
	it("reads the declared range, none, or why it can't", () => {
		const peer = (range: unknown) => ({ peerDependencies: { "@earendil-works/pi-roam": range } });
		assert.equal(piRoamPeerRange(peer("^1.12.0")), "^1.12.0");
		assert.equal(piRoamPeerRange({ name: "x" }), undefined);
		assert.equal(piRoamPeerRange({ peerDependencies: { react: "^19" } }), undefined);
		for (const pkg of [null, "x", { peerDependencies: 3 }, peer(3), peer("not a range")]) {
			const range = piRoamPeerRange(pkg);
			assert.equal(typeof range === "object" && range.kind, "unreadable", JSON.stringify(pkg));
		}
	});
});

describe("npmOffers", () => {
	it("takes one object or a list of them, each a version of the source", () => {
		assert.deepEqual(npmOffers({ name: "polls", version: "1.2.0" }, "polls"), {
			kind: "offers",
			offers: [{ name: "polls", version: "1.2.0", peerDependencies: undefined }],
		});
		const listed = npmOffers(
			[
				{ name: "polls", version: "1.2.0", peerDependencies: { "@earendil-works/pi-roam": "^1.12.0" } },
				{ name: "polls", version: "1.3.0" },
			],
			"polls",
		);
		assert.equal(listed.kind === "offers" && listed.offers.length, 2);
	});

	it("fails on none, another package, a bad version or a malformed answer", () => {
		for (const output of [[], "1.2.0", null, { name: "other", version: "1.0.0" }, { name: "polls", version: "x" }]) {
			assert.equal(npmOffers(output, "polls").kind, "failed", JSON.stringify(output));
		}
	});
});

describe("npmUpdate", () => {
	const running: NpmArtifact = { kind: "npm", name: "polls", version: "1.2.0" };
	const offer = (version: string, range?: string): NpmOffer => ({
		name: "polls",
		version,
		peerDependencies: range === undefined ? undefined : { "@earendil-works/pi-roam": range },
	});
	const to = (version: string): NpmArtifact => ({ kind: "npm", name: "polls", version });

	it("from one object (a tag): newer is available, the same is current", () => {
		const tag = { kind: "tag", tag: "latest" } as const;
		assert.deepEqual(npmUpdate([offer("1.3.0")], running, tag, "1.12.0"), {
			kind: "available",
			to: to("1.3.0"),
			blocked: null,
		});
		assert.deepEqual(npmUpdate([offer("1.2.0")], running, tag, "1.12.0"), { kind: "current" });
	});

	it("from a list (a range): the newest fitting, a newer blocked one beside it", () => {
		const range = { kind: "range", range: "^1.2.0" } as const;
		const offers = [offer("1.2.0"), offer("1.3.0", "^1.12.0"), offer("1.4.0", "^1.13.0"), offer("2.0.0")];
		assert.deepEqual(npmUpdate(offers, running, range, "1.12.3"), {
			kind: "available",
			to: to("1.3.0"),
			blocked: { to: to("1.4.0"), needs: "^1.13.0" },
		});
	});

	it("only newer ones that don't fit: blocked with what they need", () => {
		const range = { kind: "range", range: ">=0.0.0" } as const;
		assert.deepEqual(npmUpdate([offer("1.3.0", "^2.0.0")], running, range, "1.12.0"), {
			kind: "blocked",
			to: to("1.3.0"),
			needs: "^2.0.0",
		});
	});

	it("a pinned source has no update", () => {
		assert.deepEqual(npmUpdate([offer("1.3.0")], running, { kind: "version", version: "1.2.0" }, "1.12.0"), {
			kind: "current",
		});
	});
});
