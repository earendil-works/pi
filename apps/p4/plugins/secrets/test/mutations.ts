// Mutations for Secrets creation, recovery and exact key custody.

import { mutate } from "../../../test/mutate.ts";

await mutate([
	{
		rule: "put retries a colliding token",
		file: "plugins/secrets/server.ts",
		find: 'if (reserved.kind !== "reserved") {\n\t\t\tif (reserved.kind === "collision") continue;',
		replace: 'if (reserved.kind !== "reserved") {',
		tests: ["plugins/secrets/test/secrets.test.ts"],
		fails: "✖ retries a token collision",
	},
	{
		rule: "startup settles abandoned reservations",
		file: "plugins/secrets/server.ts",
		find: "await things.cancelPending(pending, context);",
		replace: "return;",
		tests: ["plugins/secrets/test/secrets.test.ts"],
		fails: "reload left a pending secret",
	},
	{
		rule: "reads and writes require the registered key",
		file: "plugins/secrets/file-vault.ts",
		find: "if (key.fingerprint === fingerprint) return key.value;",
		replace: "return key.value;",
		tests: ["plugins/secrets/test/secrets.test.ts"],
		fails: "✖ refuses a substituted file key for creation and replacement",
	},
	{
		rule: "a registered vault fingerprint is immutable",
		file: "plugins/secrets/encrypted-value-store.ts",
		find: 'if (state.active === null) state.active = key;\n\t\t\t\t\t\telse if (state.active.vault !== key.vault || state.active.fingerprint !== key.fingerprint) {\n\t\t\t\t\t\t\tthrow secretError("key-missing");\n\t\t\t\t\t\t}',
		replace: "state.active = key;",
		tests: ["plugins/secrets/test/encrypted-value-store.test.ts"],
		fails: "✖ keeps ciphertext and the immutable active vault across a restart",
	},
	{
		rule: "a fixed vault row cannot be reassigned by replacement",
		file: "plugins/secrets/server.ts",
		find: 'if (row.vault !== vault.vault) throw secretError("access-denied");',
		replace: "",
		tests: ["plugins/secrets/test/secrets.test.ts"],
		fails: "✖ refuses a row naming another vault even on replacement",
	},
]);
