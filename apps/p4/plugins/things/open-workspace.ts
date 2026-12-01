// Leaving for a workspace's own address (target §18, §20): `useOpenWorkspace()` answers `open(workspace)`, a history
// step to `/w/<workspace>`, which the page host resolves by the view order and writes the resolved view id into in
// place, as Super Admin's Go to and the breadcrumb do. Inside an app the app opens the workspaces it shows with its own
// `route.go`, never this. Hooks only: the base bundle carries this file through `/v1/web`.

import { navigate, targetPath } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";

/** Opens a workspace at its own address (a history step): `open(workspace)`. */
export function useOpenWorkspace(): (workspace: string) => void {
	return useCallback((workspace: string) => navigate(targetPath({ kind: "workspace", workspace })), []);
}
