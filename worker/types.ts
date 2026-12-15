import type { TeamMember } from '../src/types/domain';

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  OWNER_EMAIL?: string;
  APP_URL?: string;
  RESEND_API_KEY?: string;
  RESEND_WEBHOOK_SECRET?: string;
  RESEND_FROM_EMAIL?: string;
  ASSETS?: AssetsBinding;
}

export interface AuthenticatedContext {
  authUserId: string;
  email: string;
  member: TeamMember;
}

export type AuthResolution =
  | { kind: 'authenticated'; ctx: AuthenticatedContext }
  | { kind: 'unauthenticated'; message: string }
  | { kind: 'suspended'; email: string; message: string }
  | { kind: 'unauthorized'; email: string; message: string }
  | { kind: 'misconfigured'; message: string };

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
