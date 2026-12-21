// The control plugin on the base before the restart check (`older-base.ts`): a Pi that pulled this control plugin and
// applied it before the restart that loads its base. Its agents' object binds there, so the agents apply; a
// restart there is the agents' tool's to refuse (`agent-e2e.test.ts`, in a browser).

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { copyApp } from "../../../test/copied.ts";
import { askServer } from "../../../test/local-socket.ts";
import { supervisedPi } from "../../../test/supervised.ts";
import { temporaryHome } from "../../../test/support.ts";
import { olderBase } from "./older-base.ts";

/** How long a socket ask and a command may take: a copy's cold start builds every plugin. */
const ASK_MS = 300_000;

/**
 * The probe's server facet: its command `probe` holds `pi.control.agent-plugins { session: "a" }` as that session's
 * worker and answers when the server started.
 */
const PROBE = `contribute(host, controlPlugin.id("probe"), (self) => {
	const runtime = self.registry(ServerRuntime);
	self.contribute(ServerCommands, {
		name: "probe",
		run: async (ctx) => runtime.value.host.root(
			async (scoped) => (await scoped.get(AgentPlugins, { session: "a" })).started.value,
			ctx,
			{ principal: { kind: "worker", session: "a" } },
		),
	});
});`;

it(
	"binds the agents' object on the base before the restart check, and applies there",
	{ timeout: ASK_MS },
	async (t) => {
		const copy = await copyApp();
		await olderBase(copy);
		const dataDir = await temporaryHome("pi-roam-older-base-");
		// The remote is private: add the probe to the copy's control facet, using its own contract.
		const facet = join(copy.app, "plugins", "control", "server.ts");
		const server = await readFile(facet, "utf8");
		const withProbe = server.replace("serveAgentPlugins(host);", `serveAgentPlugins(host);\n${PROBE}`);
		assert.notEqual(withProbe, server, "the probe was added");
		await writeFile(facet, `import { AgentPlugins } from "./agent-contract.ts";\n${withProbe}`);
		// The copy goes after the Pi's teardown, which stops it with the copy's command.
		const pi = await supervisedPi(t, copy.command, dataDir, ASK_MS).finally(() => t.after(() => copy.remove()));
		const started = await askServer(dataDir, { kind: "command", name: "probe" }, ASK_MS);
		assert.ok(
			started.kind === "answered" && started.answer.kind === "answer" && typeof started.answer.value === "number",
			`the agents' object binds: ${JSON.stringify(started)}`,
		);
		assert.match(await pi.roam("apply"), /^applied$/m, "an apply runs");
	},
);
