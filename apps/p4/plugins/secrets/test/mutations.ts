// Mutations for the Secrets creation and replacement rules.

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
]);
