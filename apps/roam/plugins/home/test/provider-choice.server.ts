// The servers of `provider-choice.test.tsx`: without the providers plugin, whose own sign-in flow for OpenAI would stand
// beside the scripted one (`test/plugins/late-address-flow`).

import type { ComponentServer } from "../../../test/component-server.ts";

export const server = (): ComponentServer => ({ options: { leaveOut: ["providers"] } });
