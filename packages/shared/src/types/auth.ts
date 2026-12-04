import type { AccountStatus } from "../constants/statuses.js";
import type { Role } from "../constants/roles.js";

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  accountStatus: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionInfo {
  user: AuthUser;
}
