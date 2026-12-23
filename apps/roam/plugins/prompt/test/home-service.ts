// The home folder a prompt component test's servers run in (`// roam-test: server plugins/prompt/test/home-service.ts`):
// the server's machine's global AGENTS.md is read under `HOME`, which would be the person's own who runs the tests.

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComponentServer } from "../../../test/component-server.ts";

export async function server(): Promise<ComponentServer> {
	const home = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-prompt-home-")));
	return { env: { HOME: home }, close: () => rm(home, { recursive: true, force: true }) };
}
