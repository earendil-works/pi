// Run by hand: node --conditions=source --disable-warning=ExperimentalWarning plugins/roam-mcp/test/mutations.ts
import { mutate } from "../../../test/mutate.ts";

const plugin = "plugins/roam-mcp";
await mutate([
	{
		rule: "no plugin roles",
		file: `${plugin}/catalog.ts`,
		find: "cap.has(tick) && ",
		replace: "",
		tests: [`${plugin}/test/catalog.test.ts`],
		fails: "the app cannot inherit a plugin role",
	},
	{
		rule: "revocation during a read",
		file: `${plugin}/server.ts`,
		find: "!permission.allowed.value ||",
		replace: "",
		tests: [`${plugin}/test/server.test.ts`],
		fails: "pending read 3 must not return data after access changes",
	},
]);
