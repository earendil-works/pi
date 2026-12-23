// This Pi's remote access through Radius (`RadiusRemote`, server code of this plugin only).
// The switch is off until an owner turns it on: it opens the Pi to its owner through Radius. Turning it off, signing
// out, signing in to another account, or a lock on the account being applied or held closed closes the link; Radius has no way for a Pi to remove its registration: it
// drops one offline for 30 days.
//
// The server id is a random UUID made once and kept, a new one only when another account or gateway signs in: Radius
// derives the Pi's origin from the organization, the principal and the server id, so a new id is a new origin,
// without the pages' storage and sign-ins of the old one.
//
// The Pi's name at Radius is the one an owner gave it, else the device's host name. Every connect carries it
// (`?name=`), and a rename while the link is up is sent at once (`PUT /v1/servers/<id>/name`), without a reconnect,
// which would drop every channel, the page's that made the rename among them. A rename that fails or comes while the
// link is down goes with the next connect. Radius keeps a copy for its shell; it never flows back.
//
// The relay names the Pi's addresses at Radius at each connect (its origin and where its invite links start); they are
// kept with the registration they belong to, so they hold across reconnects and restarts and go with a new server id,
// and are this Pi's relay address (`PublicAddresses`) while remote access is on and the Pi signed in: invite links at
// the join URL, a copied address at the Pi's page in the Radius shell (`relayAddress`), the origin only without one.
//
// While the link is kept, who may reach the Pi through Radius is reported at every connect and change
// (`access-report.ts`), the set computed by `ReportedAccess` held only while the link is kept; turning remote access
// off stops the reports and then reports no one, so Radius stops listing the Pi at once. A link
// redeemed by a Radius user joining is answered once Radius took a report naming them (at most `REPORTED_WAIT_MS`).
//
// The relay that admits the link's loopback requests marks them with a secret (`remote-mark.ts`); who stands behind
// one is the sign-in plugin's to read (`RelayedIdentities`, `remote-identities.ts`). A contribution holds the object
// for the plugin's life.

import {
	bool,
	type Context,
	contribute,
	type FacetHost,
	invalid,
	mapShared,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	type Problem,
	reportError,
	type Static,
	str,
	union,
	until,
	untilAborted,
	uuidv7,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { Forward, MachineForwards } from "@earendil-works/pi-roam/v1/ports";
import {
	effectsOpen,
	Http,
	type PublicAddress,
	PublicAddresses,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { RelayedIdentities, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	type AccessSet,
	type Connects,
	keepReported,
	NO_ACCESS,
	putAccess,
	type ReportState,
} from "./access-report.ts";
import { accountLock } from "./account-lock.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { MAX_REMOTE_NAME_LENGTH, RadiusAccount, RadiusServerId, RemoteName, RemoteStatus } from "./contract.ts";
import { deviceCarrier, forwardOf } from "./device-carrier.ts";
import { DeviceForwardsStore, MAX_FORWARDS, type StoredForward } from "./device-forwards.ts";
import { shellOf, shellPageOf } from "./gateway.ts";
import type { Principal } from "./identity.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, REMOTE_OFF_FIX, radiusError, SIGNED_OUT_FIX } from "./problems.ts";
import { radiusRequest } from "./radius-api.ts";
import { NO_ORIGINS, type RadiusAddresses, type RemoteOrigins } from "./relay-origins.ts";
import { Admitted, RadiusSignIn, RemoteOwnerSignIn, remoteIdentities, rosterProvider } from "./remote-identities.ts";
import { keepLink } from "./remote-link.ts";
import { RemoteMark } from "./remote-mark.ts";
import { ReportedAccess } from "./reported-access.ts";

/**
 * Remote access: whether it is `on`, how it stands (`status`), the server id this Pi last registered as (`server`,
 * `null` before its first link; kept when the switch goes off, as Radius keeps listing the Pi for a while), the Pi's
 * name at Radius (`name`), `setOn` (with `account`: for that account alone, refused once the Pi is signed in to another) and
 * `setName` (each answered once stored; the link follows).
 */
export const RadiusRemote = radiusPlugin.local("remote", {
	version: 1,
	params: {},
	members: {
		on: bool(),
		status: RemoteStatus,
		server: union([RadiusServerId, nul()]),
		name: RemoteName,
		setOn: method(obj({ on: bool(), account: opt(obj({ principal: str(), organization: str() })) })),
		setName: method(obj({ name: union([str(), nul()]) })),
	},
});

/**
 * The server id this Pi is registered as, and for whom: the gateway, the organization and the principal; and the Pi's
 * addresses at Radius the relay last named for it (`null`: none named yet).
 */
const Registration = obj({
	server: RadiusServerId,
	gateway: str(),
	organization: str(),
	principal: str(),
	addresses: union([obj({ origin: str(), joinUrl: str() }), nul()]),
});

/** A registration (see `Registration`). */
type Registration = Static<typeof Registration>;

/** The switch, the registration (`null`: none made yet), and the name an owner gave the Pi (`null`: none). */
export const Remote = radiusPlugin.document("remote", {
	schema: obj({ on: bool(), registration: union([Registration, nul()]), name: union([str(), nul()]) }),
	version: 1,
	initial: () => ({ on: false, registration: null, name: null }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

const OFF: RemoteStatus = { status: "off" };

/** How long a Radius user's redeemed link waits for Radius to take the report naming them. */
const REPORTED_WAIT_MS = 15_000;

/** This device forwards. */
const READY: MachineForwards["status"] = { kind: "ready" };

/** This device can't forward: the Pi isn't signed in to Radius. */
const SIGNED_OUT: MachineForwards["status"] = {
	kind: "unavailable",
	problem: { message: messages.message("forwardsSignedOut"), details: SIGNED_OUT_FIX },
};

/** This device can't forward: remote access is off. */
const REMOTE_OFF: MachineForwards["status"] = {
	kind: "unavailable",
	problem: { message: messages.message("forwardsRemoteOff"), details: REMOTE_OFF_FIX },
};

/** Serves `RadiusRemote` on `host`, and holds it for the plugin's life. */
export function serveRemote(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RadiusRemote, (_params, self) => {
		const remote = self.document(Remote);
		const lock = accountLock(self);
		const access = self.registry(RadiusAccess);
		const runtime = self.registry(ServerRuntime);
		const status = self.writable<RemoteStatus>(OFF);
		const mark = new RemoteMark();
		self.contribute(Http, { relays: [mark.relay] });
		const store = self.get(DeviceForwardsStore, {});
		// Index `by_port`, read whole: at most `MAX_FORWARDS`.
		const rows = self.liveQuery(store.forwards.all, {}, { first: MAX_FORWARDS });
		const stored = self.derive([rows], ([{ rows: now }]) => now);
		const origins = self.writable<RemoteOrigins>(NO_ORIGINS);
		self.contribute(SignInProviders, RadiusSignIn);
		// The last set Radius took: what a Radius user joining waits for (`reportedWith`).
		const committed = self.writable<AccessSet>(NO_ACCESS);
		const wanted = self.writable<RadiusAccessValue | undefined>(undefined);
		/**
		 * Waits until Radius took a report naming `user`, at most `REPORTED_WAIT_MS` (the answer goes then anyway: a
		 * failed report is logged); not at all while the link is not kept, nor for the owner, whom no report names.
		 */
		const reportedWith = async (user: string, ctx: Context) => {
			if (wanted.value === undefined || user === remote.value.registration?.principal) return;
			const bounded = withAbortSignal(AbortSignal.timeout(REPORTED_WAIT_MS), ctx);
			await until(committed, (set) => set.users.includes(user), bounded).catch(() => {});
		};
		const admitted = new Admitted();
		self.contribute(
			RelayedIdentities,
			remoteIdentities(() => remote.value.registration ?? undefined, admitted, reportedWith),
		);
		// The access to connect with: the sign-in's while the switch is on, none otherwise; a new one is a new link.
		const on = self.derive([remote], ([{ on }]) => on);
		// One mapper per origins value: a row that did not change keeps its forward's object, so the switch, a sign-in or
		// another row's change re-sends no unchanged forward to the carrier's followers.
		let mapper:
			| { readonly named: RemoteOrigins; readonly map: (rows: readonly StoredForward[]) => Forward[] }
			| undefined;
		const forwards = self.derive([stored, on, access, origins], ([now, isOn, signedIn, named]): MachineForwards => {
			if (mapper?.named !== named) mapper = { named, map: mapShared((row: StoredForward) => forwardOf(row, named)) };
			return { status: signedIn === undefined ? SIGNED_OUT : isOn ? READY : REMOTE_OFF, forwards: mapper.map(now) };
		});
		const port = () => runtime.value.listening()?.port;
		self.contribute(ForwardCarriers, [deviceCarrier({ forwards, store, port, origins: () => origins.value })]);
		// Who may reach the Pi through Radius now (`ReportedAccess`), mirrored while a link is kept (`mirrorAccess`).
		const set = self.writable<AccessSet>(NO_ACCESS);
		const connects = self.writable<Connects>({ count: 0, server: "" });
		const reported = self.derive([connects, set], ([told, now]): ReportState => ({ connects: told, set: now }));
		// No link while a lock on the account is being applied or held closed (`effectsOpen`): a restored switch on isn't
		// acted on before the lock's push lands, and a link kept is let go when one closes it.
		const open = effectsOpen(self, RadiusAccount.name);
		const want = () => wanted.set(on.value && open.value ? access.value : undefined);
		self.on(on, want);
		self.on(access, want);
		self.on(open, want);
		// Its own derive first, so a change of the switch or the registration changes no name.
		const chosen = self.derive([remote], ([now]) => now.name);
		const name = self.derive(
			[chosen, runtime],
			([given, now]): RemoteName => ({ chosen: given, device: now.machine.hostname }),
		);
		// The link up now (see the file's head): its access, its context, the server id it connected as and the name
		// Radius has for it; `undefined` while none is up.
		let up: { access: RadiusAccessValue; context: Context; server: string; name: string } | undefined;
		// One rename at a time, so a later one never lands before an earlier one.
		let naming = Promise.resolve();
		/** Sends Radius the Pi's name now if the link is up and Radius has another; a failure waits for the next connect. */
		const tellName = () => {
			naming = naming.then(async () => {
				const link = up;
				const now = nameOf(name.value);
				if (link === undefined || link.name === now || now === "" || link.context.abortSignal?.aborted) return;
				try {
					await putName(link.access, link.server, now, link.context);
					link.name = now;
				} catch (error) {
					if (!link.context.abortSignal?.aborted)
						reportError("radius: sending the Pi's name", error, link.context);
				}
			});
		};
		self.on(name, tellName);
		self.contribute(
			PublicAddresses,
			self.derive([remote, wanted], ([{ registration }, current]) =>
				current === undefined ||
				registration === null ||
				registration.addresses === null ||
				!sameOwner(registration, current)
					? null
					: relayAddress(registration, registration.addresses),
			),
		);
		/** The server id for `owner` at `gateway`: the one kept, or a new one when another account or gateway signs in. */
		const serverOf = async (gateway: string, owner: Principal, context: Context) => {
			const kept = remote.value.registration;
			if (kept !== null && sameOwner(kept, { gateway, ...owner })) return kept.server;
			const registration = { server: uuidv7(), gateway, ...owner, addresses: null };
			await remote.change((draft) => {
				draft.registration = registration;
			}, context);
			return registration.server;
		};
		/** Keeps `named` with the registration the link connected as, when they changed. */
		const keepAddresses = async (named: RadiusAddresses, context: Context) => {
			const was = remote.value.registration?.addresses;
			if (was?.origin === named.origin && was.joinUrl === named.joinUrl) return;
			await remote
				.change((draft) => {
					if (draft.registration !== null) draft.registration.addresses = { ...named };
				}, context)
				.catch((error: unknown) => {
					if (!context.abortSignal?.aborted) reportError("radius: keeping the Pi's addresses", error, context);
				});
		};
		/** Keeps the link of `current` until `context` aborts; a configuration that stops it is reported. */
		const keep = async (current: RadiusAccessValue, context: Context) => {
			// A status that says what the shown one says is not shown again: "offline, trying again" comes after every
			// failed connect, each a new object with the same words.
			const show = (now: RemoteStatus) => {
				if (now.status !== "online") up = undefined;
				if (!context.abortSignal?.aborted && !sameStatus(status.value, now)) status.set(now);
			};
			try {
				await keepLink(
					{
						access: current,
						mark,
						shell: shellOf(current.gateway),
						name: () => nameOf(name.value),
						port,
						serverOf: (owner, ctx) => serverOf(current.gateway, owner, ctx),
						show,
						forwards: stored,
						origins: (named) => {
							const was = origins.value;
							if (named.forward !== was.forward || named.publicForward !== was.publicForward) origins.set(named);
						},
						addresses: (named) => void keepAddresses(named, context),
						connected: (server, carried) => {
							up = { access: current, context, server, name: carried };
							tellName();
							connects.set({ count: connects.value.count + 1, server });
						},
						admitted,
					},
					context,
				);
			} catch (error) {
				show({ status: "offline", problem: problemOf(error, messages.message("remoteFailed")) });
				reportError("radius: the link to Radius stopped", error, context);
			}
		};
		/**
		 * Mirrors `ReportedAccess` for the link of `current` into `set` until `lifetime` ends (holding it only so long);
		 * its failure goes to the log.
		 */
		const mirrorAccess = async (current: RadiusAccessValue, lifetime: Context) => {
			const params = { provider: rosterProvider(current.gateway), owner: current.principal };
			await runtime.value.host
				.root(async (ctx) => {
					const watch = await (await ctx.get(ReportedAccess, params)).set.watch(ctx);
					set.set(watch.value);
					try {
						watch.start(async (call) => {
							if (call.kind === "value") set.set(call.value);
						});
						await untilAborted(lifetime);
					} finally {
						await watch.stop();
					}
				}, lifetime)
				.catch((error: unknown) => {
					if (!lifetime.abortSignal?.aborted)
						reportError("radius: following who may reach this Pi", error, lifetime);
				});
		};
		self.onLive(async (ctx) => {
			want();
			let current = wanted.value;
			for (;;) {
				const stop = new AbortController();
				const kept = withAbortSignal(stop.signal, ctx);
				// A new link: Radius took nothing of it yet.
				committed.set(NO_ACCESS);
				set.set(NO_ACCESS);
				const running =
					current === undefined
						? Promise.resolve()
						: Promise.all([
								keep(current, kept),
								mirrorAccess(current, kept),
								keepReported(current, reported, (taken) => committed.set(taken), stop.signal, ctx),
							]);
				const seen = current;
				try {
					current = await until(wanted, (now) => now !== seen, ctx);
				} catch {
					// The object ended.
					return;
				} finally {
					stop.abort();
					if (!ctx.abortSignal?.aborted) status.set(OFF);
					await running;
				}
				// Turned off on purpose: Radius lets no one in from now on, sent after the last report of the link (a
				// failure goes to the log; Radius drops a Pi offline for 30 days anyway).
				const registration = remote.value.registration;
				if (!on.value && seen !== undefined && registration !== null && sameOwner(registration, seen)) {
					await putAccess(seen, registration.server, NO_ACCESS, ctx).catch((error: unknown) =>
						reportError("radius: reporting that no one may reach this Pi", error, ctx),
					);
				}
			}
		});
		return {
			on,
			status: self.derive([status], ([now]) => now),
			server: self.derive([remote], ([{ registration }]) => registration?.server ?? null),
			name,
			setOn: async ({ on: next, account }, ctx) => {
				await self.tx(async (tx) => {
					const draft = await tx.draft(remote);
					const from = draft.on;
					draft.on = next;
					// Refused at the commit while device policy's lock keeps the switch as it is.
					tx.check(() => {
						lock("remote", from, next, ctx);
						if (account !== undefined && !sameAccount(access.value, account))
							throw invalid("args", "radius: the Pi's Radius account changed meanwhile");
					});
				}, ctx);
				return null;
			},
			setName: async ({ name: given }, ctx) => {
				const normal = given === null ? null : normalName(given);
				await remote.change((draft) => {
					draft.name = normal;
				}, ctx);
				return null;
			},
		};
	});
	contribute(host, radiusPlugin.id("remote-holder"), (object) => {
		object.get(RadiusRemote, {});
		object.contribute(SignInProviders, RemoteOwnerSignIn);
	});
}

/** The name Radius gets: the one an owner gave the Pi, else the device's. */
function nameOf({ chosen, device }: RemoteName): string {
	return chosen ?? device;
}

/**
 * `given` as one trimmed line without control characters, at most `MAX_REMOTE_NAME_LENGTH` characters; `null` when
 * nothing is left (the device's name stands).
 */
function normalName(given: string): string | null {
	const line = given
		.replace(/\p{Cc}|\p{Cf}/gu, " ")
		.replace(/\s+/gu, " ")
		.trim();
	const clipped = Array.from(line).slice(0, MAX_REMOTE_NAME_LENGTH).join("").trim();
	return clipped === "" ? null : clipped;
}

/** Tells Radius the Pi's name at `server` (`PUT /v1/servers/<id>/name`); a refusal throws, saying Radius's status. */
async function putName(access: RadiusAccessValue, server: string, name: string, context: Context): Promise<void> {
	const bearer = await access.token(context);
	const path = `/v1/servers/${encodeURIComponent(server)}/name`;
	const response = await radiusRequest(access.gateway, bearer, "PUT", path, context, { name });
	await response.body?.cancel();
	if (!response.ok) throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}`);
}

/** Whether `access` is `account`'s. */
function sameAccount(
	access: RadiusAccessValue | undefined,
	account: { readonly principal: string; readonly organization: string },
): boolean {
	return access?.principal === account.principal && access.organization === account.organization;
}

/** Whether `registration` is the one of `owner`: the same gateway, organization and principal. */
function sameOwner(
	registration: { readonly gateway: string; readonly organization: string; readonly principal: string },
	owner: { readonly gateway: string; readonly organization: string; readonly principal: string },
): boolean {
	return (
		registration.gateway === owner.gateway &&
		registration.organization === owner.organization &&
		registration.principal === owner.principal
	);
}

/** Whether two remote statuses say the same, field by field (a problem by its message and details). */
function sameStatus(a: RemoteStatus, b: RemoteStatus): boolean {
	switch (a.status) {
		case "off":
		case "connecting":
			return b.status === a.status;
		case "online":
			return b.status === "online" && b.url === a.url;
		case "offline":
			return b.status === "offline" && sameProblem(a.problem, b.problem);
	}
}

/** Whether two problems say the same: their message (namespace, key, params) and details. */
function sameProblem(a: Problem, b: Problem): boolean {
	return (
		a.details === b.details &&
		a.message.namespace === b.message.namespace &&
		a.message.key === b.message.key &&
		a.message.params.length === b.message.params.length &&
		a.message.params.every((param, at) => Object.is(param, b.message.params[at]))
	);
}

/**
 * The Pi's relay address for `registration` with its `addresses` at Radius: a copied address starts at the Pi's page in
 * the Radius shell, where Radius signs the reader in (its own origin at the relay signs no one in outside the shell),
 * else, with no shell known for the gateway, at that origin.
 */
function relayAddress(registration: Registration, addresses: RadiusAddresses): PublicAddress {
	const shell = shellOf(registration.gateway);
	const base =
		shell === undefined ? addresses.origin : shellPageOf(shell, registration.organization, registration.server);
	return { kind: "relay", base, joinUrl: addresses.joinUrl };
}
