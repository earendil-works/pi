// The ssh plugin's component tests' page: Team's Editor (or Viewer), with the plugin's page facet and what its parts need,
// over the server's own drafts and hosts.

import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type Tree, worldPage } from "../../../test/world-page.tsx";

/** Where nothing listens: a connection there is refused at once. */
export const UNREACHED = { host: "127.0.0.1", port: 1 } as const;

/** Two host keys a person trusts. */
export const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ";
export const OTHER_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJYvTzDFWJ2bCvBMaxBVtOHDRKLsB4q5IOiaPjEr8jcB";

/** The page as `as` in Team, once `tree` made what it needs. */
export function worldOfSsh<T extends object>(
	{ as }: { readonly as: "editor" | "viewer" },
	tree: (at: Tree) => Promise<T>,
): Promise<T & { readonly page: ComponentPage }> {
	return worldPage({ as, builtIns: ["things", "preferences", "environments", "ssh"] }, tree);
}
