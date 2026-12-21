// The mutation check (testing.md rule 12; "test/mutate.ts") for the command menu's chips (in the folder picker)
// and the commands plugin's `keybindings.json` rules. Run by hand, not by `npm test`, with CHROMIUM_BIN set:
//   PI_ROAM_BROWSER_TESTS=1 node --conditions=source --disable-warning=ExperimentalWarning plugins/commands/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/commands";
const SERVER = [`${C}/test/pi-keys-server.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "the folder chips leave room to type a path on a phone",
		file: `${C}/menu.module.css`,
		find: ".form {\n\t\tflex-wrap: wrap;",
		replace: ".form {\n\t\tflex-wrap: nowrap;",
		tests: ["plugins/sessions/test/location-picker.test.ts"],
		fails: "the folder chips leave room to type a path",
	},
	{
		rule: "a layer that can't be read applies its held changes",
		file: `${C}/pi-keys-server.ts`,
		find: "return layer.held === undefined ? NO_ENTRIES : entriesOfValue(layer.held.value);",
		replace: "return NO_ENTRIES;",
		tests: SERVER,
		fails: "the held device policy's keys",
	},
	{
		rule: "the device policy's keys are served apart from the Pi's",
		file: `${C}/pi-keys-server.ts`,
		find: "admin: own.derive([state], ([now]) => changesOf(now.layers.admin)),",
		replace: "admin: own.derive([state], ([now]) => changesOf(now.layers.pi)),",
		tests: SERVER,
		fails: "the device policy's keys apart",
	},
	{
		rule: "a skipped entry is reported at its command",
		file: `${C}/pi-keys-server.ts`,
		find: 'entries.push({ at: pointerOf(command), layer, status: "not-applied",',
		replace: 'if (command === "") entries.push({ at: pointerOf(command), layer, status: "not-applied",',
		tests: SERVER,
		fails: "the skipped entry reported at its command",
	},
	{
		rule: "an entry with a key that doesn't parse is skipped",
		file: `${C}/keybindings-file.ts`,
		find: "checkValue(StoredChangeSchema, entry) === undefined ? badKey(entry as StoredChange) : NOT_A_CHANGE;",
		replace: "checkValue(StoredChangeSchema, entry) === undefined ? undefined : NOT_A_CHANGE;",
		tests: [`${C}/test/keybindings-file.test.ts`],
		fails: "only the good entry kept",
	},
	{
		rule: "a key's label never shows its args",
		file: `${C}/own.server.ts`,
		find: 'const note = object?.args === undefined ? "" : " (with args)";',
		replace: 'const note = object?.args === undefined ? "" : JSON.stringify(object.args);',
		tests: SERVER,
		fails: "nothing of args in --json or the tool's report",
	},
];

await mutate(MUTATIONS);
