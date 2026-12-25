// The public address's tools for a session's agents (target §6), a settings kind's verbs (names.md): `config` reads its
// host names and those other plugins allow; `configure` adds and removes host names in the store's commit, so a
// script's configures at once all hold, and answers the names as committed. Changing them is the agents' only at Admin
// of Pi (the kind's rule: a name added exposes the Pi there), so a session's own agents read them. What an agent types
// is made a host name first (`hostNameOf`, `/v1`), as the Settings field does. Each tool opens the thing for its call;
// the thing is held only for whether agents in Pi may change it (`manage`), which decides whether they get the tools.

import {
	agentTool,
	arr,
	bool,
	defineFacet,
	hostNameOf,
	invalid,
	obj,
	opt,
	str,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	managedHeld,
	managedTools,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Hosts, PublicAddressId, PublicAddressKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, PublicAddressKind, {
		description: "Public address: the host names this Pi answers on besides localhost.",
		tools: ({ here }) => managedTools(here, PublicAddressKind, [config(), configure()]),
	});
	// Held for its `manage` alone: its tools are the agents' where it reaches and lets them change it.
	thingHarness(self, PublicAddressKind, (things) => managedHeld(things));
});

/** Where the public address's id comes from, as the tools' descriptions say it. */
const ADDRESS_FROM =
	`\`address\` from ${agentTool(Workspace.name, "things")}({ kind: "pi__public_address__address" }), ` +
	"the one thing of its kind, at Pi";

/** `config`: the host names, and those other plugins allow. */
function config() {
	return defineTool({
		name: "config",
		description:
			`Reads the public address (${ADDRESS_FROM}): \`hosts\`, the host names set there, and \`others\`, those ` +
			"other plugins allow. Pi's HTTP server answers requests for these and localhost only. `manage`: whether agents in " +
			"Pi can change it.",
		parameters: obj({ address: PublicAddressId }),
		structuredOutputSchema: obj({ hosts: Hosts, others: arr(str()), manage: bool() }),
		replay: "safe",
		execute: async ({ address }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(PublicAddressKind, address, "read", ctx);
					return {
						hosts: read.hosts.value,
						others: read.others.value,
						manage: !read.disabled.value.includes(MANAGE),
					};
				}, context),
			),
	});
}

/** `configure`: host names added and removed, the others kept. */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Adds the host names in \`add\` and removes those in \`remove\` on the public address (${ADDRESS_FROM}; ` +
			"needs Admin of Pi), in one commit, the others kept. A name is a request's `Host`: `p4.example.com`, " +
			"`pi.local:8443` (a URL is cut to its host). Applies from the next request on: removing the name a page or " +
			"a reverse proxy uses cuts it off. `manage`, when given: whether agents in Pi can change it. Answers `{ hosts }` " +
			"as committed.",
		parameters: obj({
			address: PublicAddressId,
			add: opt(arr(str())),
			remove: opt(arr(str())),
			manage: opt(bool()),
		}),
		structuredOutputSchema: obj({ hosts: Hosts }),
		execute: async ({ address, add, remove, manage }, _api, context) =>
			answered({
				hosts: await chord(async (ctx) => {
					const edit = await getThingWith(PublicAddressKind, address, "edit", ctx);
					const hosts = await edit.change({ add: add?.map(placed), remove: remove?.map(placed) }, ctx);
					if (manage !== undefined) await edit.switchTool({ tool: MANAGE, on: manage }, ctx);
					return hosts;
				}, context),
			}),
	});
}

/** `typed` as a host name, else the refusal saying what one is. */
function placed(typed: string): string {
	const host = hostNameOf(typed);
	if (host !== undefined) return host;
	throw invalid(
		"args",
		`public-address: ${JSON.stringify(typed)} is no host name (letters, digits, dots and dashes, and a port after a colon)`,
	);
}
