// The control plugin on the base before the restart check (`older-base.ts`): a Pi that pulled this control plugin and
// applied it before the restart that loads its base. Its agents' object binds there, so the agents apply; a
// restart there is the agents' tool's to refuse (`agent-e2e.test.ts`, in a browser). Astra, review round 1 (A5): the
// object read the base's newer members as it bound and failed, so both of the agents' tools did.

import assert from "node:assert/strict";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { copyApp } from "../../../test/copied.ts";
import { askServer } from "../../../test/local-socket.ts";
import { supervisedPi } from "../../../test/supervised.ts";
import { temporaryHome } from "../../../test/support.ts";
import { olderBase } from "./older-base.ts";

/** The control plugin's folder: its agents' contract, copied into the probe. */
const CONTROL = fileURLToPath(new URL("../", import.meta.url));

/** How long a socket ask and a command may take: a copy's cold start builds every plugin. */
const ASK_MS = 300_000;

/**
 * The probe's server facet: its command `probe` holds `pi.control.agent-plugins { session: "a" }` as that session's
 * worker and answers when the server started.
 */
const PROBE = `import { contribute, defineFacet, plugin } from "@earendil-works/p4/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { AgentPlugins } from "./agent-contract.ts";

export default defineFacet((host) =>
	contribute(host, plugin("probe").id("command"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "probe",
			run: async (ctx) =>
				runtime.value.host.root(
					async (scoped) => (await scoped.get(AgentPlugins, { session: "a" })).started.value,
					ctx,
					{ principal: { kind: "worker", session: "a" } },
				),
		});
	}),
);
`;

it(
	"binds the agents' object on the base before the restart check, and applies there",
	{ timeout: ASK_MS },
	async (t) => {
		const copy = await copyApp();
		await olderBase(copy);
		const dataDir = await temporaryHome("p4-older-base-");
		const probe = join(dataDir, "plugins", "probe");
		await mkdir(probe, { recursive: true });
		await writeFile(join(probe, "server.ts"), PROBE);
		for (const file of ["agent-contract.ts", "plugin.ts"]) await copyFile(join(CONTROL, file), join(probe, file));
		// The copy goes after the Pi's teardown, which stops it with the copy's command.
		const pi = await supervisedPi(t, copy.command, dataDir, ASK_MS).finally(() => t.after(() => copy.remove()));
		const started = await askServer(dataDir, { kind: "command", name: "probe" }, ASK_MS);
		assert.ok(
			started.kind === "answered" && started.answer.kind === "answer" && typeof started.answer.value === "number",
			`the agents' object binds: ${JSON.stringify(started)}`,
		);
		assert.match(await pi.p4("apply"), /^applied$/m, "an apply runs");
	},
);
