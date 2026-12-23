// The late address flow's texts (test code): its one method's label.

import { lateAddressPlugin } from "./plugin.ts";

/** The flow's texts, by key. */
export const messages = lateAddressPlugin.messages({ en: { browser: "In the browser" } });
