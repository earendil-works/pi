// The things plugin's shared page layout, target commands, public address setup and QR code.

import type { KindName, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { plugin, type SettingsManage, type SheetFrame, type Target } from "@earendil-works/p4/v1/web";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { thingsPlugin } from "./plugin.ts";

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
 * An offer to give this Pi an address others reach it at (`PublicAddresses`), implemented by the plugin that would
 * relay it: the invite sheet draws it under a link made while the Pi has none and the page is on a loopback address,
 * where the link works only on this device. Nothing for a reader who can't act on it.
 */
export const PublicAddressSetup = plugin(thingsPlugin.name).component<Record<never, never>>("public-address-setup");

/**
 * `text` as a QR code a phone scans (dark on light in every theme), named `label` for a screen reader: the invite sheet's
 * link, and a Pi's address to open on a phone (the onboarding's).
 */
export const QrCode = plugin(thingsPlugin.name).component<{ readonly text: string; readonly label: string }>("qr-code");

/** The content-sized bottom sheet for Settings details on a phone. */
export const SettingsDetailSheet = plugin(thingsPlugin.name).component<
	ComponentProps<typeof SheetFrame> & { readonly heading?: "content" }
>("settings-detail-sheet");

/** Reuses workspace Settings controls in a host's flat list or a detail view. */
export const WorkspaceSettingsPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly manage: readonly SettingsManage[];
	readonly omitKinds: ReadonlySet<KindName>;
	readonly page:
		| {
				readonly kind: "things";
				readonly title: string;
				readonly share: () => void;
				readonly manage: () => void;
		  }
		| { readonly kind: "manage" };
}>("workspace-settings-pane");

/** The existing thing Settings face, with the host supplying its way back. */
export const ThingSettingsPane = plugin(thingsPlugin.name).component<{
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly manage: readonly SettingsManage[];
}>("thing-settings-pane");
