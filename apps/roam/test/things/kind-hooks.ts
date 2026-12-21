// A kind's server hooks as the things layer holds them (`KindHooks`), for the built-in plugins' tests that run one as
// the things layer would run it again (a second `deleted` after a failure or a restart), or that gate one (`made`) to
// interleave a case's step before it.

import type { Context, Host, KindName, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type KindHook, KindHooks } from "../../src/things/contract.server.ts";

/** Kind `kind`'s hooks on `host` (a kind server's), as the things layer runs them. */
export async function kindHooks(host: Host<PiRoamPrincipal>, kind: KindName, context: Context): Promise<KindHook> {
	return (await host.registry(KindHooks, context)).value.get(kind)!.value;
}
