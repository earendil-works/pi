// A touch of the phone's haptics for what the reader does and sees happen: a send, a stop, a picked-up tab, a wheel
// turning. In p2's iOS app (a Capacitor shell) through its Haptics plugin; elsewhere nothing, unless
// the caller names a vibration for browsers that have one (Android's; iOS Safari has none).

/** The part of Capacitor's bridge that the iOS app puts into the page. */
interface CapacitorBridge {
	isNativePlatform?: () => boolean;
	nativePromise?: (plugin: string, method: string, options?: object) => Promise<unknown>;
}

const bridge = (): CapacitorBridge | undefined => {
	const capacitor = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
	return capacitor?.isNativePlatform?.() && capacitor.nativePromise ? capacitor : undefined;
};

/** Whether the page runs in the iOS app, with its native haptics. */
export const hasNativeHaptics = (): boolean => bridge() !== undefined;

/**
 * What is felt: `selection` a wheel passing an item (iOS's picker tick), `light` and `medium` a tap of a weight
 * (a button's press, a tab picked up), `success`, `warning` and `error` iOS's notifications.
 */
export type Haptic = "selection" | "light" | "medium" | "success" | "warning" | "error";

/** iOS's selection feedback has to be begun first; it ends a while after the last tick. */
const SELECTION_ENDS = 1000;
let selecting: ReturnType<typeof setTimeout> | undefined;

/**
 * Plays `kind` in the iOS app. Elsewhere `web` (ms), if given, is a vibration where the browser has one; else nothing.
 */
export function haptic(kind: Haptic, web?: number): void {
	const native = bridge();
	if (!native?.nativePromise) {
		if (web !== undefined) navigator.vibrate?.(web);
		return;
	}
	const call = (method: string, options?: object): void => {
		native.nativePromise?.("Haptics", method, options).catch(() => {});
	};
	if (kind === "selection") {
		if (selecting === undefined) call("selectionStart");
		clearTimeout(selecting);
		selecting = setTimeout(() => {
			selecting = undefined;
			call("selectionEnd");
		}, SELECTION_ENDS);
		call("selectionChanged");
		return;
	}
	if (kind === "light" || kind === "medium") call("impact", { style: kind.toUpperCase() });
	else call("notification", { type: kind.toUpperCase() });
}
