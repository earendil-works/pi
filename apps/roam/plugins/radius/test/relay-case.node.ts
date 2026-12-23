// What the component tests of the Pi's remote access do in the test process: how the relay (`relay-fixture.ts`) takes the
// Pi's connect, and the Pi's name of this device.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { relayFixture } from "./relay-fixture.ts";

/** Signs the case's Pi in to the relay's Radius, as its owner does on the command line. */
export async function signedIn(): Promise<void> {
	await signInRadius(caseServer().host, context);
}

/** Has the relay refuse the Pi's connects with `status` from now on. */
export async function relayRefuses(status: number): Promise<void> {
	(await relayFixture()).refusing = { status };
}

/** Has the relay leave the Pi's connects unanswered while `on`. */
export async function relayHolds(on: boolean): Promise<void> {
	const relay = await relayFixture();
	relay.holding?.resolve();
	relay.holding = on ? Promise.withResolvers<void>() : undefined;
}

/** Has the Pi know no Radius shell of its gateway, for this case: what it answers from now on names none. */
export async function noShell(): Promise<void> {
	process.env.PI_ROAM_RADIUS_SHELL = "";
}

/** This device's name, which the Pi has at Radius until an owner gives it one. */
export async function deviceName(): Promise<string> {
	return (await caseServer().host.registry(ServerRuntime, context)).value!.machine.hostname;
}
