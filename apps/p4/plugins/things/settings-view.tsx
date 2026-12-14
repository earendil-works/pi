// `Settings` (target §18): the generic Settings view of a workspace or a thing, each its Settings face as one list of
// rows: a workspace's (`workspace-settings.tsx`), a thing's (`thing-settings.tsx`). `titled: "host"`: the host's own
// header names it, so the face draws no head. `manage`: the Manage rows the host offers (left out, every one): a face
// shows a row only where its kind's face allows it too (`thingFaceOf`, `workspaceFaceOf`) and the reader's ticks give it.

import type { SettingsManage, SettingsTarget } from "@earendil-works/p4/v1/web";
import { EVERY_MANAGE } from "@earendil-works/p4/v1/web/kit";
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
