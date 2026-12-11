// `Settings` (target §18): the generic Settings view of a workspace or a thing, each its Settings face as one list of
// rows: a workspace's (`workspace-settings.tsx`), a thing's (`thing-settings.tsx`). `titled: "host"`: the host's own
// header names it, so the face draws no head.

import type { SettingsTarget } from "@earendil-works/p4/v1/web";
import { ThingSettings } from "./thing-settings.tsx";
import { WorkspaceSettings } from "./workspace-settings.tsx";

/** The Settings view of `target` (see the file's head). */
export function Settings({ target, titled }: { readonly target: SettingsTarget; readonly titled?: "host" }) {
	return (
		<div data-things-settings={target.kind}>
			{target.kind === "workspace" ? (
				<WorkspaceSettings titled={titled} workspace={target.workspace} />
			) : (
				<ThingSettings thing={target.thing} titled={titled} workspace={target.workspace} />
			)}
		</div>
	);
}
