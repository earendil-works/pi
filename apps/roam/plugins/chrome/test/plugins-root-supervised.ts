// `plugins-root.ts` for a Pi under a supervisor (`// roam-test: server plugins/chrome/test/plugins-root-supervised.ts`), so that
// Restart is offered: what the server asks of its supervisor ends nothing.

import type { ComponentServer } from "../../../test/component-server.ts";
import { overRoot } from "./plugins-root.ts";

export const server = (): Promise<ComponentServer> => overRoot({ supervised: () => {} });
