// What the Radius plugin's component tests do in the test process: the Pi signed in to the stand-in Radius
// (`radius-fixture.ts`), what Radius lists and how it answers, this computer's agent, and what the owner's other page
// does.

import { BACKGROUND_CONTEXT as context, type PersonId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow } from "@earendil-works/pi-roam/v1/server/sign-in";
import { caseServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ORGANIZATION, PRINCIPAL, signInRadius } from "../../../test/radius-stand-in.ts";
import type { RadiusMachineId } from "../contract.ts";
import { RadiusDeviceAgent } from "../device-agent.ts";
import { rosterProvider } from "../remote-identities.ts";
import { NOT_ENROLLED, type StandInCall, type StandInState, type StandInStatus } from "./pi-env-stand-in.ts";
import { type GatewayModel, gatewayModel } from "./radius.ts";
import { NO_AGENT, radiusFixture } from "./radius-fixture.ts";
import { machinesIn, syncNow } from "./radius-world.ts";

/** Signs the case's Pi in to Radius, as its owner does on the command line. */
export async function signedIn(): Promise<void> {
	await signInRadius(caseServer().host, context);
}

/** A machine as Radius lists it. */
export type AtRadius = { readonly serverId: string; readonly name: string; readonly status: "online" | "offline" };

/** Has Radius list `machines` from now on, and the Pi's sync see that. */
export async function radiusLists(machines: readonly AtRadius[]): Promise<void> {
	const { radius } = await radiusFixture();
	radius.machines.splice(0, radius.machines.length, ...machines.map((machine) => ({ ...machine })));
	await syncNow(caseServer().host);
}

/** Sets how Radius answers from now on; what is left out stays. */
export async function radiusAnswers(how: {
	/** Its list of machines fails. */
	readonly listingDown?: boolean;
	/** Its list of models fails. */
	readonly configDown?: boolean;
	/** The models it lists, by id, each with a prompt cache of five minutes, or an hour. */
	readonly models?: readonly string[];
	/** It takes the sign-in no more: neither its bearer nor a refresh of it. */
	readonly refusing?: boolean;
}): Promise<void> {
	const { radius } = await radiusFixture();
	if (how.listingDown !== undefined) radius.listingDown = how.listingDown;
	if (how.configDown !== undefined) radius.configDown = how.configDown;
	if (how.models !== undefined)
		radius.models = how.models.map(
			(id): GatewayModel => ({ ...gatewayModel(id), promptCache: { short: 300, long: 3600 } }),
		);
	if (how.refusing !== undefined) radius.refusing = radius.oauth.refuseRefresh = how.refusing;
}

/** A sync pass of the Pi's, waited for. */
export async function synced(): Promise<void> {
	await syncNow(caseServer().host);
}

/** The Radius machine in Pi of Radius server `server`. */
export async function machineInPi(server: string): Promise<RadiusMachineId> {
	const { host } = caseServer();
	const pi = await (await host.get(Things, {}, context)).pi({}, context);
	const found = (await machinesIn(host, pi)).find((one) => one.server === server);
	if (found === undefined) throw new Error(`no Radius machine of ${server} in Pi`);
	return found.thing;
}

/** Deletes the Radius machine in Pi of Radius server `server`, as a person does by hand. */
export async function deletedByHand(server: string): Promise<void> {
	const { host } = caseServer();
	const pi = await (await host.get(Things, {}, context)).pi({}, context);
	await (await thingsStore(host, context)).remove({ workspace: pi, thing: await machineInPi(server) }, context);
}

/** An agent of the Pi's account at Radius server `server`, connected. */
async function enrolled(server: string): Promise<StandInStatus> {
	const { radius } = await radiusFixture();
	return {
		enrolled: true,
		serverId: server,
		organizationId: ORGANIZATION,
		principalId: PRINCIPAL,
		gateway: radius.gateway,
		name: "studio",
		service: { kind: "systemd", name: "pi-env", state: "running" },
		relay: { relay: "connected", pid: 1, serverId: server, updatedAt: "2026-12-18T10:00:00Z" },
		managedBy: "pi-roam",
		version: "1.9.0",
	};
}

/**
 * Has this computer's agent stand so, and the Pi read it: none (`off`), of the Pi's account at Radius server `server`
 * with `more` of its own, or whatever an install answers (`state`).
 */
export async function agentIs(
	how:
		| { readonly kind: "off"; readonly state?: Partial<StandInState> }
		| { readonly kind: "enrolled"; readonly server: string; readonly more?: Partial<StandInStatus> },
): Promise<void> {
	const { agent } = await radiusFixture();
	await agent.set(
		how.kind === "off"
			? { ...NO_AGENT, ...how.state, status: NOT_ENROLLED }
			: { ...NO_AGENT, status: { ...(await enrolled(how.server)), ...how.more } },
	);
	await (await caseServer().host.get(RadiusDeviceAgent, {}, context)).read({}, context);
}

/** The commands this computer's agent ran, in order. */
export async function agentCalls(): Promise<readonly StandInCall[]> {
	return (await radiusFixture()).agent.calls();
}

/** Links `person` to a Radius account at the Pi's gateway, as a sign-in through Radius does. */
export async function linked(person: PersonId): Promise<void> {
	const flow = await caseServer().host.get(SignInFlow, {}, context);
	const provider = rosterProvider((await radiusFixture()).radius.gateway);
	await flow.identify({ provider, subject: `user-of-${person}`, person }, context);
}

/** Has the Pi know no Radius shell of its gateway, for this case: what it answers from now on names none. */
export async function noShell(): Promise<void> {
	process.env.PI_ROAM_RADIUS_SHELL = "";
}
