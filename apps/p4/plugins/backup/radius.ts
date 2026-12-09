// The Radius target type (ERNDL-1161): the owner's Radius account, through the owner's Radius access (`RadiusAccess`:
// the gateway, the organization and a fresh bearer; the Radius plugin's sign-in contributes it). Radius keeps the
// slots of one (organization, user) in one Durable Object and their bodies in R2, both named from those two ids alone,
// so a new Pi signed in as the same person finds them (`radius-remote.ts`). The settings record the organization: the
// same person in another organization is another account, so a choice opens only while the access is to that
// organization. Slots name this Pi's backup device, which is also its server id at Radius. Radius cannot delete a
// session's slots yet: a session deleted here is marked deleted in its description (`DELETED`), which a restore skips;
// its bytes stay at Radius until Radius can delete them.

import {
	type Context,
	contribute,
	type FacetHost,
	obj,
	opt,
	type P4Principal,
	type SessionId,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import { RadiusAccess, type RadiusAccessValue } from "@earendil-works/p4/v1/server";
import type { DeviceId } from "./contract.ts";
import { BackupDevice } from "./device.ts";
import { messages } from "./messages.ts";
import { backupPlugin } from "./plugin.ts";
import { RadiusSyncRemote } from "./radius-remote.ts";
import { BackupTargets, type BackupTargetType, DELETED, type Opened } from "./targets.ts";

/** Contributes the Radius target type on `host`, through the owner's Radius access, its slots named with this Pi. */
export function serveRadiusTarget(host: FacetHost<P4Principal>): void {
	contribute(host, backupPlugin.id("radius-target"), (self) => {
		const access = self.registry(RadiusAccess);
		const device = self.get(BackupDevice, {});
		self.contribute(
			BackupTargets,
			radiusTarget(
				() => access.value,
				async () => device.device.value,
			),
		);
	});
}

/**
 * A Radius target's settings: the organization whose account holds the backups. A page names none (it knows the
 * organization's name, not its id): a choice stores the one this Pi is signed in to (`complete`), and opening one
 * without it takes that one too.
 */
const RadiusSettings = obj({ organization: opt(str({ min: 1, max: 200 })) });

/** The Radius target type, through the access `access` gives now, naming slots with this Pi's device (`device`). */
export function radiusTarget(
	access: () => RadiusAccessValue | undefined,
	device: () => Promise<DeviceId>,
): BackupTargetType {
	return {
		type: "radius",
		label: messages.message("radius"),
		settings: RadiusSettings,
		// `openChoice` checked them against `RadiusSettings` before this open.
		open: (settings, context) => openRadius(settings as Static<typeof RadiusSettings>, access, device, context),
		complete: async (settings) => {
			const { organization } = settings as Static<typeof RadiusSettings>;
			const now = access();
			// Signed out: kept as it is, and refused by the open that follows.
			return organization !== undefined || now === undefined ? settings : { organization: now.organization };
		},
		// One person's account in one organization is one place.
		samePlace: (a, b) =>
			(a as Static<typeof RadiusSettings>).organization === (b as Static<typeof RadiusSettings>).organization,
	};
}

/** Opens the owner's account in `organization`, while this Pi's Radius access is to it. */
async function openRadius(
	settings: Static<typeof RadiusSettings>,
	access: () => RadiusAccessValue | undefined,
	device: () => Promise<DeviceId>,
	_context: Context,
): Promise<Opened> {
	const signedIn = access();
	if (signedIn === undefined) return { kind: "unreachable", message: messages.message("radiusSignedOut") };
	const organization = settings.organization ?? signedIn.organization;
	if (signedIn.organization !== organization) {
		return { kind: "invalid", message: messages.message("radiusOtherOrganization") };
	}
	const serverId = await device();
	// The access is read at each request: a sign-out stops the uploads, a refreshed token is used at once.
	const remote = new RadiusSyncRemote(async (ctx) => {
		const now = access();
		if (now === undefined || now.organization !== organization) throw new Error("radius: signed out of Radius");
		return { gateway: now.gateway, serverId, token: await now.token(ctx) };
	});
	const deleteSession = (session: SessionId, ctx: Context) => remote.putMeta(session, DELETED, ctx);
	return { kind: "open", target: { remote, device: serverId, deleteSession, close: async () => {} } };
}
