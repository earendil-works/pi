// `AgentsFilesList` served on the server (`agents-files-list.ts`), and behind it one server-local object per location
// (`AgentsFilesAt`) that finds the location's files once for every holder (`agents-files-found.ts`), however many
// people and places hold the list. It reaches the location's machine through the keeper (`MachineConnections`), the
// server's own machine through the facet's environment, watches every candidate file on both before it looks, and looks
// again after each report: a file created, emptied or removed, a watcher started anew after a lost connection
// (`overflow`), one that stopped for good, and each change of the keeper's machines. A watcher stops for good when the
// keeper drops its connection (the machine's data changed, its plugin reloaded): the next reach gives a new host, which
// is watched anew; on the same host the list stays as last found until the keeper changes, as where a machine can't
// watch. A machine that can't be reached shows `failed` until the keeper's next change. It lingers a minute after its
// last holder, so Settings opened again finds it warm. The list admits a person with Use on the machine at the
// workspace (the machine rule, as `Files`), with the machine's kind as its admission: which connector reaches it, and
// whether it is the server's own machine.

import {
	type Admission,
	type AdmitSelf,
	allow,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	deny,
	type FacetHost,
	type FolderPath,
	KindName,
	type NativeWatchable,
	type P4Principal,
	str,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, type ExecutionEnv, givesTo } from "@earendil-works/p4/v1/server";
import {
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	machineDenial,
} from "@earendil-works/p4/v1/server/environments";
import { foundFiles, type Where, watchTargets } from "./agents-files-found.ts";
import { AgentsFilesFound, AgentsFilesList, HOME_FOLDER, ListedFolder } from "./agents-files-list.ts";
import { promptPlugin } from "./plugin.ts";
import type { WatchTarget } from "./project-context.ts";

/** The files at one location, found once for every holder (see the file's head). Server only. */
export const AgentsFilesAt = promptPlugin.local("agents-files-at", {
	version: 1,
	params: { machine: str<MachineId>({ min: 1, max: 200 }), kind: KindName, folder: ListedFolder },
	members: { files: AgentsFilesFound },
});

/** How long a location's files stay followed after their last holder: Settings opened again finds them warm. */
const LINGER_MS = 60_000;

/** Serves `AgentsFilesList` and `AgentsFilesAt` on `host`; `server` reads the server's own machine. */
export function serveAgentsFilesList(host: FacetHost<P4Principal>, server: ExecutionEnv): void {
	host.serve(
		AgentsFilesAt,
		({ machine, kind, folder }, self) => {
			const shown = self.writable<AgentsFilesFound>(READING);
			const from: Sources = { machine, kind, folder, server, keep: self.registry(MachineConnections), shown };
			self.onLive((ctx) => followFiles(from, ctx));
			// A writable is a native value: the member is its JSON derive.
			return { files: self.derive([shown], ([found]) => found) };
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		AgentsFilesList,
		({ machine, folder }, _principal, { kind }, self) => {
			const at = self.get(AgentsFilesAt, { machine, kind, folder });
			return { files: at.files };
		},
		{ admit: admitPerson },
	);
}

/** Before the first look. */
const READING: AgentsFilesFound = { kind: "reading" };

/** The machine can't be reached now. */
const FAILED: AgentsFilesFound = { kind: "failed" };

/** What the object looks through, and where it shows what it found. */
type Sources = {
	readonly machine: MachineId;
	readonly kind: KindName;
	readonly folder: FolderPath | typeof HOME_FOLDER;
	readonly server: ExecutionEnv;
	readonly keep: NativeWatchable<MachineKeep>;
	readonly shown: Writable<AgentsFilesFound>;
};

/** The machine's host the watchers were started for, and the watchers. */
type Watched = { readonly host: MachineHost; readonly stops: readonly (() => Promise<void>)[] };

/** Looks, and again at every report of the watchers or change of the keeper (see the file's head), until `ctx` ends. */
async function followFiles(from: Sources, ctx: Context): Promise<void> {
	let wake = Promise.withResolvers<void>();
	const poke = () => wake.resolve();
	const keeper = await from.keep.watch(ctx);
	keeper.start(async () => poke());
	let watched: Watched | undefined;
	try {
		let last: AgentsFilesFound = READING;
		for (;;) {
			// A fresh wake before the look: a change while it runs looks again after it.
			wake = Promise.withResolvers<void>();
			let next: AgentsFilesFound;
			try {
				const host = await from.keep.value.reach(from.machine, from.kind, ctx);
				if (host === undefined) next = FAILED;
				else {
					const where: Where = {
						server: from.server,
						machine: host.env,
						ownMachine: from.kind === ThisDevice.name,
						folder: from.folder === HOME_FOLDER ? host.home : from.folder,
					};
					if (watched?.host !== host) {
						await stop(watched);
						watched = { host, stops: await watch(where, poke, ctx) };
					}
					next = { kind: "found", files: [...(await foundFiles(where, ctx))] };
				}
			} catch (error) {
				if (ctx.abortSignal?.aborted === true) throw error;
				next = FAILED;
			}
			if (!sameFound(next, last)) from.shown.set(next);
			last = next;
			await awaitWithContext(wake.promise, ctx);
		}
	} finally {
		await keeper.stop();
		await stop(watched);
	}
}

/** Watches the candidate files at `where` on both machines, calling `poke` at every report; the watchers' stops. */
async function watch(where: Where, poke: () => void, ctx: Context): Promise<readonly (() => Promise<void>)[]> {
	const targets = await watchTargets(where, ctx);
	const started = await Promise.all([
		watchOn(where.server, targets.server, poke, ctx),
		watchOn(where.machine, targets.machine, poke, ctx),
	]);
	return started.flatMap((stopIt) => (stopIt === undefined ? [] : [stopIt]));
}

/** Watches `targets` on `fs`, calling `poke` at every report; its stop, none where `fs` can't watch them. */
async function watchOn(
	fs: ExecutionEnv,
	targets: readonly WatchTarget[],
	poke: () => void,
	ctx: Context,
): Promise<(() => Promise<void>) | undefined> {
	if (targets.length === 0) return undefined;
	const started = await fs.watch(targets, poke, ctx);
	return started.ok ? () => started.value.stop(BACKGROUND_CONTEXT) : undefined;
}

/** Stops `watched`'s watchers. */
async function stop(watched: Watched | undefined): Promise<void> {
	await Promise.all(watched?.stops.map((stopIt) => stopIt()) ?? []);
}

/** Whether two looks found the same, field by field: an unchanged list keeps its value (no frame for the holders). */
function sameFound(a: AgentsFilesFound, b: AgentsFilesFound): boolean {
	if (a.kind !== "found" || b.kind !== "found") return a.kind === b.kind;
	return (
		a.files.length === b.files.length &&
		a.files.every((file, i) => file.path === b.files[i]!.path && file.source === b.files[i]!.source)
	);
}

/** The denial of anyone but a person: the list is for people's Settings. */
const NOT_A_PERSON: Admission<never> = deny("prompt: the AGENTS.md files list is for people");

/**
 * The list's admission: a person to whom the machine rule gives the machine at the workspace (Use), live, with the
 * machine's kind; else denied with the rule's message. An answer on a thing that is no machine is none.
 */
function admitPerson(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<{ readonly kind: KindName }>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	// The first admission, kept: a thing's kind never changes, and an unchanged admission re-admits nobody.
	let admitted: Admission<{ readonly kind: KindName }> | undefined;
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		const denial = machineDenial(machine, caller, answer?.implements === MachineV1.name ? answer : undefined);
		if (denial !== undefined) return deny(denial.text, denial.message);
		// The denial above is none only for an answer.
		admitted ??= allow({ kind: answer!.kind });
		return admitted;
	});
}
