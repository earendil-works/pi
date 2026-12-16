// This Pi's remote access through Radius (`RadiusRemote`, server code of this plugin only).
// The switch is off until an owner turns it on: it opens the Pi to its owner through Radius. Turning it off, signing
// out or signing in to another account closes the link; Radius has no way for a Pi to remove its registration: it
// drops one offline for 30 days.
//
// The server id is a random UUID made once and kept, a new one only when another account or gateway signs in: Radius
// derives the Pi's origin from the organization, the principal and the server id, so a new id is a new origin,
// without the pages' storage and sign-ins of the old one.
//
// The relay names the Pi's addresses at Radius at each connect (its origin and where its invite links start); they are
// kept with the registration they belong to, so they hold across reconnects and restarts and go with a new server id,
// and are this Pi's public addresses (`PublicAddresses`) while remote access is on and the Pi signed in.
//
// While the link is kept, who may reach the Pi through Radius is reported at every connect and change
// (`access-report.ts`); turning remote access off reports no one first, so Radius stops listing the Pi at once. A link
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
	mapShared,
	method,
	nul,
	obj,
	type P4Principal,
	PI_WORKSPACE,
	type Problem,
	reportError,
	type Static,
	str,
	union,
	until,
	uuidv7,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import type { Forward, MachineForwards } from "@earendil-works/p4/v1/ports";
import { Http, type PublicAddress, PublicAddresses, RolePersons, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ForwardCarriers } from "@earendil-works/p4/v1/server/ports";
import { RelayedIdentities, SignInFlow, SignInProviders, SignIns } from "@earendil-works/p4/v1/server/sign-in";
import {
	type AccessSet,
	admissionsOf,
	type Connects,
	keepReported,
	NO_ACCESS,
	putAccess,
	type ReportState,
	usersOf,
} from "./access-report.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { RadiusServerId, RemoteStatus } from "./contract.ts";
import { deviceCarrier, forwardOf } from "./device-carrier.ts";
import { DeviceForwardsStore, MAX_FORWARDS, type StoredForward } from "./device-forwards.ts";
import { shellOf } from "./gateway.ts";
import type { Principal } from "./identity.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, REMOTE_OFF_FIX, SIGNED_OUT_FIX } from "./problems.ts";
import { NO_ORIGINS, type RemoteOrigins } from "./relay-origins.ts";
import {
	ADMISSION_PROVIDER,
	RadiusSignIn,
	RemoteOwnerSignIn,
	remoteIdentities,
	rosterProvider,
} from "./remote-identities.ts";
import { keepLink } from "./remote-link.ts";
import { RemoteMark } from "./remote-mark.ts";

/**
 * Remote access: whether it is `on`, how it stands (`status`), the server id this Pi last registered as (`server`,
 * `null` before its first link; kept when the switch goes off, as Radius keeps listing the Pi for a while), and
 * `setOn` (answered once stored; the link follows).
 */
export const RadiusRemote = radiusPlugin.local("remote", {
	version: 2,
	params: {},
	members: {
		on: bool(),
		status: RemoteStatus,
		server: union([RadiusServerId, nul()]),
		setOn: method(obj({ on: bool() })),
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

/** The switch, and the registration (`null`: none made yet). */
export const Remote = radiusPlugin.document("remote", {
	schema: obj({ on: bool(), registration: union([Registration, nul()]) }),
	// 2: a registration's `addresses`.
	version: 2,
	// Version 1's value, checked by its schema as it was written: its registration has no addresses named yet.
	migrate: (old) => {
		const { on, registration } = old as { on: boolean; registration: Omit<Registration, "addresses"> | null };
		return { on, registration: registration === null ? null : { ...registration, addresses: null } };
	},
	initial: () => ({ on: false, registration: null }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

const OFF: RemoteStatus = { status: "off" };

/** The most identities of the roster's provider read for the access report: far more than an organization's people. */
const IDENTITIES_MAX = 100_000;

/** The most sign-ins of admissions read for the access report: each admission's, far more than Radius takes. */
const SIGN_INS_MAX = 100_000;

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
export function serveRemote(host: FacetHost<P4Principal>): void {
	host.serve(RadiusRemote, (_params, self) => {
		const remote = self.document(Remote);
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
		self.contribute(
			RelayedIdentities,
			remoteIdentities(() => remote.value.registration ?? undefined, reportedWith),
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
		// Who may reach the Pi through Radius (`access-report.ts`): the identities of the registration's provider, by
		// subject, whose person has a role. Read whole up to `IDENTITIES_MAX`.
		const provider = self.derive([remote], ([{ registration }]) =>
			registration === null ? "" : rosterProvider(registration.gateway),
		);
		const identities = self.liveQuery(
			self.get(SignInFlow, {}).identities.ofProvider,
			self.derive([provider], ([now]) => ({ provider: now })),
			{ first: IDENTITIES_MAX },
		);
		const roles = self.get(RolePersons, { workspace: PI_WORKSPACE }).persons;
		// The admissions: the subjects of the live sign-ins of admission identities, by subject.
		const signIns = self.get(SignIns, {});
		const admitted = self.liveQuery(
			signIns.rows.ofProvider,
			{ provider: ADMISSION_PROVIDER },
			{ first: SIGN_INS_MAX },
		);
		const set = self.derive(
			[identities, roles, remote, admitted],
			([{ rows }, persons, { registration }, admissions]): AccessSet => ({
				users: usersOf(rows, persons, registration?.principal),
				admissions: admissionsOf(admissions.rows),
			}),
		);
		const connects = self.writable<Connects>({ count: 0, server: "" });
		const reported = self.derive([connects, set], ([told, now]): ReportState => ({ connects: told, set: now }));
		const want = () => wanted.set(on.value ? access.value : undefined);
		self.on(on, want);
		self.on(access, want);
		self.contribute(
			PublicAddresses,
			self.derive([remote, wanted], ([{ registration }, current]) =>
				current !== undefined && registration !== null && sameOwner(registration, current)
					? registration.addresses
					: null,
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
		const keepAddresses = async (named: PublicAddress, context: Context) => {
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
				if (!context.abortSignal?.aborted && !sameStatus(status.value, now)) status.set(now);
			};
			try {
				await keepLink(
					{
						access: current,
						mark,
						shell: shellOf(current.gateway),
						name: runtime.value.machine.hostname,
						port,
						serverOf: (owner, ctx) => serverOf(current.gateway, owner, ctx),
						show,
						forwards: stored,
						origins: (named) => {
							const was = origins.value;
							if (named.forward !== was.forward || named.publicForward !== was.publicForward) origins.set(named);
						},
						addresses: (named) => void keepAddresses(named, context),
						connected: (server) => connects.set({ count: connects.value.count + 1, server }),
						admitted: async (admission, ctx) => {
							const identity = { provider: ADMISSION_PROVIDER, subject: admission };
							try {
								return (await signIns.rows.ofIdentity.page(identity, 1, ctx)).items.length > 0;
							} catch (error) {
								reportError("radius: reading whether a joiner was signed in", error, ctx);
								return false;
							}
						},
					},
					context,
				);
			} catch (error) {
				show({ status: "offline", problem: problemOf(error, messages.message("remoteFailed")) });
				reportError("radius: the link to Radius stopped", error, context);
			}
		};
		self.onLive(async (ctx) => {
			want();
			let current = wanted.value;
			for (;;) {
				const stop = new AbortController();
				const kept = withAbortSignal(stop.signal, ctx);
				const running =
					current === undefined
						? Promise.resolve()
						: Promise.all([
								keep(current, kept),
								keepReported(current, reported, (set) => committed.set(set), kept),
							]);
				try {
					const seen = current;
					current = await until(wanted, (now) => now !== seen, ctx);
				} catch {
					// The object ended.
					return;
				} finally {
					stop.abort();
					if (!ctx.abortSignal?.aborted) status.set(OFF);
					await running;
				}
			}
		});
		return {
			on,
			status: self.derive([status], ([now]) => now),
			server: self.derive([remote], ([{ registration }]) => registration?.server ?? null),
			setOn: async ({ on: next }, ctx) => {
				const current = wanted.value;
				const registration = remote.value.registration;
				// Turned off on purpose: Radius lets no one in from now on (a failure goes to the log; Radius drops a
				// Pi offline for 30 days anyway).
				if (!next && current !== undefined && registration !== null && sameOwner(registration, current)) {
					await putAccess(current, registration.server, NO_ACCESS, ctx).catch((error: unknown) =>
						reportError("radius: reporting that no one may reach this Pi", error, ctx),
					);
				}
				await remote.change((draft) => {
					draft.on = next;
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
