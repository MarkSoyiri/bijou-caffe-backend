import { ROLES, type Role } from "./roles.js";

export const PERMISSIONS = {
  // Profile / self
  PROFILE_READ_SELF: "profile:read:self",
  ORDERS_READ_SELF: "orders:read:self",
  RESERVATIONS_READ_SELF: "reservations:read:self",

  // Admin / operations
  ADMIN_DASHBOARD_READ: "admin:dashboard:read",
  ADMIN_ORDERS_READ: "admin:orders:read",
  ADMIN_ORDERS_MANAGE: "admin:orders:manage",
  ADMIN_PRODUCTS_READ: "admin:products:read",
  ADMIN_PRODUCTS_MANAGE: "admin:products:manage",
  ADMIN_RIDERS_READ: "admin:riders:read",
  ADMIN_RIDERS_MANAGE: "admin:riders:manage",
  ADMIN_DELIVERIES_READ: "admin:deliveries:read",
  ADMIN_DELIVERIES_MANAGE: "admin:deliveries:manage",
  ADMIN_SETTINGS_READ: "admin:settings:read",
  ADMIN_SETTINGS_MANAGE: "admin:settings:manage",
  ADMIN_FINANCIAL_READ: "admin:financial:read",
  ADMIN_FINANCIAL_MANAGE: "admin:financial:manage",
  ADMIN_EXPENSES_READ: "admin:expenses:read",
  ADMIN_EXPENSES_MANAGE: "admin:expenses:manage",
  ADMIN_FINANCIAL_EXPORT: "admin:financial:export",
  ADMIN_CUSTOMERS_READ: "admin:customers:read",
  ADMIN_CUSTOMERS_MANAGE: "admin:customers:manage",
  ADMIN_RESERVATIONS_READ: "admin:reservations:read",
  ADMIN_RESERVATIONS_MANAGE: "admin:reservations:manage",
  ADMIN_PROMOTIONS_READ: "admin:promotions:read",
  ADMIN_PROMOTIONS_MANAGE: "admin:promotions:manage",
  ADMIN_EXPERIENCES_READ: "admin:experiences:read",
  ADMIN_EXPERIENCES_MANAGE: "admin:experiences:manage",
  ADMIN_MEDIA_MANAGE: "admin:media:manage",
  ADMIN_STAFF_READ: "admin:staff:read",
  ADMIN_STAFF_MANAGE: "admin:staff:manage",

  // Kitchen
  KITCHEN_ORDERS_READ: "kitchen:orders:read",
  KITCHEN_ORDERS_UPDATE: "kitchen:orders:update",

  // Rider
  RIDER_PROFILE_READ_SELF: "rider:profile:read:self",
  RIDER_DELIVERIES_READ_SELF: "rider:deliveries:read:self",
  RIDER_DELIVERIES_UPDATE_SELF: "rider:deliveries:update:self",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  [ROLES.CUSTOMER]: [
    PERMISSIONS.PROFILE_READ_SELF,
    PERMISSIONS.ORDERS_READ_SELF,
    PERMISSIONS.RESERVATIONS_READ_SELF,
  ],
  [ROLES.ADMIN]: Object.values(PERMISSIONS),
  [ROLES.MANAGER]: [
    PERMISSIONS.PROFILE_READ_SELF,
    PERMISSIONS.ADMIN_DASHBOARD_READ,
    PERMISSIONS.ADMIN_ORDERS_READ,
    PERMISSIONS.ADMIN_ORDERS_MANAGE,
    PERMISSIONS.ADMIN_PRODUCTS_READ,
    PERMISSIONS.ADMIN_PRODUCTS_MANAGE,
    PERMISSIONS.ADMIN_RIDERS_READ,
    PERMISSIONS.ADMIN_RIDERS_MANAGE,
    PERMISSIONS.ADMIN_DELIVERIES_READ,
    PERMISSIONS.ADMIN_DELIVERIES_MANAGE,
    PERMISSIONS.ADMIN_SETTINGS_READ,
    PERMISSIONS.ADMIN_FINANCIAL_READ,
    PERMISSIONS.ADMIN_EXPENSES_READ,
    PERMISSIONS.ADMIN_CUSTOMERS_READ,
    PERMISSIONS.ADMIN_RESERVATIONS_READ,
    PERMISSIONS.ADMIN_RESERVATIONS_MANAGE,
    PERMISSIONS.ADMIN_PROMOTIONS_READ,
    PERMISSIONS.ADMIN_PROMOTIONS_MANAGE,
    PERMISSIONS.ADMIN_EXPERIENCES_READ,
    PERMISSIONS.ADMIN_EXPERIENCES_MANAGE,
    PERMISSIONS.ADMIN_MEDIA_MANAGE,
    PERMISSIONS.KITCHEN_ORDERS_READ,
    PERMISSIONS.KITCHEN_ORDERS_UPDATE,
  ],
  [ROLES.KITCHEN_STAFF]: [
    PERMISSIONS.PROFILE_READ_SELF,
    PERMISSIONS.KITCHEN_ORDERS_READ,
    PERMISSIONS.KITCHEN_ORDERS_UPDATE,
  ],
  [ROLES.RIDER]: [
    PERMISSIONS.PROFILE_READ_SELF,
    PERMISSIONS.RIDER_PROFILE_READ_SELF,
    PERMISSIONS.RIDER_DELIVERIES_READ_SELF,
    PERMISSIONS.RIDER_DELIVERIES_UPDATE_SELF,
  ],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}
