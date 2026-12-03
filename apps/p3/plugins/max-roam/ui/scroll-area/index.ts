// Elanor's ScrollArea, every part its own (the scrollbar's `visibility` included). Kept as p2 Elanor's module so its
// users import it from one place.
import { ScrollArea } from "@earendil-works/elanor-react";

export type { ScrollAreaScrollbarProps } from "@earendil-works/elanor-react";

// Elanor 0.1.1 does not export `ScrollAreaScrollbarVisibility` (its scrollbar has no `visibility` prop yet): the
// newer Elanor's union, kept locally so the barrel's surface stays the same.
export type ScrollAreaScrollbarVisibility = "always" | "scrolling";

export const Root = ScrollArea.Root;
export const Viewport = ScrollArea.Viewport;
export const Content = ScrollArea.Content;
export const Scrollbar = ScrollArea.Scrollbar;
export const Thumb = ScrollArea.Thumb;
export const Corner = ScrollArea.Corner;
