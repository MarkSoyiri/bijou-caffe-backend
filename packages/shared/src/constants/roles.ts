export const ROLES = {
  CUSTOMER: "CUSTOMER",
  ADMIN: "ADMIN",
  MANAGER: "MANAGER",
  KITCHEN_STAFF: "KITCHEN_STAFF",
  RIDER: "RIDER",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ADMIN_SIDE_ROLES: Role[] = [
  ROLES.ADMIN,
  ROLES.MANAGER,
  ROLES.KITCHEN_STAFF,
];

export const ALL_ROLES: Role[] = Object.values(ROLES);
