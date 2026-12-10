// Server-side rules of the equipment platform (tuvnajran): shared with the browser code so both apply the same logic.
// Every write of fleet_db goes through guardWrite: Safety Hold, documented TUV review, roles, driver scope, consent, no deletions.
export { guardWrite, resolveFleetRole, filterForDriver, driverEquipmentIds } from "../../platforms/fleet/src/lib/guard.ts";
export type { HubDb, Actor } from "../../platforms/fleet/src/lib/guard.ts";
export { checkDocFile } from "../../platforms/fleet/src/lib/docs.ts";
