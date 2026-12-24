// What the Radius plugin's component tests' servers reach (`// roam-test: server plugins/radius/test/radius-fixture.ts`):
// one stand-in Radius for the process (`radius.ts`), its shell, and one stand-in for this computer's pi-env
// (`pi-env-stand-in.ts`). As a case starts, Radius answers, lists no machine and one model, and no agent is installed; a
// case changes that through `radius-case.node.ts`.

import type { ComponentServer } from "../../../test/component-server.ts";
import { SHELL } from "./fake-relay.ts";
import { NOT_ENROLLED, type PiEnvStandIn, piEnvStandIn, type StandInState } from "./pi-env-stand-in.ts";
import { gatewayModel, type StandInRadius, startRadius } from "./radius.ts";

/** What the process has while a server of it is up. */
type Fixture = { readonly radius: StandInRadius; readonly agent: PiEnvStandIn };

let up: { readonly started: Promise<Fixture>; servers: number } | undefined;

/** The process's stand-ins, while a server of it is up. */
export function radiusFixture(): Promise<Fixture> {
	if (up === undefined) throw new Error("radiusFixture: no server of this file starts with radius-fixture.ts");
	return up.started;
}

/** This computer's agent as a case finds it: none, of the version of the daemon at hand. */
export const NO_AGENT: StandInState = {
	status: NOT_ENROLLED,
	version: "1.9.0",
	notes: [],
	unregisterFails: false,
	enrollAs: null,
};

async function reset({ radius, agent }: Fixture): Promise<void> {
	process.env.PI_ROAM_RADIUS_SHELL = SHELL;
	radius.refusing = radius.listingDown = radius.configDown = false;
	radius.machines.length = radius.enrollments.length = 0;
	radius.models = [gatewayModel("radius-chat")];
	radius.oauth.refuseRefresh = false;
	await agent.set(NO_AGENT);
}

async function started(): Promise<Fixture> {
	const [radius, agent] = await Promise.all([startRadius(), piEnvStandIn(NO_AGENT)]);
	return { radius, agent };
}

export async function server(): Promise<ComponentServer> {
	up ??= { started: started(), servers: 0 };
	const mine = up;
	mine.servers += 1;
	const fixture = await mine.started;
	await reset(fixture);
	return {
		env: {
			PI_ROAM_RADIUS_GATEWAY: fixture.radius.gateway,
			PI_ROAM_RADIUS_SHELL: SHELL,
			PI_ROAM_PI_ENV_DAEMONS: fixture.agent.bin,
		},
		reset: () => reset(fixture),
		close: async () => {
			mine.servers -= 1;
			if (mine.servers > 0) return;
			up = undefined;
			await Promise.all([fixture.radius.close(), fixture.agent.close()]);
		},
	};
}
