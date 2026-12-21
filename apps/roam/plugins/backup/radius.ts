// The Radius target type: the owner's Radius account, through the owner's Radius access (`RadiusAccess`).
// Radius names a user's slots and their bodies from (organization, user) alone, so a new Pi signed in as the same
// person finds them. The settings record the organization: the same person in another organization is another
// account, so a choice opens only while the access is to that organization. Slots name this Pi's backup device, which
// is also its server id at Radius.

import {
	type Context,
	contribute,
	type FacetHost,
	obj,
	opt,
	type PiRoamPrincipal,
	type SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { RadiusAccess, type RadiusAccessValue } from "@earendil-works/pi-roam/v1/server/radius";
import { BackupDevice } from "./device.ts";
import { messages } from "./messages.ts";
import type { DeviceId } from "./own.ts";
import { backupPlugin } from "./plugin.ts";
import { RadiusSyncRemote } from "./radius-remote.ts";
import { BackupTargets, type BackupTargetType, type Opened } from "./targets.ts";

/** Contributes the Radius target type on `host`, through the owner's Radius access, its slots named with this Pi. */
export function serveRadiusTarget(host: FacetHost<PiRoamPrincipal>): void {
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
 * organization's name, not its id): a choice stores the one this Pi is signed in to (what its open answers), and
 * opening one without it takes that one too (and answers it, to be stored).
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
	const deleteSession = (session: SessionId, ctx: Context) => remote.deleteSession(session, ctx);
	const target = { remote, device: serverId, deleteSession, close: async () => {} };
	return { kind: "open", target, settings: { organization } };
}
