// One machine's `Files` as the reader reaches them from a session (`Files { workspace: session, machine }`), held while
// a part shows them: under way, refused (no Use on the machine, or withdrawn: the hold's refusal, its end, or its
// denied or broken failure), or ready with its live reference.

import type { Reference, SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { useHeldOutcome, useLive, useRefState } from "@earendil-works/p4/v1/web";
import { Files } from "./contract.ts";

/** A machine's `Files` as a part holds them (see the file's head). */
export type HeldFiles =
	| { readonly kind: "loading" }
	| { readonly kind: "refused"; readonly error: unknown }
	| { readonly kind: "ready"; readonly files: Reference<typeof Files> };

const LOADING: HeldFiles = { kind: "loading" };

/** Machine `machine`'s `Files` from session `session`, held while the caller shows (`undefined`: none held yet). */
export function useMachineFiles(session: SessionId, machine: MachineId | undefined): HeldFiles {
	const held = useHeldOutcome(Files, machine === undefined ? undefined : { workspace: session, machine });
	const ref = held.kind === "held" ? held.ref : undefined;
	const state = useRefState(ref);
	const files = useLive(ref);
	const refusal =
		held.kind === "refused"
			? held.error
			: state?.kind === "ended"
				? state.error
				: state?.kind === "failed" && (state.cause.kind === "denied" || state.cause.kind === "broken")
					? state.cause.error
					: undefined;
	if (refusal !== undefined) return { kind: "refused", error: refusal };
	return files === undefined ? LOADING : { kind: "ready", files };
}
