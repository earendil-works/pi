// The mutation check (testing.md rule 12; `test/mutate.ts`) for the backup plugin's rules. Run by hand (through
// `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/backup/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const B = "plugins/backup";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1537: backup's device id is named pi.backup.device, never another plugin's brand",
		file: `${B}/own.ts`,
		find: 'export type DeviceId = Brand<string, "pi.backup.device">;',
		replace: 'export type DeviceId = Brand<string, "pi.providers.device">;',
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
	{
		rule: "ERNDL-1160: a Pi is new until it has a session",
		file: `${B}/onboarding.ts`,
		find: "isNew: async (_args, ctx) => !(await used(things, ctx)),",
		replace: "isNew: async (_args, ctx) => await used(things, ctx),",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "a fresh Pi is new",
	},
	{
		rule: "a workspace of another kind leaves a Pi new: only a session makes it used",
		file: `${B}/onboarding.ts`,
		find: "return things.hasWorkspaceOfKind({ kind: SessionWorkspace.name }, context);",
		replace:
			'return Promise.all([SessionWorkspace.name, "test.area" as never].map((kind) => ' +
			"things.hasWorkspaceOfKind({ kind }, context))).then((found) => found.some(Boolean));",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "only a session makes it used",
	},
	{
		rule: "ERNDL-1160: a restore is refused on a Pi that is not new",
		file: `${B}/onboarding.ts`,
		find: "if (await used(things, context)) {",
		replace: "if (false) {",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "Missing expected rejection",
	},
	{
		rule: "ERNDL-1160: a restore is refused while one is under way or staged",
		file: `${B}/onboarding.ts`,
		find: "if (running !== undefined) {",
		replace: "if (false) {",
		tests: [`${B}/test/onboarding.test.ts`],
		// Without it the things layer's gate still refuses, in its own words, not the backup's "restoring".
		fails: "things: a restore is already under way",
	},
	{
		rule: "ERNDL-1160: a refused restore leaves the way open for the next",
		file: `${B}/onboarding.ts`,
		find: "if (running === own) running = undefined;",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "a restore is under way or done",
	},
	{
		rule: "Q6: nothing changes in Pi while a restore runs",
		file: `${B}/onboarding.ts`,
		find: "gate = (await things.beginRestore({ kind: BackupKind.name }, BACKGROUND_CONTEXT)).restore;",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "changes are taken again: the waits it began",
	},
	{
		rule: "Q6: a cancelled or failed restore lets changes in again",
		file: `${B}/onboarding.ts`,
		find: "\t\tawait things.endRestore({ restore: gate }, BACKGROUND_CONTEXT);\n",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "a restore is already under way",
	},
	{
		rule: "Q6: a cancel up to the mark stops the restore",
		file: `${B}/onboarding.ts`,
		find: '\t\tcontext.abortSignal?.throwIfAborted();\n\t\town.phase = "committing";',
		replace: '\t\town.phase = "committing";',
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "Missing expected rejection",
	},
	{
		rule: "Q6: a reload during the mark never rolls the restore back",
		file: `${B}/onboarding.ts`,
		find: "if (!closed) progress.set(now);",
		replace: "progress.set(now);",
		tests: [`${B}/test/onboarding.test.ts`],
		// The old object's state, gone, threw on the restore's last word: the wait for the restart never passes.
		fails: "eventually: 0 did not pass",
	},
	{
		rule: 'Q6: a mark that can\'t be taken off is stuck, never "nothing changed"',
		file: `${B}/onboarding.ts`,
		find: 'const problem = { message: messages.message("restoreStuck"), details: describe(error) };',
		replace: 'const problem = { message: messages.message("restoreFailed"), details: describe(error) };',
		tests: [`${B}/test/onboarding.test.ts`],
		// The refusal's key isn't `restoreStuck`: the refused check prints the error it caught.
		fails: "backup: the staged Pi could not be unmarked: mark sync failed",
	},
	{
		rule: "Q6: a stuck restore is shown, kept with the gate (its one keeper), across a reload too",
		file: `${B}/onboarding.ts`,
		find: "\t\t\t\tawait things.markRestoreStuck({ restore: gate, problem }, BACKGROUND_CONTEXT);\n",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "the card shows the restore stuck",
	},
	{
		rule: "Q6: a reload's stop is told to the restore's caller",
		file: `${B}/onboarding.ts`,
		find: '\t\t\t\tstop(running, "reload");\n',
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		// The caller hears Chord's own end of the call instead of the backup's words.
		fails: "replaced by a reload",
	},
	{
		rule: "ERNDL-1160: a restore marks what it staged complete",
		file: `${B}/onboarding.ts`,
		find: "await completeStaged(dataDir);",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "the staged Pi is marked complete",
	},
	{
		rule: "ERNDL-1160: a restore restarts the server once staged",
		file: `${B}/onboarding.ts`,
		find: "setTimeout(() => restart(), RESTART_AFTER_MS);",
		replace: "",
		tests: [`${B}/test/onboarding.test.ts`],
		fails: "eventually: 0 did not pass",
	},
	{
		rule: "the open sessions' sheet and its lines draw only for their own changes",
		file: `${B}/backup-settings.tsx`,
		find: "const SessionLine = memo(function SessionLine(",
		replace: "const SessionLine = (function SessionLine(",
		tests: [`${B}/test/backup-settings.test.tsx`],
	},
	{
		rule: "ERNDL-1793: a folder picked while the last pick is out goes too (overlap)",
		file: `${B}/backup-settings.tsx`,
		find: "\t\treturn action.overlap(async (ctx) => {\n\t\t\ttry {\n\t\t\t\tawait manage.setTarget(",
		replace: "\t\treturn action.run(async (ctx) => {\n\t\t\ttry {\n\t\t\t\tawait manage.setTarget(",
		tests: [`${B}/test/backup-settings.test.tsx`],
		fails: "the second pick went with the first still out",
	},
	{
		rule: "ERNDL-1793: the store keeps the latest pick of where backups go (an older one is refused at its commit)",
		file: `${B}/store.ts`,
		find: "\t\t\t\t\tif (pick < picks.saved)\n",
		replace: "\t\t\t\t\tif (false)\n",
		tests: [`${B}/test/store.test.ts`],
		fails: "the latest pick is stored",
	},
	{
		rule: "ERNDL-1793: the restore card offers only the latest pick's backups",
		file: `${B}/restore-card.tsx`,
		find: 'if (found.kind === "done" && latestLook.current === mine)',
		replace: 'if (found.kind === "done")',
		tests: [`${B}/test/restore-card.test.tsx`],
		fails: "an overtaken look offers nothing",
	},
	{
		rule: "ERNDL-1793: a folder picked while the last look is out looks too (overlap)",
		file: `${B}/restore-card.tsx`,
		find: "const found = await looking.overlap(async (ctx) => {",
		replace: "const found = await looking.run(async (ctx) => {",
		tests: [`${B}/test/restore-card.test.tsx`],
		fails: "the second look went with the first still out",
	},
	{
		rule: "ERNDL-1793: only a committed pick counts (the saved number lives in the transaction's draft)",
		file: `${B}/store.ts`,
		find: "const picks = await tx.draft(picksSaved);",
		replace: "const picks = picksSaved.value as { saved: number };",
		tests: [`${B}/test/store.test.ts`],
		fails: "the earlier pick, the latest committed, is saved",
	},
	{
		rule: "ERNDL-1793: the pick count goes on from the saved pick after a live reload",
		file: `${B}/store.ts`,
		find: "picksAsked ??= picksSaved.value.saved;",
		replace: "picksAsked ??= 0;",
		tests: [`${B}/test/store.test.ts`],
		fails: "the pick after the reload is saved",
	},
];

await mutate(MUTATIONS);
