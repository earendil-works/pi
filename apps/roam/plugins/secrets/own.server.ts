// The secrets plugin's own names for its server facet, which its server code shares: not its public API (its contract
// files), so no other plugin imports them.

import { secretsPlugin } from "./plugin.ts";

/**
 * The owner of the secrets plugin's records on the things store (`ThingRecords`): each secret's token, bound to the
 * thing whose life it follows.
 */
export const SECRETS_OWNER = secretsPlugin.name;
