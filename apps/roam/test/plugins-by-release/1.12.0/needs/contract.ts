import { method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { needsPlugin } from "./plugin.ts";

/** What a test asks the plugin to do as an outside plugin does it. */
export const Needs = needsPlugin.remote("needs", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {},
	methods: {
		asked: method(obj({}), str()),
		details: method(obj({ plugin: str(), root: str() }), str()),
		update: method(obj({}), str()),
		signIn: method(obj({}), str()),
	},
});
