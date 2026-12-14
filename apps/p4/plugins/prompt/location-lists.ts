// What the prompt plugin's server lists of a location share (`AgentsFilesList`, `SkillsList`, `TemplatesList`): one
// server-local object per location finds what is there once for every holder (`followLocation`), however many people,
// places and sessions hold the list, and each list admits by the machine rule (`admitByMachineRule`, for people and
// agents `admitPartiesByMachineRule`). Following a location: the machine is
// reached through the keeper (`MachineConnections`); what a look reads is watched before the look, and looked at again
// after each report (a file created, changed or removed, a watcher started anew after a lost connection, one that
// stopped for good) and each change of the keeper's machines. A watcher stops for good when the keeper drops its
// connection (the machine's data changed, its plugin reloaded): the next reach gives a new host, which is watched anew;
// on the same host the list stays as last found until the keeper changes, as where a machine can't watch. A machine
// that can't be reached shows `failed` until the keeper's next change. The objects linger a minute after their last
// holder, so Settings or the composer opened again finds them warm.

import {
	type Admission,
	type AdmitSelf,
	allow,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Caller,
	type Context,
	constant,
	deny,
	type FolderPath,
	type FollowObserver,
	type KindName,
	type NativeWatchable,
	type OrderedMember,
	type P4Principal,
	type Schema,
	sortedSplices,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, type ExecutionEnv, givesTo } from "@earendil-works/p4/v1/server";
import { type MachineHost, type MachineKeep, machineDenial } from "@earendil-works/p4/v1/server/environments";
import { HOME_FOLDER } from "./listed-location.ts";
import type { LookStatus } from "./look-status.ts";
import { promptPlugin } from "./plugin.ts";
import type { WatchTarget } from "./project-context.ts";

/** How long a location's object stays followed after its last holder: opened again soon, it is warm. */
export const LINGER_MS = 60_000;

/** A look's outcome: before the first look, the machine can't be reached now, or what it found. */
export type Looked<F extends { readonly kind: "found" }> =
	| { readonly kind: "reading" }
	| { readonly kind: "failed" }
	| F;

/** How to look at one location on its machine's host, `folder` a full path there. */
export type Look<F extends { readonly kind: "found" }> = {
	/**
	 * Starts watching what a look reads (with what the last look `found` reached beyond it: a link's target, a folder a
	 * `.git` makes count), calling `poke` at every report; the watchers' stops.
	 */
	readonly watch: (
		host: MachineHost,
		folder: string,
		found: F | undefined,
		poke: () => void,
		context: Context,
	) => Promise<readonly (() => Promise<void>)[]>;
	/** What is there; rejects when the machine can't answer. */
	readonly look: (host: MachineHost, folder: string, context: Context) => Promise<F>;
	/**
	 * Whether the watchers started for `covered` (the find they were started with; `undefined`: none yet) cover what
	 * `found` reached (none given: always): a link or a root more or less asks for new ones.
	 */
	readonly sameWatch?: (covered: F | undefined, found: F) => boolean;
};

/** Where to look, and where to show what was found. */
export type Followed<F extends { readonly kind: "found" }> = {
	readonly machine: MachineId;
	readonly kind: KindName;
	/** A full path, or `HOME_FOLDER`: the host's home. */
	readonly folder: FolderPath | typeof HOME_FOLDER;
	readonly keep: NativeWatchable<MachineKeep>;
	readonly shown: Writable<Looked<F>>;
};

/** Before the first look. */
export const READING = { kind: "reading" } as const;

/** The machine can't be reached now. */
const FAILED = { kind: "failed" } as const;

/**
 * Looks, and again at every report of the watchers or change of the keeper (see the file's head), until `ctx` ends. A
 * change of the keeper for another machine looks again at nothing: the machine reached is the same, its watchers
 * still report, and its last look found. Each look is counted (`pi.prompt.location-looks`).
 */
export async function followLocation<F extends { readonly kind: "found" }>(
	at: Followed<NoInfer<F>>,
	look: Look<F>,
	ctx: Context,
): Promise<void> {
	let wake = Promise.withResolvers<void>();
	const poke = () => wake.resolve();
	// Set by the watchers' reports (and at the start): what a look reads may have changed.
	let changed = true;
	const reported = () => {
		changed = true;
		poke();
	};
	const keeper = await at.keep.watch(ctx);
	keeper.start(async () => poke());
	let watched: Watched<F> | undefined;
	let last: Looked<F> = READING;
	try {
		for (;;) {
			// A fresh wake before the look: a change while it runs looks again after it.
			wake = Promise.withResolvers<void>();
			let next: Looked<F>;
			try {
				const host = await at.keep.value.reach(at.machine, at.kind, ctx);
				if (host === undefined) next = FAILED;
				else {
					const folder = at.folder === HOME_FOLDER ? host.home : at.folder;
					if (watched?.host !== host) {
						await stop(watched);
						const stops = await look.watch(host, folder, undefined, reported, ctx);
						watched = { host, found: undefined, stops };
						changed = true;
					}
					if (!changed && last.kind === "found") next = last;
					else {
						changed = false;
						ctx.telemetry.metrics?.counter(LOOKS).add(1);
						const found = await look.look(host, folder, ctx);
						next = found;
						if (look.sameWatch?.(watched.found, found) === false) {
							// It reached beyond the watchers' cover (a link, a new root): new watchers, then a look again, so a
							// change between the look and them is seen.
							await stop(watched);
							watched = { host, found, stops: await look.watch(host, folder, found, reported, ctx) };
							reported();
						} else watched = { ...watched, found };
					}
				}
			} catch (error) {
				if (ctx.abortSignal?.aborted === true) throw error;
				next = FAILED;
			}
			// The rows' lists keep unchanged rows (`orderedRows`), and an unchanged status sends nothing.
			if (next !== last) at.shown.set(next);
			last = next;
			await awaitWithContext(wake.promise, ctx);
		}
	} finally {
		await keeper.stop();
		await stop(watched);
	}
}

/** Counts the looks at locations (`pi.prompt.location-looks`): each one lists folders and reads files. */
const LOOKS = promptPlugin.id("location-looks");

/**
 * The machine's host the watchers were started for, what the look they cover found (`undefined` before the first look
 * on that host), and the watchers.
 */
type Watched<F> = {
	readonly host: MachineHost;
	readonly found: F | undefined;
	readonly stops: readonly (() => Promise<void>)[];
};

/** Stops `watched`'s watchers. */
async function stop(watched: Watched<unknown> | undefined): Promise<void> {
	await Promise.all(watched?.stops.map((stopIt) => stopIt()) ?? []);
}

/** A look's status for a list's `status` member. */
export function statusOf(looked: Looked<{ readonly kind: "found" }>): LookStatus {
	return looked.kind;
}

/**
 * An ordered member's attach over `shown` (a list reads it only while followed): the rows `rowsOf` takes from a find,
 * each with its place in it (`position`: the order found, which decides a name clash), none before the first look or
 * while the machine can't be reached; then the splices of each new look (an unchanged row keeps its object, so a look
 * finding the same sends nothing).
 */
export function orderedRows<F extends { readonly kind: "found" }, R extends object>(
	shown: NativeWatchable<Looked<F>>,
	order: OrderedMember<Schema<R & { readonly position: number }>>,
	rowsOf: (found: F) => readonly R[],
) {
	type Row = R & { readonly position: number };
	const rows = (looked: Looked<F>): Row[] =>
		// `found` is `F`'s kind alone.
		looked.kind === "found" ? rowsOf(looked as F).map((row, position) => ({ ...row, position })) : [];
	return async (observer: FollowObserver<Row[]>, ctx: Context) => {
		const watch = await shown.watch(ctx);
		let last = rows(watch.value);
		watch.start(async (call, context) => {
			if (call.kind === "failed") return observer.advance(call, context);
			const next = rows(call.value);
			const ops = sortedSplices(last, next, order);
			last = next;
			if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, context);
		});
		return { value: last, detach: () => void watch.stop() };
	};
}

/** Watches `targets` on `fs`, calling `poke` at every report; its stop, none where `fs` can't watch them. */
export async function watchOn(
	fs: ExecutionEnv,
	targets: readonly WatchTarget[],
	poke: () => void,
	context: Context,
): Promise<readonly (() => Promise<void>)[]> {
	if (targets.length === 0) return [];
	const started = await fs.watch(targets, poke, context);
	return started.ok ? [() => started.value.stop(BACKGROUND_CONTEXT)] : [];
}

/** A location list's admission: the machine's kind, from the server's answer. */
export type MachineAdmission = { readonly kind: KindName };

/**
 * A list's admission for `caller` (a person or a session's agents): the machine rule gives the machine at the workspace
 * (a person Use, the agents Work), live, with the machine's kind; else denied with the rule's message. An answer on a
 * thing that is no machine is none.
 */
export function admitByMachineRule(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	caller: Extract<Caller, { readonly kind: "person" | "agent" }>,
	self: AdmitSelf,
): Watchable<Admission<MachineAdmission>> {
	// The first admission, kept: a thing's kind never changes, and an unchanged admission re-admits nobody.
	let admitted: Admission<MachineAdmission> | undefined;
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

/**
 * A list's admission for a person or a session's agents by the machine rule (`admitByMachineRule`); the server itself,
 * no party, is denied with `denial`.
 */
export function admitPartiesByMachineRule(
	params: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
	denial: Admission<never>,
): Watchable<Admission<MachineAdmission>> {
	const caller = callerOfPrincipal(principal);
	return caller.kind === "server" ? constant(denial) : admitByMachineRule(params, caller, self);
}
