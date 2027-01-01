// The device id some model providers' OAuth sign-ins send (`SignInDevice`), for every plugin's sign-in with pi-ai.

import { type Brand, method, obj, str } from "@earendil-works/pi-roam/v1";
import { providersPlugin } from "./plugin.ts";

/** This Pi's device id, which some providers' OAuth sign-ins send: made by the store at its first use. */
export type DeviceId = Brand<string, "pi.providers.device">;

export const DeviceId = str<DeviceId>();

/** This Pi as a device to a model provider, for trusted server code: no caller is checked. */
export const SignInDevice = providersPlugin.local("sign-in-device", {
	version: 1,
	params: {},
	members: {
		/** This Pi's device id, made at its first use and kept. */
		id: method(obj({}), DeviceId),
	},
});
