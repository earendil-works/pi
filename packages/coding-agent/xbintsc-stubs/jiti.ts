/**
 * xbintsc stand-in for `jiti`.
 *
 * jiti is a runtime TypeScript transpiler built around Babel: it pulls in
 * `node:vm`, `node:v8` and a webpack-style lazy module map that xbintsc cannot
 * bundle. A compiled xbintsc binary embeds extensions at build time, so the
 * on-disk loader is never used; this stub keeps the extension loader compiling
 * and makes an accidental runtime call fail loudly instead of silently doing
 * nothing.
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

export function createJiti(_url: string, _options?: JitiOptions): Jiti {
	return {
		import: async (id: string): Promise<unknown> => {
			throw new Error(`jiti is not available in an xbintsc build (tried to load ${id})`);
		},
	};
}
