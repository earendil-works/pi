// `/v1/testing` as a component test has it in the page: what of it is plain data.

export const PHONE = { width: 390, height: 844, phone: true } as const;
export const DESKTOP = { width: 1280, height: 900, phone: false } as const;
export { targetPath } from "../../web/route.ts";
export { Place } from "../places/contract.ts";
export { ids, ROOT_CONVERSATION } from "../test-ids.ts";
