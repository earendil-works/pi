// The redirect probe's texts (test code): its methods' labels.

import { redirectProbePlugin } from "./plugin.ts";

/** The probe's texts, by key. */
export const messages = redirectProbePlugin.messages({ en: { label: (text: string) => text } });
