export type AuthRole = "SUPERADMIN" | "ADMIN" | "SPG";

export interface AuthUserSession {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phoneNumber?: string;
  address?: string;
  role: AuthRole;
  isActive?: boolean;
  mustChangePassword: boolean;
  version?: number;
}

export interface MockAuthAccount extends AuthUserSession {
  password: string;
  isActive: boolean;
  label: string;
}

export const ROLE_HOME_ROUTE: Record<AuthRole, string> = {
  SUPERADMIN: "/superadmin",
  ADMIN: "/admin/produk",
  SPG: "/spg",
};
