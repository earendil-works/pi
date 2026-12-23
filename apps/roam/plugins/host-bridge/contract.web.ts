// The host bridge's contract for the page (`@earendil-works/pi-roam/v1/web/host-bridge`): what a plugin may ask of the
// device the page runs on, as hooks. In a phone app they are the device's own (a haptic, the share sheet, a row of keys
// over the keyboard); in a browser its share sheet, else nothing: no caller checks first. Several plugins may give keys:
// the row is the focused field's.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { shareInBrowser } from "./browser-share.ts";
import {
	type DeviceHost,
	DeviceHosts,
	type HostFeature,
	type HostSupport,
	type ShareContent,
	type SharedIn,
	type ShareOutcome,
} from "./device-host.ts";
import type { HapticStyle, HostKey } from "./spec/native.ts";

export type {
	HostFeature,
	HostSupport,
	KeyRowEntry,
	ShareContent,
	SharedIn,
	ShareOutcome,
} from "./device-host.ts";
/** The device every hook here reads, one per page: the host bridge serves it; a plugin's test serves one of its own. */
export { type DeviceHost, DeviceHosts } from "./device-host.ts";
export type { HapticStyle, HostKey } from "./spec/native.ts";

/** How the device has `feature` now: for a control that shows only where it does something. */
export function useHostSupport(feature: HostFeature): HostSupport {
	return useDevice((device) => device?.support(feature) ?? (feature === "share" ? "web" : "none"));
}

/** Plays a haptic, for a press or an answer the person waits for; nothing on a device without. One function. */
export function useHaptic(): (style: HapticStyle) => void {
	const latest = useLatestDevice();
	return useCallback((style) => latest.current?.haptic(style), [latest]);
}

/**
 * Shares a text or an address: the app's or the browser's share sheet, else copied; answers how it went, so the caller
 * can say "Copied". Call it in the press's handler: a browser allows it only there. One function.
 */
export function useShare(): (content: ShareContent) => Promise<ShareOutcome> {
	const latest = useLatestDevice();
	return useCallback((content) => latest.current?.share(content) ?? shareInBrowser(content), [latest]);
}

/**
 * Gives the fields inside `within` a row of `keys` over the on-screen keyboard while one of them has the focus (the
 * innermost element's where several hold it), and calls `onKey` with a tapped key's id; the focus stays in the field.
 * Memoize `keys`. No row: an empty list, or a device without (`useHostSupport("keys")`: a component with a row of its
 * own on the page draws it then).
 */
export function useKeyRow(
	within: RefObject<Element | null>,
	keys: readonly HostKey[],
	onKey: (id: string) => void,
): void {
	const device = useRegistry(DeviceHosts);
	const latest = useRef(onKey);
	useLayoutEffect(() => {
		latest.current = onKey;
	}, [onKey]);
	// Not a layout effect: an element around the calling component gets its ref only after that ran, at the first render.
	useEffect(() => {
		const element = within.current;
		if (device === undefined || element === null || keys.length === 0) return;
		return device.keyRow({ within: element, keys, onKey: (id) => latest.current(id) });
	}, [device, within, keys]);
}

/**
 * The oldest text and files the person shared into the app that no composer has yet: for a screen that puts them into
 * its composer and then calls `taken`. Never send them.
 */
export function useSharedIn(): SharedIn | undefined {
	return useDevice((device) => device?.shared());
}

/** What `read` says of the device now, following it. */
function useDevice<T>(read: (device: DeviceHost | undefined) => T): T {
	const device = useRegistry(DeviceHosts);
	const subscribe = useCallback((changed: () => void) => device?.subscribe(changed) ?? NOTHING, [device]);
	return useSyncExternalStore(subscribe, () => read(device));
}

/** The device at a handler's call, for hooks answering one function. */
function useLatestDevice(): RefObject<DeviceHost | undefined> {
	const device = useRegistry(DeviceHosts);
	const latest = useRef(device);
	useLayoutEffect(() => {
		latest.current = device;
	}, [device]);
	return latest;
}

const NOTHING = (): void => {};
