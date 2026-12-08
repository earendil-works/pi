// The admin plugin's app token (target §21, "Super Admin"): what the page registers Super Admin under and what other
// plugins name it by. Data only: every facet imports it, and `/v1` promises it (`AdminApp`).

import { adminPlugin } from "./plugin.ts";

/** Super Admin (`p4.admin.app`), a global app over the whole tree. */
export const AdminApp = adminPlugin.app("app");
