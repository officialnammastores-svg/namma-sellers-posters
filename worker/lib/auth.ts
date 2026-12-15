import type { PermissionSet, TeamMember } from '../../src/types/domain';
import { ApiError, type AuthResolution, type AuthenticatedContext, type WorkerEnv } from '../types';
import {
  isSupabaseConfigured,
  supabaseRest,
  supabaseRpc,
  verifySupabaseAccessToken,
} from './supabase';

export type PermissionKey = keyof PermissionSet;

export function hasPermission(member: TeamMember, permission: PermissionKey): boolean {
  if (member.status !== 'active') return false;
  if (member.role === 'OWNER') return true;
  return Boolean(member[permission]);
}

export function requirePermission(ctx: AuthenticatedContext, permission: PermissionKey): void {
  if (!hasPermission(ctx.member, permission)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      `Your role (${ctx.member.role}) does not have permission for this action (${permission}).`
    );
  }
}

export function requireOwner(ctx: AuthenticatedContext): void {
  if (ctx.member.status !== 'active' || ctx.member.role !== 'OWNER') {
    throw new ApiError(403, 'OWNER_REQUIRED', 'Only the workspace Owner can perform this action.');
  }
}

export async function resolveAuthenticatedMember(
  request: Request,
  env: WorkerEnv
): Promise<AuthResolution> {
  if (!isSupabaseConfigured(env)) {
    return {
      kind: 'misconfigured',
      message:
        'Supabase server credentials (SUPABASE_URL, SUPABASE_SECRET_KEY) are not configured in this environment.',
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { kind: 'unauthenticated', message: 'Missing authentication bearer token.' };
  }

  const user = await verifySupabaseAccessToken(env, match[1].trim());
  if (!user) {
    return { kind: 'unauthenticated', message: 'Invalid or expired Supabase session token.' };
  }

  const verifiedEmail = user.email.trim().toLowerCase();
  const displayName =
    user.user_metadata?.full_name || user.user_metadata?.name || verifiedEmail.split('@')[0];

  // Look up existing team member by auth_user_id or email
  let member: TeamMember | null = null;
  try {
    const { data: existingByAuth } = await supabaseRest<TeamMember[]>(
      env,
      `team_members?auth_user_id=eq.${encodeURIComponent(user.id)}&limit=1`
    );
    member = existingByAuth?.[0] ?? null;

    if (!member) {
      const { data: existingByEmail } = await supabaseRest<TeamMember[]>(
        env,
        `team_members?email=eq.${encodeURIComponent(verifiedEmail)}&limit=1`
      );
      member = existingByEmail?.[0] ?? null;
    }

    // First-time Owner bootstrap: ONLY when OWNER_EMAIL matches verified Google identity & no Owner exists
    if (!member) {
      const configuredOwnerEmail = env.OWNER_EMAIL?.trim().toLowerCase();
      if (configuredOwnerEmail && configuredOwnerEmail === verifiedEmail) {
        const { data: owners } = await supabaseRest<Array<{ id: string }>>(
          env,
          'team_members?role=eq.OWNER&select=id&limit=1'
        );
        if (!owners || owners.length === 0) {
          try {
            member = await supabaseRpc<TeamMember>(env, 'bootstrap_owner', {
              p_auth_user_id: user.id,
              p_email: verifiedEmail,
              p_full_name: displayName,
            });
          } catch {
            // Concurrent bootstrap race — re-read
            const { data: retry } = await supabaseRest<TeamMember[]>(
              env,
              `team_members?email=eq.${encodeURIComponent(verifiedEmail)}&limit=1`
            );
            member = retry?.[0] ?? null;
          }
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isMissingTable =
      /PGRST205|42P01|Could not find the table|relation .* does not exist/i.test(msg);
    if (isMissingTable) {
      return {
        kind: 'misconfigured',
        message:
          'Supabase database tables are not initialized yet. Apply migrations 0001_initial_schema.sql, 0002_storage_buckets.sql, and 0003_seed_defaults.sql to project vqbmoshfwhkwbzkkxjkr.',
      };
    }
    throw err;
  }

  if (!member) {
    return {
      kind: 'unauthorized',
      email: verifiedEmail,
      message: 'This Google account is not authorized to access Namma Stores Operations Console.',
    };
  }

  if (member.status === 'suspended') {
    return {
      kind: 'suspended',
      email: verifiedEmail,
      message: 'Your access has been suspended by the workspace Owner.',
    };
  }

  // Activate invited member or refresh stale last_login_at (>15 min)
  const lastLoginMs = member.last_login_at ? Date.parse(member.last_login_at) : 0;
  const shouldRefreshLogin =
    member.status === 'invited' ||
    !member.auth_user_id ||
    !Number.isFinite(lastLoginMs) ||
    Date.now() - lastLoginMs > 15 * 60_000;

  if (shouldRefreshLogin) {
    const { data: updated } = await supabaseRest<TeamMember[]>(
      env,
      `team_members?id=eq.${encodeURIComponent(member.id)}`,
      {
        method: 'PATCH',
        prefer: 'return=representation',
        body: {
          auth_user_id: user.id,
          full_name: member.full_name || displayName,
          status: 'active',
          last_login_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      }
    );
    member = updated?.[0] ?? member;
  }

  return {
    kind: 'authenticated',
    ctx: {
      authUserId: user.id,
      email: verifiedEmail,
      member,
    },
  };
}

export async function requireAuthenticated(
  request: Request,
  env: WorkerEnv
): Promise<AuthenticatedContext> {
  const resolution = await resolveAuthenticatedMember(request, env);
  if (resolution.kind === 'authenticated') {
    return resolution.ctx;
  }
  if (resolution.kind === 'misconfigured') {
    throw new ApiError(503, 'SUPABASE_NOT_CONFIGURED', resolution.message);
  }
  if (resolution.kind === 'unauthenticated') {
    throw new ApiError(401, 'UNAUTHENTICATED', resolution.message);
  }
  if (resolution.kind === 'suspended') {
    throw new ApiError(403, 'ACCOUNT_SUSPENDED', resolution.message);
  }
  throw new ApiError(403, 'ACCESS_DENIED', resolution.message);
}
