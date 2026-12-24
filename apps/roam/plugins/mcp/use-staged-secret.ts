// The own app's secret typed in the make form, staged on the server as it is typed (`McpSecretStaging`): the make's
// input then names it by its handle, never holding the secret itself.

import { uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { McpSecretStaging } from "./own.ts";

/** How the secret typed stands: none typed, on its way, staged under `handle`, or refused, `line` saying why. */
export type StagedSecret =
	| { readonly kind: "none" }
	| { readonly kind: "staging" }
	| { readonly kind: "staged"; readonly handle: string }
	| { readonly kind: "failed"; readonly line: string | undefined };

/** Nothing of the staging object is read. */
const NO_READ = [] as const;

/**
 * Stages `secret` (`""`: none) for a make in `workspace`; the last one typed counts. A handle serves one make and not
 * forever, so it is forgotten at each change of the secret and once a make is out (`blocked`), and the secret staged
 * again when a make ended with the form still open.
 */
export function useStagedSecret(workspace: WorkspaceId, secret: string, blocked: boolean): StagedSecret {
	const hold = useHeld(McpSecretStaging, secret === "" ? undefined : { workspace }, NO_READ);
	const staging = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(staging);
	// This form's own id: staging again replaces what it staged before.
	const [form] = useState(uuidv7);
	const [staged, setStaged] = useState<{ readonly secret: string; readonly handle: string }>();
	const stage = useEffectEvent((typed: string) =>
		action.overlap(async (ctx) => (staging === undefined ? "" : staging.plain.stage({ form, secret: typed }, ctx))),
	);
	const ready = staging !== undefined;
	useEffect(() => {
		if (!ready || blocked || secret === "") return;
		let latest = true;
		void stage(secret).then((result) => {
			if (latest && result.kind === "done" && result.value !== "") setStaged({ secret, handle: result.value });
		});
		return () => {
			latest = false;
			setStaged(undefined);
		};
	}, [ready, blocked, secret]);
	const refused = action.pending ? undefined : action.error;
	return useMemo((): StagedSecret => {
		if (secret === "") return { kind: "none" };
		if (staged?.secret === secret) return { kind: "staged", handle: staged.handle };
		if (hold.kind === "failed") return { kind: "failed", line: hold.error };
		if (hold.kind === "unavailable") return { kind: "failed", line: hold.why };
		return refused === undefined ? { kind: "staging" } : { kind: "failed", line: refused };
	}, [secret, staged, hold, refused]);
}
