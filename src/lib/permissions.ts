export type WashRole = "owner" | "admin" | "attendant";
export type PortalMode = "admin" | "pos";
export type JobStatus = "queued" | "assigned" | "washing" | "ready" | "closed" | "on_hold" | "cancelled";

export function canOpenPortal(role: WashRole | null, portal: PortalMode): boolean {
  if (!role) return false;
  return portal === "pos" || role === "owner" || role === "admin";
}

export function canManageEmployee(actor: WashRole, target: WashRole): boolean {
  if (actor === "owner") return target !== "owner";
  return actor === "admin" && target === "attendant";
}

export function canInviteRole(actor: WashRole, invited: WashRole): boolean {
  if (invited === "attendant") return actor === "owner" || actor === "admin";
  return invited === "admin" && actor === "owner";
}

export function canPerformJobAction(
  role: WashRole,
  status: JobStatus,
  action: "start" | "complete" | "handover" | "assign",
  isAssignedAttendant = false
): boolean {
  if (action === "start") return role === "attendant" && isAssignedAttendant && (status === "assigned" || status === "queued");
  if (action === "complete") return role === "attendant" && isAssignedAttendant && status === "washing";
  if (action === "handover") return (role === "owner" || role === "admin") && status === "ready";
  if (action === "assign") return (role === "owner" || role === "admin") && ["queued", "assigned", "washing", "ready"].includes(status);
  return false;
}
