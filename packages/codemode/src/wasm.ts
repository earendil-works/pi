// The djs module code mode runs on: the one place in pi-codemode that reaches djs's default module (its main entry);
// everything else imports `@earendil-works/djs/core`, so that a bundle without a sandbox of its own (a worker thread,
// a remote's client) does not carry the module.
import { loadModule } from "@earendil-works/djs";
import { warnOnce } from "./deprecated.ts";

/**
 * A compiled djs module, a `WebAssembly.Module`. Typed opaquely because the Node type definitions do not declare the
 * WebAssembly globals (they live in the DOM lib).
 */
export type CodemodeWasmModule = object;

/**
 * Compiles the module once per location: by default djs's own, which its package carries in its code, so that it
 * survives bundling (on Cloudflare, Wrangler bundles it as a compiled module); else a path or URL. A failed load is
 * retried on the next call.
 */
export function loadCodemodeWasm(location?: string | URL): Promise<CodemodeWasmModule> {
	return loadModule(location);
}

/**
 * @deprecated Use `loadCodemodeWasm()`, the same function: scripts run on djs, and this loads its module. Kept without
 * a warning: hosts that call it need not change anything.
 */
export function loadQuickJSWasm(location?: string | URL): Promise<CodemodeWasmModule> {
	return loadCodemodeWasm(location);
}

/**
 * The module a sandbox runs: the one it was given, else djs's own. Earlier versions ran on QuickJS, and hosts that
 * bundle the engine passed its module, `quickjs-wasi/quickjs.wasm`: such a module is replaced by djs's own, with a
 * warning.
 */
export async function engineModule(
	given: CodemodeWasmModule | Promise<CodemodeWasmModule> | undefined,
): Promise<CodemodeWasmModule> {
	if (given === undefined) return loadCodemodeWasm();
	const module = await given;
	if (!isQuickJS(module)) return module;
	warnOnce(
		"quickjs.wasm",
		"The `wasm` option is QuickJS's module (quickjs-wasi/quickjs.wasm): pi-codemode runs on djs now, and loads djs's own module instead. Leave the option out, and stop shipping quickjs.wasm.",
	);
	return loadCodemodeWasm();
}

/** Whether a compiled module is QuickJS's: it exports QuickJS's C API (`JS_GetVersion`). */
function isQuickJS(module: CodemodeWasmModule): boolean {
	// The Node types do not declare the WebAssembly globals (they live in the DOM lib).
	const wasm = (globalThis as { WebAssembly?: { Module: { exports(module: object): { name: string }[] } } })
		.WebAssembly;
	return wasm?.Module.exports(module).some((entry) => entry.name === "JS_GetVersion") === true;
}
