// This device's pi-env agent for This device's Settings (`RadiusThisDevice`, `admitOwner`), and the two changes an owner
// makes to it from there or from the Radius thing (`setDevice`, `replaceDevice`): each wakes the sync once the agent
// changed, so the listing marks This device's row at once (and the sync deletes a Radius machine made of it before).

import type { Ctx, FacetHost, PiRoamPrincipal, Reference } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { admitOwner, OneThing } from "@earendil-works/pi-roam/v1/server";
import { deviceAgentV1, RadiusDeviceAgent } from "./device-agent.ts";
import { RadiusThisDevice } from "./own.ts";
import { RadiusSync } from "./sync.ts";

/** Serves `RadiusThisDevice` on `host`. */
export function serveThisDevice(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RadiusThisDevice,
		(_params, _principal, _admitted, self) => {
			const device = self.get(RadiusDeviceAgent, {});
			const sync = self.get(RadiusSync, {});
			return {
				machine: self.get(OneThing, { kind: ThisDevice.name }).thing,
				device: device.device,
				setDevice: (args, ctx) => setDevice(device, sync, args.on, ctx),
				replaceDevice: (_args, ctx) => replaceDevice(device, sync, ctx),
				manageDevice: (_args, ctx) => device.manage({}, ctx),
			};
		},
		{ admit: admitOwner, accepts: { 1: { state: { device: deviceAgentV1 } } } },
	);
}

/** Adds This device to Radius (`on`) or removes it there, then a sync pass. The caller is an owner. */
export async function setDevice(
	device: Reference<typeof RadiusDeviceAgent>,
	sync: Reference<typeof RadiusSync>,
	on: boolean,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	if (on) await device.enable({}, ctx);
	else await device.disable({}, ctx);
	await sync.wake({}, ctx);
	return null;
}

/** Replaces This device's agent of another account or gateway with the Pi's, then a sync pass. The caller is an owner. */
export async function replaceDevice(
	device: Reference<typeof RadiusDeviceAgent>,
	sync: Reference<typeof RadiusSync>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	await device.replace({}, ctx);
	await sync.wake({}, ctx);
	return null;
}
