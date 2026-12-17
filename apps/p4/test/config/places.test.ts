// Where config is read (`src/config/places.ts`): the device policy's fixed places per system, and the user's private
// group, the one group that may write the Pi's own config (a umask-002 file on a system with user private groups).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminPlacesOn, privateGroup } from "../../src/config/places.ts";

describe("the config's places", () => {
	it("are /etc/pi on Linux, Application Support and managed preferences on macOS, the registry on Windows", () => {
		assert.deepEqual(adminPlacesOn("linux"), {
			kind: "system",
			folder: "/etc/pi",
			store: { kind: "none" },
			rules: { kind: "posix", owners: [0], groups: [0] },
		});
		const mac = adminPlacesOn("darwin");
		assert.equal(mac.kind === "system" && mac.folder, "/Library/Application Support/Pi");
		assert.deepEqual(mac.kind === "system" && mac.store, {
			kind: "managed-preferences",
			plist: "/Library/Managed Preferences/com.earendil.pi.plist",
			domain: "com.earendil.pi",
		});
		const windows = adminPlacesOn("win32");
		assert.deepEqual(windows.kind === "system" && windows.store, {
			kind: "registry",
			key: "HKLM\\SOFTWARE\\Policies\\Pi",
		});
	});

	it("take a user's primary group as private only when nobody else is in it", () => {
		const passwd = "root:x:0:0::/root:/bin/sh\nana:x:1000:1000::/home/ana:/bin/sh\nbo:x:1001:100::/home/bo:/bin/sh\n";
		assert.equal(privateGroup("ana", 1000, 1000, "ana:x:1000:\n", passwd), 1000, "a user private group");
		assert.equal(privateGroup("ana", 1000, 1000, "ana:x:1000:ana\n", passwd), 1000, "the user listed in it");
		assert.equal(privateGroup("ana", 1000, 1000, "ana:x:1000:bo\n", passwd), undefined, "another member");
		assert.equal(privateGroup("bo", 1001, 100, "users:x:100:\n", `${passwd}cy:x:1002:100::/:/bin/sh\n`), undefined);
		assert.equal(privateGroup("ana", 1000, 20, "staff:*:20:root\n", passwd), undefined, "macOS's staff");
		assert.equal(privateGroup("ana", 1000, 1000, "", passwd), undefined, "a group the files don't name");
		// Astra, code review: no account data was taken as proof that nobody else has the group.
		assert.equal(privateGroup("ana", 1000, 1000, "ana:x:1000:\n", ""), undefined, "no account data: unknown");
		const elsewhere = "root:x:0:0::/root:/bin/sh\n";
		assert.equal(
			privateGroup("ana", 1000, 1000, "ana:x:1000:\n", elsewhere),
			undefined,
			"the user's account not named",
		);
	});
});
