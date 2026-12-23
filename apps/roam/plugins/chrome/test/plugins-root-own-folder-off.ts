// `plugins-root.ts` for a Pi whose device policy leaves the owner's plugin folders out from its start (`// roam-test: server
// plugins/chrome/test/plugins-root-own-folder-off.ts`).

import type { ComponentServer } from "../../../test/component-server.ts";
import { overRoot } from "./plugins-root.ts";

export const server = async (): Promise<ComponentServer> => ({
	...(await overRoot()),
	policy: { "pi.json": { plugins: { ownFolder: false } } },
});
