// The mutation check (testing.md rule 12; `test/mutate.ts`) for the backup plugin's rules. Run by hand (through
// `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/backup/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const B = "plugins/backup";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1537: backup's device id is named @earendil-works/p4-backup.device, never another plugin's brand",
		file: `${B}/contract.ts`,
		find: 'export type DeviceId = Brand<string, "@earendil-works/p4-backup.device">;',
		replace: 'export type DeviceId = Brand<string, "@earendil-works/p4-providers.device">;',
		tests: [`${B}/test/ids.test.ts`],
		types: true,
	},
	{
		rule: "ERNDL-1537: the folder target reaches a machine by its MachineId, not any thing's id",
		file: `${B}/folder.ts`,
		find: "export type MachineReach = (machine: MachineId, context: Context)",
		replace: "export type MachineReach = (machine: string, context: Context)",
		tests: [`${B}/test/ids.test.ts`],
		types: true,
	},
	{
		rule: "ERNDL-1541: the catch-up's walk hands each live session over once",
		file: `${B}/catch-up.ts`,
		find: "if (rows[middle]!.row <= key) low = middle + 1;",
		replace: "if (rows[middle]!.row < key) low = middle + 1;",
		tests: [`${B}/test/catch-up.test.ts`],
		fails: "no session handed over twice",
	},
	{
		rule: "ERNDL-1541: the catch-up's walk reads its list again after each page",
		file: `${B}/catch-up.ts`,
		find: "\t\t\t\t\tcontinue;\n",
		replace: "\t\t\t\t\tif (!moreAfter) return;\n",
		tests: [`${B}/test/catch-up.test.ts`],
		fails: "the session live again after the last row is walked",
	},
	{
		rule: "ERNDL-1541: the catch-up's walk pages on while the list says more follow",
		file: `${B}/catch-up.ts`,
		find: "\t\t\t\tif (!moreAfter) return;\n\t\t\t\tawait walk.more(context);",
		replace: "\t\t\t\treturn;",
		tests: [`${B}/test/catch-up.test.ts`],
		fails: "pages of",
	},
	{
		rule: "ERNDL-1541: a report of a session that never existed is refused",
		file: `${B}/store.ts`,
		find: "if (!(await exists(session, ctx))) {",
		replace: "if (false) {",
		tests: [`${B}/test/store.test.ts`],
		fails: "refused: noSession",
	},
];

await mutate(MUTATIONS);
