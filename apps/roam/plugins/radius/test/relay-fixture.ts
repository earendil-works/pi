// What the component tests of the Pi's remote access have their servers reach (`// roam-test: server
// plugins/radius/test/relay-fixture.ts`): one fake relay for the process as the Pi's gateway (`fake-relay.ts`), and its
// shell; no pi-env daemon is at hand for this computer. As a case starts it takes every connect; a case changes that
// through `relay-case.node.ts`.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComponentServer } from "../../../test/component-server.ts";
import { type FakeRelay, SHELL, startRelay } from "./fake-relay.ts";

type Fixture = { readonly relay: FakeRelay; readonly noDaemons: string };

let up: { readonly started: Promise<Fixture>; servers: number } | undefined;

/** The process's relay, while a server of it is up. */
export async function relayFixture(): Promise<FakeRelay> {
	if (up === undefined) throw new Error("relayFixture: no server of this file starts with relay-fixture.ts");
	return (await up.started).relay;
}

function reset({ relay }: Fixture): void {
	process.env.PI_ROAM_RADIUS_SHELL = SHELL;
	relay.refusing = undefined;
	relay.holding?.resolve();
	relay.holding = undefined;
}

export async function server(): Promise<ComponentServer> {
	up ??= {
		started: Promise.all([startRelay(), mkdtemp(join(tmpdir(), "pi-roam-no-daemons-"))]).then(
			([relay, noDaemons]) => ({ relay, noDaemons }),
		),
		servers: 0,
	};
	const mine = up;
	mine.servers += 1;
	const fixture = await mine.started;
	reset(fixture);
	return {
		env: {
			PI_ROAM_RADIUS_GATEWAY: fixture.relay.gateway,
			PI_ROAM_RADIUS_SHELL: SHELL,
			PI_ROAM_PI_ENV_DAEMONS: fixture.noDaemons,
		},
		reset: () => reset(fixture),
		close: async () => {
			mine.servers -= 1;
			if (mine.servers > 0) return;
			up = undefined;
			await fixture.relay.close();
			await rm(fixture.noDaemons, { recursive: true, force: true });
		},
	};
}
