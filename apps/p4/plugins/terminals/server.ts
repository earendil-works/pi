// The terminals plugin on the server: what it serves, and the page's permission to compile WebAssembly.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { switchesValue } from "@earendil-works/p4/v1/harness";
import { Http } from "@earendil-works/p4/v1/server";
import { serveToolSwitches } from "@earendil-works/p4/v1/server/harness";
import { serveAttach } from "./attach.ts";
import { TERMINAL_SWITCHES, TerminalToolsKind } from "./contract.ts";
import { serveHost } from "./host.ts";
import { serveLastProfiles } from "./last-profiles.ts";
import { serveMachineTerminals } from "./machine-terminals.ts";
import { terminalsPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";
import { serveTerminals } from "./terminals-object.ts";
import { serveTerminalTools } from "./tools-object.ts";

/**
 * What the page's CSP needs for the terminal view: it runs libghostty-vt as WebAssembly (`WebAssembly.instantiate`,
 * and `ghostty.ts` compiles tiny modules with `new WebAssembly.Module` for its callbacks), which `script-src` blocks
 * without `'wasm-unsafe-eval'`. That source allows compiling WebAssembly only, never JavaScript `eval`.
 */
const WASM_CSP: Readonly<Record<string, readonly string[]>> = { "script-src": ["'wasm-unsafe-eval'"] };

/** The terminal tools' switches, a value per thing (`switchesValue`). */
const TerminalSwitches = terminalsPlugin.thingValue(TerminalToolsKind, "switches", switchesValue(TERMINAL_SWITCHES));

// The terminal tools kind's switches are the harness's (`serveToolSwitches`).
export default defineFacet((host) => {
	serveToolSwitches(host, TerminalToolsKind, TERMINAL_SWITCHES, TerminalSwitches);
	serveStore(host);
	serveLastProfiles(host);
	serveHost(host);
	serveTerminals(host);
	serveTerminalTools(host);
	serveAttach(host);
	serveMachineTerminals(host);
	contribute(host, terminalsPlugin.id("page-wasm"), (self) => self.contribute(Http, { csp: WASM_CSP }));
});
