// The device a page stand-in says it runs on (`navigator.platform`, which `mod` follows: Cmd on Apple's devices, Ctrl
// elsewhere), for the tests of one suite. Called inside a `describe`: stand-in files share a process (testing.md, "The
// page, stand-ins"), so a hook at a file's top level, or a platform never put back, would reach the next file's tests.

import { afterEach, beforeEach } from "node:test";

/** Each test of the suite this is called in runs on `platform` ("Win32", "MacIntel"); the environment's own after it. */
export function onPlatform(platform: string): void {
	// Opening a page installs a new window. Put the property back on the navigator this hook actually changed.
	let device: Navigator;
	let own: PropertyDescriptor | undefined;
	beforeEach(() => {
		device = navigator;
		own = Object.getOwnPropertyDescriptor(device, "platform");
		Object.defineProperty(device, "platform", { value: platform, configurable: true });
	});
	afterEach(() => {
		if (own === undefined) Reflect.deleteProperty(device, "platform");
		else Object.defineProperty(device, "platform", own);
	});
}
