// The scripts objects a surface serves (slice 11 §1, decision "Slice 11, P5"): on the server, one local object per
// surface follows the surface build's state (`self.follow`: building, or the set it published), and the surface's
// scripts object (`WebScripts`, `TuiScripts`), made per principal, shows it. A publication waits for no client: each
// client's hold gets one frame, and a reconnect's snapshot brings the set it missed. Nothing is pushed: whatever the
// build shows reaches every holder, also one that held during the build.

import { local } from "../../contracts/index.ts";
import type { Principal } from "../../data/index.ts";
import { defineFacet, type Facet, type FollowAttach } from "../../host/index.ts";
import { type ScriptsContract, ScriptsState, TuiScripts, WebScripts } from "../../surfaces/index.ts";

/** A surface: the web (pages) or the terminal. */
export type SurfaceName = "web" | "tui";

/** The local object following a surface's state, by surface. */
const CURRENT = {
	web: currentContract("chord.web.current"),
	tui: currentContract("chord.tui.current"),
};

/** The scripts object each surface serves. */
const SCRIPTS: Readonly<Record<SurfaceName, ScriptsContract>> = { web: WebScripts, tui: TuiScripts };

/** The contract of a surface's state as the server follows it. */
function currentContract<const N extends string>(name: N) {
	return local(name, { version: 2, params: {}, members: { scripts: ScriptsState } });
}

/**
 * The surface's facet: the object following `build`'s state (`attach`, the surface build's observer) and the surface's
 * scripts object for every principal that may hold it.
 */
export function scriptsFacet<P extends Principal>(
	surface: SurfaceName,
	build: { readonly attach: FollowAttach<ScriptsState> },
): Facet<P> {
	const Current = CURRENT[surface];
	return defineFacet<P>((host) => {
		host.serve(Current, (_params, self) => ({ scripts: self.follow(build.attach) }));
		host.serve(SCRIPTS[surface], (_params, _principal, self) => {
			const current = self.get(Current, {});
			return { scripts: self.derive([current.scripts], ([value]) => value) };
		});
	});
}
