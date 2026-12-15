// The memo control's registries (`test/hot-swap/controls.test.ts`): click handlers other plugins contribute. `ByProp`'s
// first is handed down through a memoized child's props (what the author rule forbids: the child keeps the previous
// generation's handler in its other buffer); `ById`'s is read by the child itself, subscribed (what the rule asks).

import { memoPlugin } from "./plugin.ts";

/** A click handler, handed down as a prop. */
export const ByProp = memoPlugin.registry<() => void, readonly (() => void)[]>("by-prop", { version: 1 });

/** A click handler, read where it is used. */
export const ById = memoPlugin.registry<() => void, readonly (() => void)[]>("by-id", { version: 1 });
