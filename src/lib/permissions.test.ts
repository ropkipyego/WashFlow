import { describe, expect, it } from "vitest";
import { canInviteRole, canManageEmployee, canOpenPortal, canPerformJobAction } from "./permissions";

describe("WashFlow three-role access model", () => {
  it("allows owner and admin into the admin portal", () => {
    expect(canOpenPortal("owner", "admin")).toBe(true);
    expect(canOpenPortal("admin", "admin")).toBe(true);
  });
  it("keeps attendants out of the admin portal but allows the POS", () => {
    expect(canOpenPortal("attendant", "admin")).toBe(false);
    expect(canOpenPortal("attendant", "pos")).toBe(true);
  });
  it("allows only the owner to invite or manage admins", () => {
    expect(canInviteRole("owner", "admin")).toBe(true);
    expect(canInviteRole("admin", "admin")).toBe(false);
    expect(canManageEmployee("admin", "admin")).toBe(false);
    expect(canManageEmployee("owner", "admin")).toBe(true);
  });
  it("allows admins to manage attendants, not other admins", () => {
    expect(canInviteRole("admin", "attendant")).toBe(true);
    expect(canManageEmployee("admin", "attendant")).toBe(true);
    expect(canManageEmployee("attendant", "attendant")).toBe(false);
  });
  it("keeps washing actions with the assigned attendant", () => {
    expect(canPerformJobAction("attendant", "assigned", "start", true)).toBe(true);
    expect(canPerformJobAction("attendant", "assigned", "start", false)).toBe(false);
    expect(canPerformJobAction("attendant", "washing", "complete", true)).toBe(true);
    expect(canPerformJobAction("admin", "washing", "complete", true)).toBe(false);
  });
  it("keeps handover and assignment with owner/admin", () => {
    expect(canPerformJobAction("admin", "ready", "handover")).toBe(true);
    expect(canPerformJobAction("attendant", "ready", "handover", true)).toBe(false);
    expect(canPerformJobAction("owner", "queued", "assign")).toBe(true);
    expect(canPerformJobAction("attendant", "queued", "assign", true)).toBe(false);
  });
});
