// What a case of the coding app does to its server's plugins, in the test process.

import { writeFile } from "node:fs/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { devicePolicy, pageBuilt } from "../../../test/component-world.node.ts";
import { pluginFile } from "../../../test/support.ts";

/** A web facet that adds nothing. */
const WEB = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** Loads plugin `name` of the owner's, so that an edit changes a loaded one. The case's server is its alone then. */
export async function loadPlugin(name: string): Promise<void> {
	await devicePolicy("pi.json", {});
	await writeFile(await pluginFile(caseServer().userRoot, name, "web.tsx"), WEB);
	await pageBuilt();
	await caseServer().apply(context);
}

/** Edits plugin `name`: one plugin changed, until an apply takes it. */
export async function editPlugin(name: string): Promise<void> {
	await writeFile(await pluginFile(caseServer().userRoot, name, "web.tsx"), `${WEB}// edited\n`);
}
