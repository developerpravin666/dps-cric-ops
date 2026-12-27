export type Role =
  | "platform_admin"
  | "tenant_owner"
  | "tenant_admin"
  | "scorer"
  | "umpire"
  | "captain"
  | "player"
  | "spectator";

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  timezone: string;
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  tenant_id: string;
  role: Role;
}
