// The things plugin's shared page layout, target commands, the parts other plugins show where a link works only on
// this device (`PublicAddressParts`), the notes other plugins show where access is given (`ShareParts`) and QR code.

import type { KindName, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin, type SettingsManage, type SheetFrame, type Target } from "@earendil-works/pi-roam/v1/web";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { thingsPlugin } from "./plugin.ts";
import type { PublicAddressPart } from "./public-address-parts.ts";

export { type PublicAddressPart, PublicAddressParts } from "./public-address-parts.ts";
export { type SharePart, type SharePartProps, ShareParts } from "./share-parts.ts";

/** The parts other plugins show at `slot`, where a link works only on this device (`PublicAddressParts`). */
export const PublicAddressPartsAt = plugin(thingsPlugin.name).component<{ readonly slot: PublicAddressPart["slot"] }>(
	"public-address-parts-at",
);

/** A page of rows with the same column and header as Settings, with a read-only title. */
export const TitledPage = plugin(thingsPlugin.name).component<{
	readonly Icon: ComponentType;
	readonly title: string;
	readonly subtitle: string;
	readonly children: ReactNode;
}>("titled-page");

/** Browse requests in a desktop pane or phone drawer. The title names it when navigation replaces it. */
export const RequestBrowser = plugin(thingsPlugin.name).component<
	ComponentProps<typeof SheetFrame> & { readonly navigation?: ReactNode }
>("request-browser");

/**
 * The commands on `target` (`target-commands.tsx`: Copy link, Share…, Copy invite link…), handled in the command scope
 * it is rendered in: every hosted view mounts it with its target, and a host drawing a target's view itself (the coding
 * app's session frame) renders it there, so they act on the view the focus is in. Draws Share's sheet while asked.
 */
export const TargetCommands = plugin(thingsPlugin.name).component<{ readonly target: Target }>("target-commands");

/**
 * `text` as a QR code a phone scans (dark on light in every theme), named `label` for a screen reader: the invite sheet's
 * link, and a Pi's address to open on a phone (the onboarding's).
 */
export const QrCode = plugin(thingsPlugin.name).component<{ readonly text: string; readonly label: string }>("qr-code");

/** The content-sized bottom sheet for Settings details on a phone. */
export const SettingsDetailSheet = plugin(thingsPlugin.name).component<
	ComponentProps<typeof SheetFrame> & { readonly heading?: "content" }
>("settings-detail-sheet");

/** A workspace's Settings face in a host's pane: the same sections, no way up, the kinds `omitKinds` names left out. */
export const WorkspaceSettingsPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly manage: readonly SettingsManage[];
	readonly omitKinds: ReadonlySet<KindName>;
}>("workspace-settings-pane");

/** The existing thing Settings face, with the host supplying its way back. */
export const ThingSettingsPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly manage: readonly SettingsManage[];
}>("thing-settings-pane");
