// Loads in Node what only the page's build loads (`loadPageModules`), for scripts that import page contracts and facets.

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

/** Makes Node load what the page's build does: `.tsx` compiled, styles and assets as nothing (no setup reads one). */
export function loadPageModules(): void {
	registerHooks({
		load: (url, context, next) => {
			if (!url.startsWith("file:")) return next(url, context);
			if (/\.css$|\?url$/.test(url)) return { format: "module", source: "export default {};", shortCircuit: true };
			if (!url.endsWith(".tsx")) return next(url, context);
			const source = readFileSync(fileURLToPath(url), "utf8");
			const { code } = transformSync(source, { loader: "tsx", jsx: "automatic", format: "esm" });
			return { format: "module", source: code, shortCircuit: true };
		},
	});
}
