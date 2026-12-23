// Pi Roam's API v1 for a plugin's tests (`@earendil-works/pi-roam/v1/testing/register`): loaded first with
// `node --import @earendil-works/pi-roam/v1/testing/register --test …`. Node strips types from no file under
// node_modules, and plugins ship as source, so a test importing another plugin's contract from npm needs this hook. ESM
// only (a plugin package is `type: module`); CommonJS TypeScript fails in Node's CJS loader whatever a hook answers, so
// it is left to Node, as everything outside node_modules is.
//
// A component test file (a `.tsx` importing `/v1/testing/component`) runs in a page of a browser: loaded here, it is
// the call that bundles it, opens the page and registers its cases with this process's `node:test`
// (`testing/in-page/run-in-page.ts`). It exports no names.

import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
	load: (url, context, next) => {
		if (!url.startsWith("file:")) return next(url, context);
		const path = fileURLToPath(url);
		if (path.endsWith(".tsx") && COMPONENT.test(readFileSync(path, "utf8"))) {
			const source = `import { runInPage } from ${JSON.stringify(RUN_IN_PAGE)};\nawait runInPage([${JSON.stringify(path)}]);\n`;
			return { format: "module", source, shortCircuit: true };
		}
		const esm = path.endsWith(".mts") || (path.endsWith(".ts") && context.format === "module-typescript");
		if (!esm || !path.split(sep).includes("node_modules")) return next(url, context);
		// Strip mode replaces types with spaces: lines and columns stay, so stacks need no map; `sourceUrl` names the
		// file in a syntax error (an `enum` the strip mode refuses).
		const source = stripTypeScriptTypes(readFileSync(path, "utf8"), { mode: "strip", sourceUrl: url });
		return { format: "module", source, shortCircuit: true };
	},
});

/** What makes a test file a component test. */
const COMPONENT = /(?:from|import) "@earendil-works\/pi-roam\/v1\/testing\/component"/;
/** The runner beside this module, as source or compiled. */
const RUN_IN_PAGE = new URL(`./testing/in-page/run-in-page${extname(fileURLToPath(import.meta.url))}`, import.meta.url)
	.href;
