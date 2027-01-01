// What the prompt plugin's server lists of a location share (`AgentsFilesList`, `SkillsList`, `TemplatesList`).
// One server-local object per location finds what is there once for every holder, however many hold the list; each
// list admits by its caller's access to the machine at the place alone (`MachineRules`: Use, Work, or Read), so the
// owner's and the agents' lists never wait on `pi.files`. For Read, a location's object is bound to the place
// (`LookBound`): it follows the place's folders (`PlaceFoldersOf`), looks only at a placed folder (its own path, no link
// on the way) inside them (else it fails: Read never lists what a link leads to, nor the home), and shows only what it
// found inside them, so no path outside (a parent folder's AGENTS.md, a machine-wide skill) reaches a person with Read;
// a location's object is kept per bound, so Use and the agents never pay for the check. What a look reads
// is watched before the look, and looked at again after each report and each change of the keeper's machines. A
// watcher stops for good when the keeper drops its connection: the next reach gives a new host, watched anew; on the
// same host the list stays as last found until the keeper changes. A machine that can't be reached shows `failed`
// until the keeper's next change. The objects linger a minute after their last holder, so Settings or the composer
// opened again finds them warm.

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
	type KindName,
	type NativeWatchable,
	type PiRoamPrincipal,
	type RegistryValue,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, type ExecutionEnv, givesTo } from "@earendil-works/pi-roam/v1/server";
import { type MachineHost, type MachineKeep, MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import { PlaceFoldersOf, PlaceRules } from "@earendil-works/pi-roam/v1/server/files";
import { HOME_FOLDER, type LookWithin, NO_PLACE } from "./listed-location.ts";
import type { Looked } from "./looked.ts";
import { promptPlugin } from "./plugin.ts";
import type { WatchTarget } from "./project-context.ts";

/** How long a location's object stays followed after its last holder: opened again soon, it is warm. */
export const LINGER_MS = 60_000;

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
	/** What of `found` has a path that is `within` (a look bound to a place: what a person with Read may see). */
	readonly inside: (found: F, within: (path: string) => boolean) => F;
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
	/** A full path (a stored location's, placed), or `HOME_FOLDER`: the host's home. */
	readonly folder: string;
	/** Where a look may go (see `LookBound`). */
	readonly bound: LookBound;
	readonly keep: NativeWatchable<MachineKeep>;
	readonly shown: Writable<Looked<F>>;
};

/**
 * Where a look may go: anywhere its folder leads (Use, Work), or only inside a place's folders (`folders`, followed: a
 * person with Read), by the files plugin's `rules`, showing only what it found there.
 */
export type LookBound =
	| { readonly kind: "machine" }
	| {
			readonly kind: "place";
			readonly folders: Watchable<readonly FolderPath[]>;
			readonly rules: RegistryValue<PlaceRules>;
	  };

/** Anywhere: one value. */
export const ANYWHERE: LookBound = { kind: "machine" };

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
	// A place's folders: a change of them filters again (a failure: none, Read sees less).
	let folders: readonly string[] = NONE;
	const bound = at.bound.kind === "place" ? at.bound : undefined;
	const place = await bound?.folders.watch(ctx);
	// The rules changing (the files plugin updated, or off) judges again what is shown.
	const ruled = await bound?.rules.watch(ctx);
	ruled?.start(async () => reported());
	/** Whether `path` is inside the place's folders, by the rules as they are now: throws while there are none. */
	const within = (path: string) => bound!.rules.value.inside({ folders, path });
	if (place !== undefined) {
		folders = place.value;
		place.start(async (call) => {
			folders = call.kind === "value" ? call.value : NONE;
			reported();
		});
	}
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
					else if (place !== undefined && !(await insideOn(host, at.folder, within, ctx))) {
						changed = false;
						next = FAILED;
					} else {
						changed = false;
						ctx.telemetry.metrics?.counter(LOOKS).add(1);
						const found = await look.look(host, folder, ctx);
						next = place === undefined ? found : look.inside(found, within);
						if (look.sameWatch?.(watched.found, found) === false) {
							// It reached beyond the watchers' cover (a link, a new root): new watchers, then a look
							// again, so a change between the look and them is seen.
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
			// A look finding what the last one did sends nothing: the lists' derives send only what changed in the value.
			if (next !== last) at.shown.set(next);
			last = next;
			await awaitWithContext(wake.promise, ctx);
		}
	} finally {
		await keeper.stop();
		await place?.stop();
		await ruled?.stop();
		await stop(watched);
	}
}

/** No folders: one value. */
const NONE: readonly string[] = [];

/**
 * Whether `folder` (a `ListedFolder`) may be looked at for a person with Read: a folder whose path is its own on `host`
 * (no link on the way), `within` the place's folders; never the home.
 */
async function insideOn(
	host: MachineHost,
	folder: string,
	within: (path: string) => boolean,
	context: Context,
): Promise<boolean> {
	if (folder === HOME_FOLDER || !within(folder)) return false;
	const real = await host.env.canonicalPath(folder, context);
	return real.ok && real.value === folder;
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

/**
 * A location list's admission: the machine's kind, from the server's answer, and where its look may go (`within`:
 * `place` for a person with Read alone).
 */
export type MachineAdmission = { readonly kind: KindName; readonly within: LookWithin };

/**
 * A list's admission for `caller` (a person or a session's agents) on `machine` at `workspace`, live, with the
 * machine's kind: their access there alone (`MachineRules`: a person's Use or Read, the agents' Work), else denied with
 * the machine rule's words. Where a person with Read may look is the location's object's to keep (`LookBound`).
 */
export function admitByMachineRule(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	caller: Extract<Caller, { readonly kind: "person" | "agent" }>,
	self: AdmitSelf,
): Watchable<Admission<MachineAdmission>> {
	return self.derive([givesTo(self, workspace, caller), self.registry(MachineRules)], ([given, rules]) => {
		const decision = rules.decideIn({ given, machine, caller });
		if (decision.kind === "none") return deny(decision.denial.text, decision.denial.message);
		// Not none: there is an answer on the machine (`machine` is the caller's text: own keys only).
		const kind = given[machine]!.kind;
		return allow({ kind, within: decision.kind === "read" ? "place" : "machine" });
	});
}

/**
 * A list's admission for a person or a session's agents by the machine rule (`admitByMachineRule`); the server itself,
 * no party, is denied with `denial`.
 */
export function admitPartiesByMachineRule(
	params: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
	denial: Admission<never>,
): Watchable<Admission<MachineAdmission>> {
	const caller = callerOfPrincipal(principal);
	return caller.kind === "server" ? constant(denial) : admitByMachineRule(params, caller, self);
}

/**
 * Where a location's object bound to `place` may look on `machine` (`ListedPlace`: `""` anywhere, else the workspace a
 * person with Read holds the list at), `self` the object's own.
 */
export function lookBound(place: string, machine: MachineId, self: Pick<AdmitSelf, "get" | "registry">): LookBound {
	if (place === NO_PLACE) return ANYWHERE;
	// A list's admission puts its workspace there for Read (`listedPlace`): an id it read from its params.
	const { folders } = self.get(PlaceFoldersOf, { workspace: place as WorkspaceId, machine });
	return { kind: "place", folders, rules: self.registry(PlaceRules) };
}

/** The place a location's object is bound to for an admission's `within` at `workspace` (see `ListedPlace`). */
export function listedPlace(within: LookWithin, workspace: WorkspaceId): string {
	return within === "place" ? workspace : NO_PLACE;
}
