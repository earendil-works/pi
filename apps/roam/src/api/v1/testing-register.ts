// Pi Roam's API v1 for a plugin's tests (`@earendil-works/pi-roam/v1/testing/register`): loaded first with
// `node --import @earendil-works/pi-roam/v1/testing/register --test …`. Node strips types from no file under
// node_modules, and plugins ship as source, so a test importing another plugin's contract from npm needs this hook. ESM
// only (a plugin package is `type: module`); CommonJS TypeScript fails in Node's CJS loader whatever a hook answers, so
// it is left to Node, as everything outside node_modules is. It exports no names.

import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { sep } from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
	load: (url, context, next) => {
		if (!url.startsWith("file:")) return next(url, context);
		const path = fileURLToPath(url);
		const esm = path.endsWith(".mts") || (path.endsWith(".ts") && context.format === "module-typescript");
		if (!esm || !path.split(sep).includes("node_modules")) return next(url, context);
		// Strip mode replaces types with spaces: lines and columns stay, so stacks need no map; `sourceUrl` names the
		// file in a syntax error (an `enum` the strip mode refuses).
		const source = stripTypeScriptTypes(readFileSync(path, "utf8"), { mode: "strip", sourceUrl: url });
		return { format: "module", source, shortCircuit: true };
	},
});
