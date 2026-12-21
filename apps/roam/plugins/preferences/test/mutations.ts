// Undoes each preference storage rule in a copy of Pi Roam; the contract tests must catch it.

import { mutate } from "../../../test/mutate.ts";

const preferences = ["plugins/preferences/test/preferences.test.ts"];

await mutate([
	{
		rule: "ERNDL-1283: the preference person comes from admission",
		file: "plugins/preferences/server.ts",
		find: "allow({ person: principal.person })",
		replace: 'allow({ person: "everyone" })',
		tests: preferences,
		fails: "AssertionError",
	},
	{
		rule: "ERNDL-1283: registered schemas refuse invalid values",
		file: "plugins/preferences/store.ts",
		find: "if (checkValue(declaration.schema, next.value) !== undefined)",
		replace: "if (false)",
		tests: preferences,
		fails: "Missing expected rejection",
	},
	{
		rule: "ERNDL-1283: old values migrate on read",
		file: "plugins/preferences/server.ts",
		find: "preference.migrate?.(row.value, row.version)",
		replace: "undefined",
		tests: preferences,
		fails: "AssertionError",
	},
	{
		rule: "ERNDL-1283: a downgrade cannot overwrite a newer value",
		file: "plugins/preferences/store.ts",
		find: "old.version > next.version",
		replace: "false",
		tests: preferences,
		fails: "Missing expected rejection",
	},
]);
