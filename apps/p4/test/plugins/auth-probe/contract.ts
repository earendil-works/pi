// The test consumer's two sign-in flows and shared labels.

import { type FlowName, plugin } from "@earendil-works/p4/v1";

const authProbe = plugin("p4-test-auth-probe");
export const FLOWS = [authProbe.id("calendar") as FlowName, authProbe.id("mail") as FlowName] as const;
export const messages = authProbe.messages({ en: { token: "Token" } });
