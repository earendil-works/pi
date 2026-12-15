// The command menu's commands on a shown target (`TargetCommands`: Copy link, Share…, Copy invite link…) for a host
// drawing a target's view itself rather than through `HostedView` (the coding app's session frame).

import { plugin, type Target } from "@earendil-works/p4/v1/web";
import { thingsPlugin } from "./plugin.ts";

/**
 * The commands on `target` (`target-commands.tsx`: Copy link, Share…, Copy invite link…), handled in the command scope
 * it is rendered in: every hosted view mounts it with its target, and a host drawing a target's view itself (the coding
 * app's session frame) renders it there, so they act on the view the focus is in. Draws Share's sheet while asked.
 */
export const TargetCommands = plugin(thingsPlugin.name).component<{ readonly target: Target }>("target-commands");
