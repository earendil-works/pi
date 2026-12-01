// Elanor's Ticker, which its npm release does not have yet: its source from Elanor's `p2-changes` branch (commit
// 50fad26, `packages/react/src/ticker`), unchanged but for p2 Elanor's formatting and for the mouse wheel in `drum.ts`
// (`wheelMove`, `glide`, the `wheel` handler: the drum goes after the wheel smoothly, a notch is one item, and a
// page that already scrolls does not turn it), which is to go upstream. Replace it with `Ticker` from
// `@earendil-works/elanor-react` once Elanor ships it with that.
export type { TickerItemProps, TickerRootProps } from "./ticker.tsx";
export { TickerItem as Item, TickerRoot as Root } from "./ticker.tsx";
