// The backup's server commands (`ServerCommands`: the owner's, over the data directory's socket, for `p4 restore`):
// `backup-machines` names the machines the owner may use in Pi (the machine picker's list, `Machines`, read as the
// owner), `backup-list` names the Pis' backups at a place, `backup-restore` restores one of them into this new Pi,
// which then restarts into it, over the onboarding's `backupsIn` and `restore` as the page's restore card calls them.
// The place is the command line's: a folder on a machine (This device's when it names none) or the owner's Radius
// account, which this Pi reads through its own Radius sign-in. A refusal answers its text, the backup's own message in
// English, for the command to print.

import {
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	lit,
	obj,
	opt,
	type P4Principal,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { type MachineId, Machines, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing, ServerCommands, ServerRuntime, Things } from "@earendil-works/p4/v1/server";
import type { TargetChoice } from "./contract.ts";
import { messages, ownMessage } from "./messages.ts";
import { Onboarding } from "./onboarding.ts";
import { backupPlugin } from "./plugin.ts";

/** Where the backups are, as the command line names it. */
const From = union([
	obj({ kind: lit("radius") }),
	obj({ kind: lit("folder"), path: str({ min: 1, max: 4096 }), machine: opt(str<MachineId>({ min: 1, max: 200 })) }),
]);

/** `backup-list`'s arguments. */
const ListArgs = obj({ from: From });

/** `backup-restore`'s arguments. */
const RestoreArgs = obj({ from: From, device: str({ min: 1, max: 200 }) });

/**
 * Contributes `backup-machines`, `backup-list` and `backup-restore` on `host` (one object per command: one contribution
 * each).
 */
export function serveCommands(host: FacetHost<P4Principal>): void {
	contribute(host, backupPlugin.id("machines-command"), (self) => {
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "backup-machines",
			run: (context) =>
				answered(async () => {
					const pi = await things.pi({}, context);
					const owner: P4Principal = { kind: "person", person: await things.owner({}, context), name: "" };
					// A socket command runs for the owner (only the owner's OS user reaches the socket): the machines are
					// the ones the owner's machine picker lists, read as the owner.
					const machines = await runtime.value.host.root(
						async (ctx) => {
							// A list: followed for one look, then let go.
							const watch = await (await ctx.get(Machines, { workspace: pi })).machines.watch(ctx);
							await watch.stop();
							return watch.value.rows;
						},
						context,
						{ principal: owner },
					);
					return {
						kind: "machines",
						machines: machines.filter(({ usable }) => usable).map(({ machine, name }) => ({ machine, name })),
					};
				}),
		});
	});
	// This device's thing is a machine: a folder on this computer is on it.
	contribute(host, backupPlugin.id("list-command"), (self) => {
		const onboarding = self.get(Onboarding, {});
		const device = self.get(OneThing, { kind: ThisDevice.name });
		self.contribute(ServerCommands, {
			name: "backup-list",
			run: (context, args) =>
				answered(async () => {
					const { from } = checked(ListArgs, args);
					const target = targetOf(from, device.thing.value as MachineId);
					return { kind: "backups", backups: await onboarding.backupsIn(target, context) };
				}),
		});
	});
	contribute(host, backupPlugin.id("restore-command"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const device = self.get(OneThing, { kind: ThisDevice.name });
		self.contribute(ServerCommands, {
			name: "backup-restore",
			run: (context: Context, args) =>
				answered(async () => {
					const { from, device: whose } = checked(RestoreArgs, args);
					const target = targetOf(from, device.thing.value as MachineId);
					// `Onboarding` through a root of the call's own, not this contribution's reference: a reload of the
					// plugin ends that reference before a restore it stops can answer why (`restoreReloaded`).
					await runtime.value.host.root(
						async (ctx) => (await ctx.get(Onboarding, {})).restore({ target, device: whose }, ctx),
						context,
					);
					return { kind: "restoring" };
				}),
		});
	});
}

/** `args` as `schema` says, refused otherwise (a trust boundary: the command line's arguments). */
function checked<S extends typeof ListArgs | typeof RestoreArgs>(schema: S, args: JsonValue | undefined): Static<S> {
	const wrong = checkValue(schema, args);
	if (wrong !== undefined) throw invalid("args", `backup: ${wrong}`);
	// Checked against `schema` just now.
	return args as Static<S>;
}

/** The target choice of `from`: a folder on its machine (This device's, `thisDevice`, when none), or Radius. */
function targetOf(from: Static<typeof From>, thisDevice: MachineId): TargetChoice {
	return from.kind === "radius"
		? { type: "radius", settings: {} }
		: { type: "folder", settings: { machine: from.machine ?? thisDevice, path: from.path } };
}

/** `run`'s answer, or a refusal with its text: the backup's own message in English, else the error's. */
async function answered(run: () => Promise<JsonValue>): Promise<JsonValue> {
	try {
		return await run();
	} catch (error) {
		const message = ownMessage(error);
		const text =
			message === undefined ? String(error instanceof Error ? error.message : error) : messages.render(message);
		return { kind: "refused", text };
	}
}
