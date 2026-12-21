// The public address's tools for a session's agents (target §6), a settings kind's verbs (names.md): `config` reads its
// host names and those other plugins allow; `configure` adds and removes host names in the store's commit, so a
// script's configures at once all hold, and answers the names as committed. Changing them is the agents' only at Admin
// of Pi (the kind's rule: a name added exposes the Pi there), so a session's own agents read them. What an agent types
// is made a host name first (`hostOf`), as the Settings field does. Nothing is held: each tool opens the thing for its
// call.

import { agentTool, arr, defineFacet, invalid, obj, opt, str, Workspace } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { Hosts, PublicAddressId, PublicAddressKind } from "./contract.ts";
import { hostOf } from "./own.ts";

export default defineFacet((_host, self) => {
	thingTools(self, PublicAddressKind, {
		description: "Public address: the host names this Pi answers on besides localhost.",
		tools: () => [config(), configure()],
	});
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
			"other plugins allow. Pi's HTTP server answers requests for these and localhost only.",
		parameters: obj({ address: PublicAddressId }),
		structuredOutputSchema: obj({ hosts: Hosts, others: arr(str()) }),
		replay: "safe",
		execute: async ({ address }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(PublicAddressKind, address, "read", ctx);
					return { hosts: read.hosts.value, others: read.others.value };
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
			"a reverse proxy uses cuts it off. Answers `{ hosts }` as committed.",
		parameters: obj({ address: PublicAddressId, add: opt(arr(str())), remove: opt(arr(str())) }),
		structuredOutputSchema: obj({ hosts: Hosts }),
		execute: async ({ address, add, remove }, _api, context) =>
			answered({
				hosts: await chord(async (ctx) => {
					const edit = await getThingWith(PublicAddressKind, address, "edit", ctx);
					return edit.change({ add: add?.map(placed), remove: remove?.map(placed) }, ctx);
				}, context),
			}),
	});
}

/** `typed` as a host name, else the refusal saying what one is. */
function placed(typed: string): string {
	const host = hostOf(typed);
	if (host !== undefined) return host;
	throw invalid(
		"args",
		`public-address: ${JSON.stringify(typed)} is no host name (letters, digits, dots and dashes, and a port after a colon)`,
	);
}
