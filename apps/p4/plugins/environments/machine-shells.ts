// One machine's terminal profiles on the server (`MachineShells { machine, kind }`): the one source every reader of the
// machine's shells follows (each workspace's Settings, each session's New menu), so a refresh reaches them all. Read from
// the machine's daemon, which looks them up as it starts: what file checks find at once, then (`complete`) what programs
// it starts find; the list is told again when that comes. Nothing is cached here: the daemon keeps the list. Each list
// read saves the daemon's defaults as the machine's shells where none is saved yet (`ShellChoices.saveDefaults`), so
// the first read of a machine's shells, whoever reads them, sets them.

import {
	bool,
	type Context,
	type FacetHost,
	type FollowObserver,
	invalid,
	isChordError,
	KindName,
	type MessageData,
	method,
	obj,
	type P4Principal,
	type Reference,
	type RegistryValue,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { MachineConnections, type MachineKeep } from "./contract.server.ts";
import { MachineId, type ProfilesRead, ProfilesRead as ProfilesReadSchema, TerminalProfiles } from "./contract.ts";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";
import { ShellChoices } from "./shell-choices.ts";

/**
 * A machine's shells, by the machine and its kind (the keeper reaches a machine through its kind's connector): `listed`
 * while followed; `refresh` has the daemon look again, then every follower reads anew; `list` reads them once (with
 * `complete`, once the lookup is complete: at most the daemon's wait), refused in words when the machine can't list them.
 */
export const MachineShells = environmentsPlugin.local("machine-shells", {
	version: 1,
	params: { machine: MachineId, kind: KindName },
	members: {
		listed: whileFollowed(ProfilesReadSchema),
		refresh: method(obj({})),
		list: method(obj({ complete: bool() }), TerminalProfiles),
	},
});

/** Serves `MachineShells` on `host`. */
export function serveMachineShells(host: FacetHost<P4Principal>): void {
	host.serve(MachineShells, ({ machine, kind }, self) => {
		const reach: Reach = {
			machine,
			kind,
			keep: self.registry(MachineConnections),
			choices: self.get(ShellChoices, {}),
		};
		// A refresh's read: a new one, after the daemon looked again.
		const asked = self.writable(0);
		return {
			listed: self.follow(asked, async (_asked, observer: FollowObserver<ProfilesRead>, ctx) => {
				const first = await readOf(reach, false, ctx);
				let attached = true;
				// The rest of the lookup, told once it came; a refresh or a detach before it drops it.
				if (first.kind === "found" && !first.profiles.complete) {
					readOf(reach, true, ctx).then(
						(value) => {
							if (attached) observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, ctx);
						},
						// Ended with its follower (the reader let go): nobody waits for it.
						() => {},
					);
				}
				return {
					value: first,
					detach: () => {
						attached = false;
					},
				};
			}),
			refresh: async (_args, ctx) => {
				// A failure shows in the read that follows.
				await listed(reach, { refresh: true }, ctx).catch(() => {});
				asked.set(asked.value + 1);
				return null;
			},
			list: ({ complete }, ctx) => listed(reach, { complete }, ctx),
		};
	});
}

/** What a read goes through: the machine, its kind and the keeper that reach it, and the shells its defaults go to. */
type Reach = {
	readonly machine: MachineId;
	readonly kind: KindName;
	readonly keep: RegistryValue<MachineKeep>;
	readonly choices: Reference<typeof ShellChoices>;
};

/** The machine's shells as `listed` follows them (`complete`: once the lookup is complete): found, or why not. */
async function readOf(reach: Reach, complete: boolean, context: Context): Promise<ProfilesRead> {
	try {
		return { kind: "found", profiles: await listed(reach, { complete }, context) };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		// The refusals here carry `{ message }` as their details.
		const message = isChordError(error)
			? (error.details as { readonly message?: MessageData } | undefined)?.message
			: undefined;
		const details = error instanceof Error ? error.message : String(error);
		return message === undefined ? { kind: "failed", details } : { kind: "failed", message, details };
	}
}

/**
 * The machine's shells from its daemon, its defaults saved as the machine's shells where none is saved yet; refused in
 * words when it can't be reached or lists none (no daemon, an old one).
 */
async function listed(
	{ machine, kind, keep, choices }: Reach,
	options: { readonly refresh?: boolean; readonly complete?: boolean },
	context: Context,
): Promise<TerminalProfiles> {
	let host: Awaited<ReturnType<MachineKeep["reach"]>>;
	try {
		host = await keep.value.reach(machine, kind, context);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		throw refusal(machine, "profilesUnreachable", error);
	}
	if (host?.profiles === undefined) throw refusal(machine, "noProfiles", undefined);
	let profiles: TerminalProfiles;
	try {
		profiles = await host.profiles({ ...options, signal: context.abortSignal });
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		// pi-env's error (a trust boundary: the machine's answer): only a daemon without profiles lists none; any other
		// failure is the machine out of reach now.
		const old = typeof error === "object" && error !== null && "code" in error && error.code === "not_supported";
		throw refusal(machine, old ? "noProfiles" : "profilesUnreachable", error);
	}
	const rowOf = (id: string) => profiles.profiles.find((profile) => profile.id === id);
	const [commands, terminals] = [rowOf(profiles.execution), rowOf(profiles.interactive)];
	// The machine's answer (wire input): pi-env's protocol lists the defaults among the profiles.
	if (commands !== undefined && terminals !== undefined)
		await choices.saveDefaults({ machine, commands, terminals }, context);
	return profiles;
}

/** The refusal of a machine whose shells can't be listed now, in the words of message `key`. */
function refusal(machine: MachineId, key: "profilesUnreachable" | "noProfiles", cause: unknown): Error {
	const why = cause instanceof Error ? `: ${cause.message}` : "";
	return invalid("args", `environments: machine ${machine} can't list its shells now${why}`, {
		message: messages.message(key),
	});
}
