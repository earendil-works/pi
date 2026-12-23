// `plugins-root.ts` for a Pi whose device policy requires a plugin source from its start (`// roam-test: server
// plugins/chrome/test/plugins-root-policy-source.ts`): the plugin acme.given, in a git repository of the server's own.

import type { ComponentServer } from "../../../test/component-server.ts";
import { folders, gitRepository, plugin } from "../../../test/plugin-sources/sources-server.ts";
import { overRoot } from "./plugins-root.ts";

/** The source's label: one repository for the process. */
export const GIVEN = "given";

let repository: Promise<{ readonly source: string }> | undefined;

export async function server(): Promise<ComponentServer> {
	const { temp } = folders();
	repository ??= gitRepository(GIVEN, plugin("acme.given"), temp);
	return {
		...(await overRoot()),
		policy: { "pi.json": { plugins: { sources: [(await repository).source] } } },
	};
}
