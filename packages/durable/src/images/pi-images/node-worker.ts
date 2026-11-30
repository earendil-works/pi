// The worker thread of `createNodePiImages()`: pi-images prepares images here, off the caller's event loop. The
// thread keeps its instance as long as it lives itself (its `idleMs`): a shorter time of its own would only drop and
// recompile the instance between images the thread is kept for.
import { workerData } from "node:worker_threads";
import { type ImageThreadData, serveImages } from "../thread.ts";
import { createNodePiImages } from "./node.ts";

serveImages(await createNodePiImages({ worker: false, idleMs: (workerData as ImageThreadData).idleMs }));
