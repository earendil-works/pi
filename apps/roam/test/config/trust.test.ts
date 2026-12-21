// Who may own and write what a config layer reads (`src/config/trust.ts`): a device policy's elements root's and
// written by nobody else; a link's mode bits ignored; a sticky folder others write to only as a way through to an
// entry a trusted owner holds; a listed folder never.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Owners } from "../../src/config/places.ts";
import { distrust } from "../../src/config/trust.ts";

const ADMIN: Owners = { kind: "posix", owners: [0], groups: [0] };
const MAC_ADMIN: Owners = { kind: "posix", owners: [0], groups: [0, 80] };

describe("the ownership rules", () => {
	it("trust a root file not writable by others, and refuse another owner, others' write and a foreign group's", () => {
		assert.equal(distrust("file", { uid: 0, gid: 0, mode: 0o100644 }, ADMIN), undefined);
		assert.match(
			distrust("file", { uid: 501, gid: 0, mode: 0o100644 }, ADMIN)!,
			/owned by uid 501.*not owned by root/,
		);
		assert.match(distrust("file", { uid: 0, gid: 0, mode: 0o100666 }, ADMIN)!, /others may write it; chmod o-w/);
		assert.match(
			distrust("file", { uid: 0, gid: 20, mode: 0o100664 }, ADMIN) ?? "",
			/group 20 may write it; chmod g-w/,
			"a foreign group's write is refused",
		);
	});

	it("trust a root link whatever its mode bits (Linux gives 0777)", () => {
		assert.equal(distrust("link", { uid: 0, gid: 0, mode: 0o120777 }, ADMIN), undefined);
		assert.match(distrust("link", { uid: 501, gid: 0, mode: 0o120777 }, ADMIN)!, /uid 501/);
	});

	it("let a sticky folder others write to through to a trusted entry, never to another's, never as a listing", () => {
		const store = { uid: 0, gid: 30000, mode: 0o41775 };
		assert.equal(distrust("traversed", store, ADMIN, { uid: 0, gid: 0, mode: 0o100444 }), undefined);
		assert.match(distrust("traversed", store, ADMIN, { uid: 501, gid: 0, mode: 0o100444 })!, /group 30000 may write/);
		assert.match(distrust("listing", store, ADMIN)!, /may write it/);
	});

	it("refuse a folder on the way that a foreign group may write or another user owns", () => {
		assert.match(distrust("traversed", { uid: 0, gid: 20, mode: 0o40775 }, ADMIN)!, /group 20/);
		assert.match(distrust("traversed", { uid: 501, gid: 0, mode: 0o40755 }, ADMIN)!, /uid 501/);
	});

	it("take macOS's admin group (80) as a writing group of the device policy", () => {
		assert.equal(distrust("file", { uid: 0, gid: 80, mode: 0o100664 }, MAC_ADMIN), undefined);
		assert.match(distrust("file", { uid: 0, gid: 80, mode: 0o100664 }, ADMIN)!, /group 80/);
	});

	it("check nothing where the system gives no owner or mode (Windows)", () => {
		assert.equal(distrust("file", { uid: 0, gid: 0, mode: 0o100666 }, { kind: "unchecked" }), undefined);
	});
});
