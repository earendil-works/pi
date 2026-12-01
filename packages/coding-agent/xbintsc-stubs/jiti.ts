/**
 * xbintsc stand-in for `jiti`.
 *
 * jiti is a runtime TypeScript transpiler built around Babel: it pulls in
 * `node:vm`, `node:v8` and a webpack-style lazy module map that xbintsc cannot
 * bundle. A compiled xbintsc binary embeds its code at build time and has no
 * loader for files on disk, so coding-agent disables the extension system in
 * that build (see `src/main.ts`), and this stub only exists to keep the module
 * graph resolvable. Reaching it means something asked for a dynamic extension
 * anyway, which is a bug worth reporting rather than an empty extension.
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
			throw new Error(
				`xbintsc: this binary was compiled statically and cannot load extensions at run time; ` +
					`refusing to import "${id}"`,
			);
		},
	};
}
