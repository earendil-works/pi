// The config file API's types (`/v1/server`), compiled by `npm run check` under the repo's strict settings: a facet's
// contribution, `configFile` in a factory, `own.on`'s handler over the followed state, a report with a shown value,
// and a token read back from `ConfigFiles` that can't pass as a typed definition.

import { describe, it } from "node:test";
import { contribute, defineFacet, obj, opt, str } from "@earendil-works/pi-roam/v1";
import {
	type ConfigFileDef,
	ConfigFiles,
	type ConfigFileToken,
	configFile,
	defineConfigFile,
	shownValue,
} from "@earendil-works/pi-roam/v1/server";

const KeysFile = defineConfigFile({
	name: "acme.keys.json",
	format: "jsonc",
	schema: obj({ keys: opt(str()) }),
	display: { "/keys": "value" },
	reporters: ["acme.keeper"],
});

/** A facet as a plugin writes it: compiled, never loaded. */
export const facet = defineFacet((host, self) => {
	self.contribute(ConfigFiles, [KeysFile]);
	contribute(host, "acme.keeper", (own) => {
		const file = configFile(own, KeysFile);
		own.on(own.follow(file.attach), ({ value }) => {
			const keys: string | undefined = value.layers.pi.kind === "read" ? value.layers.pi.value.keys : undefined;
			const effective = keys === undefined ? undefined : shownValue(keys, str());
			file.report({ generation: value.generation, reporter: "acme.keeper", entries: [] });
			void effective;
		});
	});
});

/** A token read back from the registry: no typed definition. */
export function erased(token: ConfigFileToken): void {
	// @ts-expect-error a token from `ConfigFiles` lacks the phantom of its values' types
	const typed: ConfigFileDef<{ keys: number[] }, unknown> = token;
	void typed;
}

describe("the config file API's types", () => {
	it("compile (`npm run check`)", () => {});
});
