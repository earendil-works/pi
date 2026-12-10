// The web entry of the lazy chunk test: the browser tests' page (`main.ts`) with its React on `globalThis`
// (`pageReact`) and `loadLazy`, a literal `import()` of `lazy.ts`, which the base bundle builds as a lazy chunk.

import * as React from "react";
import { start } from "./main.ts";

Object.assign(globalThis, { pageReact: React, loadLazy: () => import("./lazy.ts") });
start();
