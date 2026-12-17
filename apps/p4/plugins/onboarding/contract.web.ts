// The onboarding plugin's page contract (`@earendil-works/p4/v1/web/onboarding`): Show me around, the one look every
// entry to the tour has (Home's returning welcome, the chips under a new session's composer), as a component token, so
// another plugin's page places it through `useComponent` and nothing shows without this plugin.

import type { Track } from "./contract.ts";
import { onboardingWeb } from "./web-plugin.ts";

/** What Show me around takes: the track it opens (`null`: none, the first screen, or where the owner left off). */
export type ShowAroundProps = { readonly track: Track | null };

/**
 * Show me around (the B17/B18 design's tour chip): a pill with the Pi symbol and the words, a thin outline in the
 * logo's colours, linking to the onboarding app at `track`. It draws nothing for anyone but an owner.
 */
export const ShowAround = onboardingWeb.component<ShowAroundProps>("show-around");
