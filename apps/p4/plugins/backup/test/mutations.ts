// The mutation check (testing.md rule 12; `test/mutate.ts`) for the backup plugin's rules. Run by hand (through
// `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/backup/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const B = "plugins/backup";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1537: backup's device id is named backup.device, never another plugin's brand",
		file: `${B}/contract.ts`,
		find: 'export type DeviceId = Brand<string, "backup.device">;',
		replace: 'export type DeviceId = Brand<string, "providers.device">;',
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
];

await mutate(MUTATIONS);
