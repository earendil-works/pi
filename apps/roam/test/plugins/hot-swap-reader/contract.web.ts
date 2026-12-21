// The late-successor reader's registries (`test/hot-swap/controls.test.ts`): `Plain`, which `hot-swap-plain`'s facet
// contributes to (it changes at a reload's commit), and `Late`, which `hot-swap-late`'s object contributes to (it
// changes once that object's successor is live, after the reload resolved).

import type { ComponentType } from "react";
import { readerPlugin } from "./plugin.ts";

/** Components the reader draws on every page, contributed by a facet. */
export const Plain = readerPlugin.registry<ComponentType, readonly ComponentType[]>("plain", { version: 1 });

/** Components the reader draws on every page, contributed by an object. */
export const Late = readerPlugin.registry<ComponentType, readonly ComponentType[]>("late", { version: 1 });
