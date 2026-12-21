// The backup plugin on the server: its store and the doors to it (the backup thing and its remotes), and target types.
// A restore carries what the new Pi's first start set up over on top of the restored Pi (`carry-over.ts`).

import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, effectsOpen, givesTo, thingServer } from "@earendil-works/pi-roam/v1/server";
import { applyBackup, BACKUP_FIELDS, convertBackup, readBackup } from "./backup-policy.ts";
import { serveCarryOvers } from "./carry-over.ts";
import { CatchUp, serveCatchUp } from "./catch-up.ts";
import { serveCommands } from "./commands.ts";
import { BackupKind } from "./contract.ts";
import { Deletions, serveDeletions } from "./deletions.ts";
import { BackupDevice, serveDevice } from "./device.ts";
import { serveFolderTarget } from "./folder.ts";
import { messages } from "./messages.ts";
import { Onboarding, serveOnboarding } from "./onboarding.ts";
import { BackupsList, SessionBackup } from "./own.ts";
import { serveRadiusTarget } from "./radius.ts";
import { ServerBackup, serveServerBackup } from "./server-backup.ts";
import { BackupStore, serveStore } from "./store.ts";
import { serveTargets } from "./targets.ts";
import { serveUploads, Uploads } from "./uploads.ts";

/** The denial of a caller without Manage on the backup thing. */
const NO_MANAGE = deny("backup: Manage on the backup thing only");

/** How many sessions the owner's list loads at a time. */
const PAGE = 50;

export default defineFacet((host) => {
	serveDevice(host);
	serveTargets(host);
	serveFolderTarget(host);
	serveRadiusTarget(host);
	serveStore(host);
	serveUploads(host);
	serveCatchUp(host);
	serveDeletions(host);
	serveServerBackup(host);
	serveOnboarding(host);
	serveCarryOvers(host);
	serveCommands(host);

	thingServer(host, BackupKind, {
		// Manage gives every member: built only for a caller holding it (the owner, and whom the owner gives it).
		implement: ({ self }) => {
			const store = self.get(BackupStore, {});
			const server = self.get(ServerBackup, {});
			const onboarding = self.get(Onboarding, {});
			return {
				enabled: () => store.enabled,
				target: () => store.target,
				// Where the server store stands, without each upload's bookkeeping: followed only while read.
				server: () => self.derive([server.status], ([status]) => status?.state ?? null),
				counts: () => store.counts,
				setEnabled: (on, ctx) => store.setEnabled(on, ctx),
				setTarget: (choice, ctx) => store.setTarget(choice, ctx),
				isNew: (args, ctx) => onboarding.isNew(args, ctx),
				backupsIn: (choice, ctx) => onboarding.backupsIn(choice, ctx),
				restoring: () => onboarding.restoring,
				restore: (args, ctx) => onboarding.restore(args, ctx),
				cancelRestore: (args, ctx) => onboarding.cancelRestore(args, ctx),
			};
		},
		// The Pi's backup from the config files (`backup-policy.ts`): a lock fixes the fields it names, no tick withheld.
		policy: {
			value: {
				fields: BACKUP_FIELDS,
				convert: (_backup, inputs, ctx) => convertBackup(inputs, ctx),
				read: async (_backup, ctx) => readBackup(await ctx.get(BackupStore, {}), ctx),
				apply: async (_backup, values, ctx) => applyBackup(await ctx.get(BackupStore, {}), values, ctx),
				// Its reasons (a target left out, a target that didn't open) in English in pi.json's report.
				messages,
			},
			lock: { withholds: [] },
		},
		// A gone workspace that is a session this Pi backed up: its backup at the target, then its rows (`deletions.ts`).
		workspaceGone: async (workspace, ctx) => {
			await (await ctx.get(Deletions, {})).deleted({ workspace }, ctx);
		},
	});

	host.serve(
		BackupsList,
		({ target, state }, _principal, _admitted, self) => {
			const list = self.list("sessions", [[self.get(BackupStore, {}).states.inState, { target, state }]], {
				first: PAGE,
			});
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{
			// The tick that gives the overview gives its lists: the caller's answer on the backup thing there, live.
			admit: ({ workspace, backup }, principal, self) => {
				const answers = givesTo(self, workspace, callerOfPrincipal(principal));
				return self.derive([answers], ([given]) => {
					const answer = given[backup];
					return answer?.kind === BackupKind.name && answer.ticks.includes("manage") ? allow({}) : NO_MANAGE;
				});
			},
		},
	);

	host.serve(
		SessionBackup,
		(_params, _principal, { session }, self) => {
			const store = self.get(BackupStore, {});
			const uploads = self.get(Uploads, {});
			const device = self.get(BackupDevice, {});
			const catchUp = self.get(CatchUp, {});
			const server = self.get(ServerBackup, {});
			// The session is the worker's own (its admission's), never an argument: a worker uploads only its own store.
			// The worker uploads only while backup is on and a lock on it isn't being applied (`effectsOpen`).
			const open = effectsOpen(self, BackupKind.name);
			return {
				enabled: self.derive([store.enabled, open], ([on, effects]) => on && effects),
				device: device.device,
				target: self.derive([store.target], ([chosen]) => chosen?.target ?? null),
				report: async ({ status, target }, ctx) => {
					await store.report({ session, status, ...(target === undefined ? {} : { target }) }, ctx);
					await catchUp.reported({ session, status, ...(target === undefined ? {} : { target }) }, ctx);
					return null;
				},
				begin: async (slot, ctx) => {
					// The index first: the session's row reaches the target before its slot (`server-backup.ts`).
					await server.upload(ctx);
					return uploads.begin({ session, ...slot }, ctx);
				},
				append: (chunk, ctx) => uploads.append({ session, ...chunk }, ctx),
				finish: (args, ctx) => uploads.finish({ session, ...args }, ctx),
				abort: (args, ctx) => uploads.abort({ session, ...args }, ctx),
				describe: (args, ctx) => uploads.describe({ name: session, ...args }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("backup: a session's worker only"),
				),
		},
	);
});
