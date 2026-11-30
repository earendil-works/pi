/**
 * xbintsc stand-in for `jiti`.
 *
 * jiti is a runtime TypeScript transpiler built around Babel: it pulls in
 * `node:vm`, `node:v8` and a webpack-style lazy module map that xbintsc cannot
 * bundle. A compiled xbintsc binary embeds extensions at build time, so the
 * on-disk loader is never used. This stub keeps the extension loader compiling:
 * importing an extension resolves to a no-op factory, so the extension loads as
 * an empty extension, and a warning explains that the static compiler cannot
 * run dynamic extensions yet.
 */

export interface JitiOptions {
	moduleCache?: boolean;
	tryNative?: boolean;
	tsconfigPaths?: boolean;
	alias?: Record<string, string>;
	virtualModules?: Record<string, unknown>;
}

export interface Jiti {
	import(id: string, options?: { default?: boolean }): Promise<unknown>;
}

let warned = false;

export function createJiti(_url: string, _options?: JitiOptions): Jiti {
	return {
		import: async (id: string): Promise<unknown> => {
			if (!warned) {
				warned = true;
				console.warn(
					`xbintsc: the static compiler does not support loading dynamic extensions at runtime yet; ` +
						`loaded ${id} as an empty extension`,
				);
			}
			return () => {};
		},
	};
}
