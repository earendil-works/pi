// The real worker's IPC envelope for stand-in processes. Importing the server's whole API in every fork would load
// its HTTP stack, providers and things layer just to send and read control messages.

export { workerControl, workerMessage } from "../src/api/v1/shared/control.ts";
