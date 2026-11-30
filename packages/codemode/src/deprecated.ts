/**
 * Warnings for the API of earlier versions that hosts still use, kept for a release: each use warns once per process,
 * and points at what replaces it (`registerTool()` and the tool getters in execution.ts; QuickJS's module given as
 * `wasm` in wasm.ts).
 */

const warned = new Set<string>();

/** Warns once per process that `name` is deprecated, pointing at its replacement. */
export function deprecated(name: string, replacement: string): void {
	warnOnce(name, `${name} is deprecated: use ${replacement}.`);
}

/** Warns once per process under `key`. */
export function warnOnce(key: string, message: string): void {
	if (warned.has(key)) return;
	warned.add(key);
	// Node and Bun report it as a deprecation; Workers and browsers only have the console.
	const emit = (globalThis as { process?: { emitWarning?: (message: string, options: object) => void } }).process
		?.emitWarning;
	if (emit === undefined) console.warn(`DeprecationWarning: ${message}`);
	else emit(message, { type: "DeprecationWarning", code: "PI_CODEMODE_DEPRECATED" });
}
