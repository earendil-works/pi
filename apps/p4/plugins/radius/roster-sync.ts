// Syncs the connected Radius organization's people and groups into Pi. Losing the connection suspends group access.

import {
	type Context,
	contribute,
	type FacetHost,
	type P4Principal,
	type Reference,
	reportError,
	sleep,
	until,
	type Writable,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	People,
	type PluginGroupSource,
	PluginGroupSources,
	type PluginRosterScope,
} from "@earendil-works/p4/v1/server";
import { SignInFlow } from "@earendil-works/p4/v1/server/sign-in";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { DEFAULT_GATEWAY } from "./gateway.ts";
import { RosterReadError, readGroups, readRoster } from "./organization-roster.ts";
import { RADIUS_SIGN_IN_PROVIDER, radiusPlugin } from "./plugin.ts";

type RosterSync = {
	readonly flow: Reference<typeof SignInFlow>;
	readonly people: Reference<typeof People>;
	readonly groupSource: Writable<PluginGroupSource | null>;
};

const REFRESH_MS = 5 * 60_000;
const RETRY_MS = 60_000;

/** Starts a refresh on connect and repeats it until that connection changes. */
export function serveRosterSync(host: FacetHost<P4Principal>): void {
	contribute(host, radiusPlugin.id("roster-sync"), (self) => {
		const access = self.registry(RadiusAccess);
		const groupSource = self.writable<PluginGroupSource | null>(null);
		const sync = { flow: self.get(SignInFlow, {}), people: self.get(People, {}), groupSource };
		self.contribute(PluginGroupSources, groupSource);
		self.onLive(async (ctx) => {
			let current = access.value;
			for (;;) {
				const seen = current;
				const stop = new AbortController();
				const running = seen === undefined ? undefined : syncWhileConnected(seen, sync, stop.signal, ctx);
				try {
					current = await until(access, (value) => value !== seen, ctx);
				} catch {
					return;
				} finally {
					stop.abort();
					if (!ctx.abortSignal?.aborted) groupSource.set(null);
					await running;
				}
			}
		});
	});
}

async function syncWhileConnected(access: RadiusAccessValue, sync: RosterSync, signal: AbortSignal, ctx: Context) {
	const source: PluginRosterScope = {
		plugin: radiusPlugin.name,
		// The default namespace is unchanged. Another deployment does not vouch for the same user IDs.
		provider:
			access.gateway === DEFAULT_GATEWAY ? RADIUS_SIGN_IN_PROVIDER : `${RADIUS_SIGN_IN_PROVIDER}:${access.gateway}`,
		scope: access.organization,
	};
	const connected = withAbortSignal(signal, ctx);
	let failures = 0;
	while (!connected.abortSignal?.aborted) {
		const failure = await refresh(access, source, sync, connected, ctx);
		if (connected.abortSignal?.aborted) return;
		if (failure === undefined) failures = 0;
		// A brief outage can clear by the next pass. Report a sustained failure once, until a pass succeeds.
		else if (++failures === 2) reportError(`radius: ${failure.stage} sync still failing`, failure.reason, ctx);
		try {
			await sleep(failure === undefined ? REFRESH_MS : RETRY_MS, connected);
		} catch {
			return;
		}
	}
}

async function refresh(
	access: RadiusAccessValue,
	source: PluginRosterScope,
	{ flow, people, groupSource }: RosterSync,
	connected: Context,
	ctx: Context,
): Promise<{ stage: "people" | "groups"; reason: string } | undefined> {
	let stage: "people" | "groups" = "people";
	let reason = "Could not get a Radius access token";
	try {
		const bearer = await access.token(connected);
		reason = "Could not read the Radius members response";
		const roster = await readRoster(access, bearer, connected);
		connected.abortSignal?.throwIfAborted();
		reason = "Pi could not apply the Radius people roster";
		// The people list can be valid even when it can't vouch for group access. Suspend at once, before
		// enrolling people or reading the group list: an empty group list must not remove grants on this pass.
		if (roster.memberships === null) groupSource.set(null);
		// Finish recording verified identities even if the owner disconnects during enrollment.
		await flow.syncPeople({ source, exclude: access.principal, members: roster.people }, ctx);

		stage = "groups";
		if (roster.memberships === null)
			return { stage, reason: "Radius members response contained invalid group memberships" };
		reason = "Could not read the Radius groups response";
		const groups = await readGroups(access, bearer, roster.memberships, connected);
		connected.abortSignal?.throwIfAborted();
		reason = "Pi could not apply the Radius group roster";
		// A first commit may write the group snapshot, but Share only offers the groups after it commits.
		if (groupSource.value === null) groupSource.set({ kind: "connected", source });
		await people.syncPluginGroups({ source, groups }, connected);
		connected.abortSignal?.throwIfAborted();
		if (groupSource.value?.kind !== "verified") groupSource.set({ kind: "verified", source });
	} catch (error) {
		if (connected.abortSignal?.aborted) return;
		groupSource.set(null);
		// A thrown value can contain data from the roster or a token response. Use only a fixed reason.
		return { stage, reason: error instanceof RosterReadError ? error.message : reason };
	}
}
