// The config probe on the server: a plugin's own config file (target §28) as a third party writes one. It declares
// `roam-test-config-probe.json` (a greeting, shown) in its facet, and a host-lifetime keeper follows it and reports the
// greeting of each generation, so a test sees through `pi-roam config`'s reports what the keeper got, and when.

import { contribute, defineFacet, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { ConfigFiles, configFile, defineConfigFile, shownValue } from "@earendil-works/pi-roam/v1/server";
import { configProbePlugin } from "./plugin.ts";

const KEEPER = configProbePlugin.id("keeper");

/** The probe's file: a greeting. */
const ProbeFile = defineConfigFile({
	name: "roam-test-config-probe.json",
	format: "jsonc",
	schema: obj({ greeting: opt(str()) }),
	display: { "/greeting": "value" },
	reporters: [KEEPER],
});

export default defineFacet((host, self) => {
	self.contribute(ConfigFiles, [ProbeFile]);
	contribute(host, KEEPER, (own) => {
		const file = configFile(own, ProbeFile);
		own.on(own.follow(file.attach), ({ value: state }) => {
			const pi = state.layers.pi;
			const greeting = pi.kind === "read" ? pi.value.greeting : undefined;
			const effective = greeting === undefined ? undefined : shownValue(greeting, str());
			file.report({
				generation: state.generation,
				reporter: KEEPER,
				entries:
					effective === undefined
						? []
						: [{ at: "/greeting", layer: "pi", status: "applied", effective, text: "greeting" }],
			});
		});
	});
});
