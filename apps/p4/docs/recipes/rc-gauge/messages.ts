// The gauge plugin's texts people read.

import { gaugePlugin } from "./plugin.ts";

export const messages = gaugePlugin.messages({
	en: {
		tickRead: "Read",
		tickSet: "Set",
		meter: "Meter",
		manual: "Manual meter",
		mayNotRead: "You may not read that meter.",
	},
});
