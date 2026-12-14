// The page stand-ins' register, loaded before a test file (`node --import @earendil-works/p4/v1/testing/page`): a
// `.tsx` file is compiled by esbuild as a plugin's page code is (TypeScript stripped, JSX with React's automatic
// runtime), a stylesheet (`.css`, a CSS module) loads as its class names, each the name itself (no styles: jsdom lays
// nothing out), an asset imported by `?url` (a `.wasm`) loads as its URL, and the first window is the process's before
// React DOM loads (it decides at its load whether there is a DOM: without one, its input events take an old browser's
// path). Testing Library's waits get no deadline of their own: the case timeout is the one guard (testing.md, rule 3),
// and a case that times out names the waits it began (`waits.ts`). Imports nothing of React, Elanor or the base's page
// code: what the register loads is loaded before its hooks are.

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { configure } from "@testing-library/dom";
import { transformSync } from "esbuild";
import { installRenderHook } from "./renders.ts";
import { nameWaits } from "./waits.ts";
import { openWindow } from "./window.ts";

registerHooks({
	load: (url, context, next) => {
		if (!url.startsWith("file:")) return next(url, context);
		// An asset imported by its URL (`./vendor/ghostty/ghostty-vt.wasm?url`): its address, as a bundler answers.
		if (url.includes("?url")) {
			return { format: "module", source: `export default ${JSON.stringify(url)};`, shortCircuit: true };
		}
		if (url.endsWith(".css")) return { format: "module", source: CLASS_NAMES, shortCircuit: true };
		if (!url.endsWith(".tsx")) return next(url, context);
		const path = fileURLToPath(url);
		const { code } = transformSync(readFileSync(path, "utf8"), {
			loader: "tsx",
			format: "esm",
			jsx: "automatic",
			sourcemap: "inline",
			sourcefile: path,
			// A function keeps its name (`memo(function NoteRow …)` beside `const NoteRow`): what `rendered` counts by.
			keepNames: true,
			// Ignore any tsconfig.json, as a plugin's build does.
			tsconfigRaw: "{}",
		});
		return { format: "module", source: code, shortCircuit: true };
	},
});

/** A stylesheet's module: each class name its own (`styles.row` is `"row"`). */
const CLASS_NAMES =
	"export default new Proxy({}, { get: (_styles, name) => (typeof name === 'string' ? name : undefined) });";

// A compiled file's stack names its source's lines.
process.setSourceMapsEnabled(true);

installRenderHook();
openWindow("/", {});

// Longest a timer waits (2^31 - 1 ms): no wait of Testing Library's ends before the case's timeout does; a case that
// times out prints the waits it began (`waits.ts`).
configure({ asyncUtilTimeout: 2_147_483_647 });
nameWaits();
