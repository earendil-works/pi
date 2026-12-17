// The command menu's commands on a shown target (`TargetCommands`: Copy link, Share…, Copy invite link…) for a host
// drawing a target's view itself rather than through `HostedView` (the coding app's session frame); and the offer of a
// public address the invite sheet shows under a link that works only on this device (`PublicAddressSetup`).

import type { KindName, ManagedRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { plugin, type SettingsManage, type Target } from "@earendil-works/p4/v1/web";
import type { Added, ListKind } from "@earendil-works/p4/v1/web/kit";
import type { ReactNode } from "react";
import { thingsPlugin } from "./plugin.ts";

/**
 * The commands on `target` (`target-commands.tsx`: Copy link, Share…, Copy invite link…), handled in the command scope
 * it is rendered in: every hosted view mounts it with its target, and a host drawing a target's view itself (the coding
 * app's session frame) renders it there, so they act on the view the focus is in. Draws Share's sheet while asked.
 */
export const TargetCommands = plugin(thingsPlugin.name).component<{ readonly target: Target }>("target-commands");

/**
 * An offer to give this Pi an address others reach it at (`PublicAddresses`), implemented by the plugin that would
 * relay it: the invite sheet draws it under a link made while the Pi has none and the page is on a loopback address,
 * where the link works only on this device. Nothing for a reader who can't act on it.
 */
export const PublicAddressSetup = plugin(thingsPlugin.name).component<Record<never, never>>("public-address-setup");

/** Workspace Settings sections, for an app that gives each section its own header and route. */
export type PiDirectory = "people" | "groups" | "invite-links";
export type WorkspaceSettingsSection =
	| {
			readonly kind: "things";
			readonly onNew: () => void;
			readonly onDisabled: () => void;
			/** Kinds and interfaces presented elsewhere by the host. Disabled things remain available for recovery. */
			readonly omitListedKinds?: ReadonlySet<KindName>;
	  }
	| { readonly kind: "disabled" }
	| { readonly kind: "manage"; readonly hideTitle?: boolean }
	| { readonly kind: "this-pi"; readonly onOpen: (page: PiDirectory) => void; readonly children?: ReactNode }
	| { readonly kind: "directory"; readonly page: PiDirectory };

/** A section of a workspace's Settings face, with the same permission checks as the full face. */
export const WorkspaceSettingsPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly section: WorkspaceSettingsSection;
	readonly manage: readonly SettingsManage[];
	/** Kinds omitted from both the ordinary list and Disabled here. */
	readonly omitKinds?: ReadonlySet<KindName>;
}>("workspace-settings-pane");

/** A thing's Settings face with the placing app's parent navigation. */
export const ThingSettingsPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly back: ReactNode;
	readonly manage: readonly SettingsManage[];
	readonly omitKinds?: ReadonlySet<KindName>;
}>("thing-settings-pane");

/** The existing thing actions for a list whose rows open content in its host. */
export const ThingRowActions = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	readonly from: string;
	readonly onClose: () => void;
	readonly onOpen: () => void;
}>("thing-row-actions");

/** The add choices and make steps placed in a page whose caller provides the way back. */
export const AddThingPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly backLabel: string;
	readonly onBack: () => void;
	readonly onAdded: (added: Added) => void;
	readonly onChoose: (kind: KindName) => void;
	readonly chosen?: KindName;
	readonly onGroup: (name: KindName) => void;
	readonly group?: KindName;
}>("add-thing-pane");
