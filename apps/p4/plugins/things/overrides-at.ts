// Where a make form reads the thing it overrides (`MakeProps.overrides`, target §5, §18): a quiet place hides the
// ones from above there, and hiding is not access: the person who may make one there holds Hide, so Locate places the
// hidden one for them with its home, where they open it. A thing shown there opens there, as every other thing does.

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { useLocate } from "./lists-page.ts";

/** Where a make form opens the thing it overrides: loading, at a workspace, or nowhere (gone, or not for the reader). */
export type OverridesAt =
	| { readonly kind: "loading" }
	| { readonly kind: "at"; readonly workspace: WorkspaceId }
	| { readonly kind: "none" };

/**
 * Where to open `thing`, which a make form at `workspace` overrides: `workspace` while it shows there, its own place
 * while hidden there; nowhere where it is gone or not for this reader (the form starts empty then).
 */
export function useOverridesAt(workspace: WorkspaceId, thing: ThingId): OverridesAt {
	const located = useLocate({ workspace, thing });
	if (located.kind === "loading") return LOADING;
	if (located.kind === "denied" || located.placement === "people" || located.placement === "workspace") return NONE;
	// A hidden one lives above (`from`): one living here is never hidden here.
	return { kind: "at", workspace: (located.placement === "hidden" ? located.row.from : null) ?? workspace };
}

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;
