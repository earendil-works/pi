// The clock plugin's texts in Pi's own pages. The clock's page is served to anyone, signed in or not, so it has no
// reader whose language Pi knows: its texts are in its script (`clock-page.ts`), by the browser's language.

import { clockPlugin } from "./plugin.ts";

export const messages = clockPlugin.messages({
	en: { clock: "Clock" },
});
