// The flows probe's texts (test code): its methods' labels.

import { flowsProbePlugin } from "./plugin.ts";

/** The probe's texts, by key. */
export const messages = flowsProbePlugin.messages({ en: { label: (text: string) => text } });
