/**
 * Workspace roles, shared by the server (enforcement) and the browser (typed calls).
 * Owners and admins manage the workspace, its members and invitations; editors and viewers
 * can't. Viewers are also read-only for planning data, which the API enforces separately.
 */
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";

export const ac = createAccessControl(defaultStatements);

export const roles = {
  owner: ac.newRole(ownerAc.statements),
  admin: ac.newRole(adminAc.statements),
  editor: ac.newRole(memberAc.statements),
  viewer: ac.newRole(memberAc.statements),
};
