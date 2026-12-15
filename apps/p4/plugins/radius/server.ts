// The Radius plugin on the server: the Pi's sign-in to Radius, its models, machines and MCP server, and remote access.
// It syncs the connected organization's people and groups (`roster-sync.ts`) and carries the sign-in over a restore
// (`restore-carry-over.ts`).

import { contribute, defineFacet, type Reference } from "@earendil-works/p4/v1";
import { type Connection, ServerCommands } from "@earendil-works/p4/v1/server";
import { CredentialFlows } from "@earendil-works/p4/v1/server/auth";
import { type MachineHost, MachineHosts } from "@earendil-works/p4/v1/server/environments";
import { ModelDefinitions } from "@earendil-works/p4/v1/server/providers";
import { serveAccount } from "./account.ts";
import { type AccountAccess, RADIUS_SIGN_IN, RadiusAccountSignIn, serveAccountSignIn } from "./account-sign-in.ts";
import { RADIUS_COMMANDS, runCommand } from "./commands.ts";
import { radiusConnector } from "./connector.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { serveCredential } from "./credential.ts";
import { serveDeviceForwards } from "./device-forwards.ts";
import { serveMachine } from "./machine.ts";
import { RadiusChannels, serveChannels } from "./machine-channels.ts";
import { serveMachineForwards } from "./machine-forwards.ts";
import { serveMachines } from "./machines.ts";
import { serveMcpSync } from "./mcp-sync.ts";
import { radiusPlugin } from "./plugin.ts";
import { serveProviderSync } from "./provider-sync.ts";
import { serveApi } from "./radius-api.ts";
import { RADIUS_MODEL_DEFINITIONS, serveRadiusModels } from "./radius-models.ts";
import { serveRemote } from "./remote.ts";
import { contributeCarryOver } from "./restore-carry-over.ts";
import { serveRosterSync } from "./roster-sync.ts";
import { serveStore } from "./store.ts";
import { serveSync } from "./sync.ts";
import { serveTargets } from "./targets.ts";

export default defineFacet((host, self) => {
	self.contribute(CredentialFlows, [RADIUS_SIGN_IN]);
	serveCredential(host);
	serveAccountSignIn(host);
	contributeCarryOver(host);
	serveAccount(host);
	serveApi(host);
	serveSync(host);
	serveStore(host);
	serveMachines(host);
	serveMachine(host);
	serveChannels(host);
	serveTargets(host);
	// Each Radius machine's connection by its host: the connector keeps them, the machines' forward carrier asks.
	const connections = new WeakMap<MachineHost, Connection>();
	contribute(host, radiusPlugin.id("connector"), (object) => {
		object.contribute(MachineHosts, radiusConnector(object.get(RadiusChannels, {}), connections));
	});
	contribute(host, radiusPlugin.id("machine-forwards"), (object) => serveMachineForwards(object, connections));
	serveRadiusModels(host);
	self.contribute(ModelDefinitions, [RADIUS_MODEL_DEFINITIONS]);
	serveProviderSync(host);
	serveMcpSync(host);
	serveDeviceForwards(host);
	serveRemote(host);
	serveRosterSync(host);
	host.serve(RadiusAccess, {
		compose: ([first, ...others], { report }) => {
			for (const other of others)
				report({ message: "a second Radius access is contributed", plugins: [first!.plugin, other.plugin] });
			return first?.value;
		},
	});
	contribute(host, radiusPlugin.id("access-source"), (object) => {
		const signIn = object.get(RadiusAccountSignIn, {});
		const access = object.writable<RadiusAccessValue | undefined>(undefined);
		let shown: string | undefined;
		// A new value for each sign-in (its id is new), the same one while it lasts: readers tell an access that is
		// gone by identity, and its tokens are that sign-in's only.
		const follow = (value: AccountAccess) => {
			if (value?.signIn === shown) return;
			shown = value?.signIn;
			access.set(value === null ? undefined : accessOf(value, signIn));
		};
		// Set before the object goes live, so the registry has the sign-in from its first value on.
		object.open(
			async () => follow(signIn.access.value),
			() => {},
		);
		object.on(signIn.access, ({ value }) => follow(value));
		object.contribute(RadiusAccess, access);
	});
	// One contribution per object and registry: an object per command.
	for (const command of RADIUS_COMMANDS) {
		contribute(host, radiusPlugin.id(command.name), (object) => {
			const signIn = object.get(RadiusAccountSignIn, {});
			object.contribute(ServerCommands, { name: command.name, run: (ctx) => runCommand(command, signIn, ctx) });
		});
	}
});

/** Sign-in `value` as `RadiusAccess` gives it: its gateway, its organization, and its fresh access tokens. */
function accessOf(value: NonNullable<AccountAccess>, signIn: Reference<typeof RadiusAccountSignIn>): RadiusAccessValue {
	return {
		gateway: value.gateway,
		principal: value.principal,
		organization: value.organization,
		token: (ctx) => signIn.token({ signIn: value.signIn }, ctx),
	};
}
