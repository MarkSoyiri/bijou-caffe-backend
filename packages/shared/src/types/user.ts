import type { AccountStatus, RiderAvailability } from "../constants/statuses.js";
import type { Role } from "../constants/roles.js";

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  accountStatus: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RiderProfile {
  id: string;
  userId: string;
  vehicleType: string | null;
  vehicleRegistration: string | null;
  availability: RiderAvailability;
  accountStatus: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProfile {
  id: string;
  userId: string;
  adminRole: Role;
  permissions: string[];
  accountStatus: AccountStatus;
  createdAt: string;
  updatedAt: string;
}
