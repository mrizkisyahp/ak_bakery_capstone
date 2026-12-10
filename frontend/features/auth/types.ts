export type AuthRole = "SUPERADMIN" | "ADMIN" | "SPG";

export interface AuthUserSession {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: AuthRole;
  mustChangePassword: boolean;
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
