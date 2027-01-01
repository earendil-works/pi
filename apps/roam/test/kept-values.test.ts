// Where `pi-roam plugin check` says that a plugin keeps another's functions past an update (`src/plugin-kit/kept-values.ts`):
// in a method of an object, and nowhere else it might look so.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { installedTypeScript } from "../src/plugin-kit/installed-typescript.ts";
import { keptValues } from "../src/plugin-kit/kept-values.ts";

const APP = fileURLToPath(new URL("..", import.meta.url));

it("names a variable with a registry's functions that a method uses later, and no other", async (t) => {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "kept-values-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	await mkdir(join(dir, "node_modules", "@earendil-works"), { recursive: true });
	await symlink(APP, join(dir, "node_modules", "@earendil-works", "pi-roam"), "dir");
	for (const name of ["typescript", "@types"])
		await symlink(join(APP, "..", "..", "node_modules", name), join(dir, "node_modules", name), "dir");
	await writeFile(join(dir, "package.json"), '{ "type": "module" }');
	await mkdir(join(dir, "node_modules", "rules"));
	await writeFile(
		join(dir, "node_modules", "rules", "package.json"),
		'{ "name": "rules", "type": "module", "exports": "./rules.ts" }',
	);
	await writeFile(
		join(dir, "node_modules", "rules", "rules.ts"),
		`import { plugin } from "@earendil-works/pi-roam/v1";
export type Rules = { readonly check: (path: string) => boolean; readonly limit: number };
export const Rules = plugin("acme.rules").registry<never, Rules>("rules", { version: 1 });
`,
	);
	await writeFile(
		join(dir, "server.ts"),
		`import { type Ctx, defineFacet, method, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Rules } from "rules";
const Gate = plugin("acme.gate").local("gate", { version: 1, params: {}, members: { pass: method(obj({ path: str() }), str()), list: method(obj({}), str()) } });
export default defineFacet((host) => {
	host.serve(Gate, (_params, self) => {
		const rules = self.registry(Rules);
		const { check, limit } = rules.value;
		const whole = self.registry(Rules).value;
		const early = rules.value.check("/start");
		const runtime = self.registry(ServerRuntime).value;
		const now = rules.value;
		const allowed = ["/a", "/b"].filter((path) => now.check(path));
		const saved = rules.value;
		const list = async (_args: unknown, ctx: Ctx) => {
			const then = (await ctx.registry(Rules)).value;
			return [...allowed, String(whole.check("/c")), String(saved.check("/d")), String(runtime.plugins)].filter((path) => then.check(path)).join();
		};
		return {
			list,
			pass: async ({ path }) => String(check(path) && early && limit > 0 && rules.value.check(path)),
		};
	});
});
`,
	);
	const typescript = await installedTypeScript(dir);
	assert.ok(typescript !== undefined);
	assert.deepEqual(keptValues(typescript, dir, [join(dir, "server.ts")], ["source"]), [
		{ path: "server.ts", name: "check", registry: "Rules" },
		{ path: "server.ts", name: "whole", registry: "Rules" },
		{ path: "server.ts", name: "saved", registry: "Rules" },
	]);
});
