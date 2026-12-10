// The terminals plugin on the server: its store (`store.ts`), the host holding every terminal and its attachment to
// the machine's kept terminal (`host.ts`), the page's `Terminals { session }` (`terminals-object.ts`), the agents'
// `TerminalTools { session }` (`tools-object.ts`), the attach socket carrying a terminal's bytes (`attach.ts`), a
// machine's kept terminals for its Settings (`machine-terminals.ts`), and the page's permission to compile WebAssembly.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Http } from "@earendil-works/p4/v1/server";
import { serveAttach } from "./attach.ts";
import { serveHost } from "./host.ts";
import { serveMachineTerminals } from "./machine-terminals.ts";
import { terminalsPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";
import { serveTerminals } from "./terminals-object.ts";
import { serveTerminalTools } from "./tools-object.ts";

/**
 * What the page's CSP needs for the terminal view: it runs libghostty-vt as WebAssembly (`WebAssembly.instantiate`, and
 * `ghostty.ts` compiles tiny modules with `new WebAssembly.Module` for its callbacks), which `script-src` blocks without
 * `'wasm-unsafe-eval'`. That source allows compiling WebAssembly only, never JavaScript `eval`.
 */
const WASM_CSP: Readonly<Record<string, readonly string[]>> = { "script-src": ["'wasm-unsafe-eval'"] };

export default defineFacet((host) => {
	serveStore(host);
	serveHost(host);
	serveTerminals(host);
	serveTerminalTools(host);
	serveAttach(host);
	serveMachineTerminals(host);
	contribute(host, terminalsPlugin.id("page-wasm"), (self) => self.contribute(Http, { csp: WASM_CSP }));
});
