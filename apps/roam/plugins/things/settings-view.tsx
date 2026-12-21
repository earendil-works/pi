// `Settings` (target §18): the generic Settings view of a workspace or a thing, each its Settings face.
// A face shows a Manage row only where the host offers it, its kind's face allows it too and the reader's ticks give
// it.

import type { SettingsManage, SettingsTarget } from "@earendil-works/pi-roam/v1/web";
import { EVERY_MANAGE } from "@earendil-works/pi-roam/v1/web/kit";
import { ThingSettings } from "./thing-settings.tsx";
import { WorkspaceSettings } from "./workspace-settings.tsx";

/** The Settings view of `target` (see the file's head). */
export function Settings({
	target,
	titled,
	manage = EVERY_MANAGE,
}: {
	readonly target: SettingsTarget;
	readonly titled?: "host";
	readonly manage?: readonly SettingsManage[];
}) {
	return (
		<div data-things-settings={target.kind}>
			{target.kind === "workspace" ? (
				<WorkspaceSettings manage={manage} titled={titled} workspace={target.workspace} />
			) : (
				<ThingSettings manage={manage} thing={target.thing} titled={titled} workspace={target.workspace} />
			)}
		</div>
	);
}
