// The device as the plugins' hooks reach it (`contract.web.ts`): the types of what the page may ask of it, and the
// registry its one implementation (`device.ts`) is served by. Types and a token only: every plugin using a hook
// bundles a copy of this file.

import { hostBridgePlugin } from "./plugin.ts";
import type { HapticStyle, HostKey } from "./spec/native.ts";

/** What a page may ask of the device it runs on. */
export type HostFeature = "haptic" | "share" | "keys";

/**
 * How a feature is there: `native`, a phone app does it; `web`, the browser does it its own way (its share sheet or a
 * copy); `none`, asking does nothing.
 */
export type HostSupport = "native" | "web" | "none";

/** What a share hands over: at least one of `text` and `url` (absolute). */
export type ShareContent = {
	readonly title?: string | undefined;
	readonly text?: string | undefined;
	readonly url?: string | undefined;
};

/** How a share went: handed to a share sheet, copied instead, dismissed by the person, or failed. */
export type ShareOutcome = "shared" | "copied" | "dismissed" | "failed";

/** Text and files the person shared into the app, to put into a composer: never sent for them. */
export type SharedIn = {
	/** The app's own id of it, the same each time the app hands it over, also to a page loaded again. */
	readonly id: string;
	/** Empty for files alone. */
	readonly text: string;
	readonly files: readonly File[];
	/** Says a composer has it: it is gone from here, and the app forgets it. */
	readonly taken: () => void;
};

/** A row of keys for the fields inside `within`; `onKey` hears each tap by the key's id. */
export type KeyRowEntry = {
	readonly within: Element;
	readonly keys: readonly HostKey[];
	readonly onKey: (id: string) => void;
};

/** The device, one per page, shared by every plugin. */
export type DeviceHost = {
	/** Calls `changed` when a feature or what was shared in changed. */
	readonly subscribe: (changed: () => void) => () => void;
	readonly support: (feature: HostFeature) => HostSupport;
	readonly haptic: (style: HapticStyle) => void;
	readonly share: (content: ShareContent) => Promise<ShareOutcome>;
	/** Shows `entry`'s keys while a field inside it has the focus, until the function it returns. */
	readonly keyRow: (entry: KeyRowEntry) => () => void;
	/** The oldest thing shared in that no composer took yet. */
	readonly shared: () => SharedIn | undefined;
};

/** The page's device: served by the host bridge's own page facet, one or (its plugin off) none. */
export const DeviceHosts = hostBridgePlugin.registry<DeviceHost, DeviceHost | undefined>("device-host", {
	version: 1,
});
