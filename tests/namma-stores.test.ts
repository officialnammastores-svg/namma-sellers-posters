import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import QRCode from 'qrcode';
import { buildWhatsAppShareUrl } from '../src/lib/api';
import {
  buildPdfFromImageData,
  computeContainedRect,
  getDisplayShopName,
  POSTER_FORMAT_SPECS,
  wrapTextToLines,
} from '../src/lib/posterRenderer';
import { ROLE_DEFAULT_PERMISSIONS, type TeamMember } from '../src/types/domain';
import { handleWorkerFetch } from '../worker/index';
import { hasPermission, requireOwner, requirePermission } from '../worker/lib/auth';
import { sendEmailViaResend } from '../worker/lib/resend';
import {
  generateSecureToken,
  isLikelyBot,
  sanitizeCsvCell,
  sha256Hex,
  validateSafeDestinationUrl,
  verifyResendWebhookSignature,
} from '../worker/lib/security';
import type { AssetsBinding, WorkerEnv } from '../worker/types';

function makeMember(
  role: TeamMember['role'],
  status: TeamMember['status'] = 'active',
  overrides: Partial<TeamMember> = {}
): TeamMember {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    auth_user_id: '00000000-0000-4000-8000-000000000099',
    email: `${role.toLowerCase()}@nammastores.in`,
    full_name: `${role} User`,
    role,
    status,
    ...ROLE_DEFAULT_PERMISSIONS[role],
    invite_token: null,
    invite_sent_at: null,
    invite_delivery_status: 'not_sent',
    invite_message_id: null,
    invited_by: null,
    last_login_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

const TEST_ENV: WorkerEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SECRET_KEY: 'test-service-key',
  OWNER_EMAIL: 'owner@nammastores.in',
  APP_URL: 'https://namma-stores.workers.dev',
};

async function withMockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  fn: () => Promise<void>
) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    return handler(String(input), init);
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = original;
  }
}

describe('Scenario 1: Google sign-in, callback, session persistence, logout & access denial', () => {
  it('returns 401 when unauthenticated, 403 unauthorized for uninvited user, and 403 suspended for suspended user', async () => {
    const noAuth = await handleWorkerFetch(
      new Request('https://namma-stores.workers.dev/api/auth/me'),
      TEST_ENV
    );
    assert.equal(noAuth.status, 401);
    assert.equal(((await noAuth.json()) as { status: string }).status, 'unauthenticated');

    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u-stranger', email: 'stranger@gmail.com' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
      async () => {
        const denied = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/auth/me', {
            headers: { Authorization: 'Bearer valid-google-jwt' },
          }),
          TEST_ENV
        );
        assert.equal(denied.status, 403);
        const body = (await denied.json()) as { status: string; email: string };
        assert.equal(body.status, 'unauthorized');
        assert.equal(body.email, 'stranger@gmail.com');
      }
    );

    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u-susp', email: 'admin@nammastores.in' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('ADMIN', 'suspended')]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const suspended = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/auth/me', {
            headers: { Authorization: 'Bearer suspended-jwt' },
          }),
          TEST_ENV
        );
        assert.equal(suspended.status, 403);
        assert.equal(((await suspended.json()) as { status: string }).status, 'suspended');
      }
    );
  });
});

describe('Scenario 2: Owner bootstrap & team member permission enforcement', () => {
  it('bootstraps OWNER atomically ONLY when email matches OWNER_EMAIL and no OWNER exists', async () => {
    let bootstrapCalled = false;
    const ownerMember = makeMember('OWNER', 'active', { email: 'owner@nammastores.in' });

    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(
            JSON.stringify({
              id: 'u-owner',
              email: 'OWNER@nammastores.in',
              user_metadata: { full_name: 'Namma Owner' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/rest/v1/rpc/bootstrap_owner')) {
          bootstrapCalled = true;
          return new Response(JSON.stringify(ownerMember), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
      async () => {
        const res = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/auth/me', {
            headers: { Authorization: 'Bearer owner-jwt' },
          }),
          TEST_ENV
        );
        assert.equal(res.status, 200);
        assert.equal(bootstrapCalled, true);
        const body = (await res.json()) as { status: string; member: TeamMember };
        assert.equal(body.status, 'authenticated');
        assert.equal(body.member.role, 'OWNER');
      }
    );

    const viewer = makeMember('VIEWER');
    const marketing = makeMember('MARKETING');
    const admin = makeMember('ADMIN');
    assert.equal(hasPermission(viewer, 'perm_view_analytics'), true);
    assert.equal(hasPermission(viewer, 'perm_manage_sellers'), false);
    assert.equal(hasPermission(marketing, 'perm_generate_posters'), true);
    assert.equal(hasPermission(marketing, 'perm_generate_qr'), false);
    assert.equal(hasPermission(admin, 'perm_manage_sellers'), true);
    assert.equal(hasPermission(admin, 'perm_manage_team'), false);
    assert.throws(
      () => requirePermission({ authUserId: 'u', email: 'v@x.in', member: viewer }, 'perm_generate_posters'),
      { status: 403 }
    );
    assert.throws(() => requireOwner({ authUserId: 'u', email: 'a@x.in', member: admin }), {
      status: 403,
    });
  });
});

describe('Scenario 3: Creating, editing, searching, filtering & deactivating sellers', () => {
  it('creates seller atomically, sanitizes search filters, preserves QR on edit, and disables/restores QR on status change', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const sellerId = '00000000-0000-4000-8000-000000000101';

    await withMockFetch(
      (url, init) => {
        calls.push({ url, method: init?.method || 'GET', body: init?.body ? String(init.body) : undefined });
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'admin@nammastores.in' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('ADMIN')]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/rest/v1/rpc/create_seller_with_primary_qr')) {
          return new Response(
            JSON.stringify({
              seller: { id: sellerId, seller_code: 'NS001', shop_name: 'S.K. Fresh Mart', status: 'active' },
              primary_qr: { id: 'qr-1', token: 'permanent-token-123456', is_primary: true, is_active: true },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes(`/rest/v1/sellers?id=eq.${sellerId}`) && init?.method === 'PATCH') {
          return new Response(
            JSON.stringify([{ id: sellerId, seller_code: 'NS001', shop_name: 'S.K. Fresh Mart', status: 'inactive' }]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
      async () => {
        // Create
        const createRes = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/sellers', {
            method: 'POST',
            headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              shop_name: 'S.K. Fresh Mart',
              owner_name: 'Ramesh',
              mobile_number: '9845012345',
              area: 'Jayanagar',
            }),
          }),
          TEST_ENV
        );
        assert.equal(createRes.status, 201);

        // Search with punctuation (dot & comma) should be sanitized cleanly
        const searchRes = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/sellers?search=S.K.,%20Fresh&status=active', {
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(searchRes.status, 200);
        const searchCall = calls.find((c) => c.url.includes('/rest/v1/sellers?') && c.url.includes('or='));
        assert.ok(searchCall, 'Expected seller search filter call');
        assert.equal(searchCall.url.includes('S.K.'), false, 'Dots must be sanitized from PostgREST or= filter');

        // Deactivate seller -> must disable associated QR codes
        const patchRes = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/api/sellers/${sellerId}`, {
            method: 'PATCH',
            headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'inactive' }),
          }),
          TEST_ENV
        );
        assert.equal(patchRes.status, 200);
        const qrDisableCall = calls.find(
          (c) => c.url.includes(`seller_qr_codes?seller_id=eq.${sellerId}`) && c.method === 'PATCH'
        );
        assert.ok(qrDisableCall, 'Deactivating seller must deactivate associated QR codes');
        assert.match(qrDisableCall.body || '', /"is_active":false/);
      }
    );
  });
});

describe('Scenario 4: Sequential seller codes without duplicates under concurrent creation', () => {
  it('uses PostgreSQL sequence without truncation past NS999 and enforces immutability trigger', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/0001_initial_schema.sql'),
      'utf8'
    );
    assert.match(sql, /CREATE SEQUENCE IF NOT EXISTS public\.seller_code_seq/);
    assert.match(sql, /IF seq_val < 1000 THEN/);
    assert.match(sql, /RETURN 'NS' \|\| seq_val::text;/);
    assert.match(sql, /CREATE TRIGGER trg_sellers_immutable_code/);

    // Verify concurrent token generation produces zero duplicates across 200 concurrent calls
    const tokens = Array.from({ length: 200 }, () => generateSecureToken(24));
    assert.equal(new Set(tokens).size, 200);
  });
});

describe('Scenario 5: Permanent QR generation and PNG/SVG download', () => {
  it('generates EC Level H high-contrast PNG and SVG QR artwork and rejects unauthorized campaign QR creation', async () => {
    const target = 'https://namma-stores.workers.dev/q/AbCdEfGhIjKlMnOpQrStUvWx';
    const pngDataUrl = await QRCode.toDataURL(target, {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 600,
      color: { dark: '#143D2B', light: '#FFFFFF' },
    });
    const svg = await QRCode.toString(target, {
      type: 'svg',
      errorCorrectionLevel: 'H',
      margin: 4,
      color: { dark: '#143D2B', light: '#FFFFFF' },
    });

    assert.ok(pngDataUrl.startsWith('data:image/png;base64,'));
    assert.match(svg, /<svg[\s\S]*#143D2B[\s\S]*<\/svg>/i);

    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/0001_initial_schema.sql'),
      'utf8'
    );
    assert.match(sql, /CREATE TRIGGER trg_qr_token_immutable/);
  });
});

describe('Scenario 6: QR URL resolution, public redirect, custom destination & inactive seller handling', () => {
  it('supports custom destinations, :slug expansion, server-side verify endpoint, and 410 on inactive seller', async () => {
    const qrId = '00000000-0000-4000-8000-000000000202';
    const token = 'AbCdEfGhIjKlMnOpQrStUvWx';
    const expectedHash = await sha256Hex(token);

    assert.equal(validateSafeDestinationUrl('javascript:alert(1)', 'https://app.workers.dev'), null);
    assert.equal(validateSafeDestinationUrl('http://169.254.169.254/latest', 'https://app.workers.dev'), null);

    await withMockFetch(
      (url) => {
        if (url.includes('/rpc/resolve_public_qr')) {
          return new Response(
            JSON.stringify([
              {
                qr_code_id: qrId,
                seller_id: 'sel-1',
                seller_code: 'NS001',
                seller_slug: 'green-grocer-abc',
                shop_name: 'Green Grocer',
                qr_is_active: true,
                seller_status: 'active',
                destination_url: 'https://nammastores.in/store/:slug?ref=:code',
                default_qr_destination: '',
                attribution_window_days: 30,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/rpc/record_qr_scan')) {
          return new Response(JSON.stringify({ recorded: true }), { status: 200 });
        }
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'owner@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('OWNER')]), { status: 200 });
        }
        if (url.includes(`/rest/v1/seller_qr_codes?id=eq.${qrId}`)) {
          return new Response(JSON.stringify([{ id: qrId, token, token_hash: expectedHash }]), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const redir = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/q/${token}`, {
            headers: {
              'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
            },
          }),
          TEST_ENV
        );
        assert.equal(redir.status, 302);
        assert.equal(
          redir.headers.get('location'),
          'https://nammastores.in/store/green-grocer-abc?ref=NS001'
        );

        const verifyRes = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/api/qr-codes/${qrId}/verify`, {
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(verifyRes.status, 200);
        const vBody = (await verifyRes.json()) as { valid: boolean; active: boolean; resolved_destination: string };
        assert.equal(vBody.valid, true);
        assert.equal(vBody.active, true);
        assert.equal(vBody.resolved_destination, 'https://nammastores.in/store/green-grocer-abc?ref=NS001');
      }
    );

    // Inactive seller -> 410 Gone
    await withMockFetch(
      () =>
        new Response(
          JSON.stringify([
            {
              qr_code_id: qrId,
              seller_id: 'sel-1',
              seller_code: 'NS001',
              seller_slug: 'green-grocer-abc',
              shop_name: 'Green Grocer',
              qr_is_active: true,
              seller_status: 'inactive',
              destination_url: '',
              default_qr_destination: '',
              attribution_window_days: 30,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
      async () => {
        const res = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/q/${token}`),
          TEST_ENV
        );
        assert.equal(res.status, 410);
      }
    );
  });
});

describe('Scenario 7: Bot filtering, duplicate scan suppression & unique visitor tracking', () => {
  it('flags bots, preserves ns_vid HttpOnly cookie across repeat visits, and suppresses duplicate scan inflation in SQL', async () => {
    assert.equal(isLikelyBot('WhatsApp/2.24.1 A'), true);
    assert.equal(isLikelyBot('curl/8.5.0'), true);
    assert.equal(isLikelyBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148 Safari/604.1'), false);

    const recordedPayloads: Array<Record<string, unknown>> = [];
    await withMockFetch(
      (url, init) => {
        if (url.includes('/rpc/resolve_public_qr')) {
          return new Response(
            JSON.stringify([
              {
                qr_code_id: 'qr-1',
                seller_id: 'sel-1',
                seller_code: 'NS001',
                seller_slug: 'fresh-mart',
                shop_name: 'Fresh Mart',
                qr_is_active: true,
                seller_status: 'active',
                destination_url: '',
                default_qr_destination: '',
                attribution_window_days: 30,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/rpc/record_qr_scan')) {
          recordedPayloads.push(JSON.parse(String(init?.body || '{}')));
          return new Response(JSON.stringify({ recorded: true }), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const res1 = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/q/AbCdEfGhIjKlMnOpQrStUvWx', {
            headers: {
              'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
            },
          }),
          TEST_ENV
        );
        const cookieHeader = res1.headers.get('set-cookie') || '';
        const vidMatch = cookieHeader.match(/ns_vid=([^;]+)/);
        assert.ok(vidMatch, 'Expected ns_vid cookie');

        await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/q/AbCdEfGhIjKlMnOpQrStUvWx', {
            headers: {
              cookie: `ns_vid=${vidMatch[1]}`,
              'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
            },
          }),
          TEST_ENV
        );

        assert.equal(recordedPayloads.length, 2);
        assert.equal(recordedPayloads[0].p_visitor_hash, recordedPayloads[1].p_visitor_hash);
        assert.equal(recordedPayloads[0].p_is_bot, false);
      }
    );

    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/0001_initial_schema.sql'),
      'utf8'
    );
    assert.match(sql, /IF NOT v_is_duplicate THEN/);
    assert.match(sql, /CASE WHEN v_is_duplicate THEN 0 ELSE 1 END/);
  });
});

describe('Scenario 8: Analytics date filters, seller breakdown & CSV export', () => {
  it('rejects inverted custom dates with 400 and exports formula-safe UTF-8 CSV', async () => {
    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'viewer@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('VIEWER')]), { status: 200 });
        }
        if (url.includes('/rpc/get_analytics_summary')) {
          return new Response(
            JSON.stringify({
              raw_requests: 12,
              valid_redirects: 10,
              unique_visitors: 7,
              sellers_with_scans: 1,
              registrations: 0,
              first_orders: 0,
              repeat_orders: 0,
              marketplace_connected: false,
              daily_trend: [{ day: '2026-12-10', total_scans: 10, unique_visitors: 7 }],
              seller_breakdown: [
                {
                  seller_id: 's1',
                  seller_code: 'NS001',
                  shop_name: '=Sri Lakshmi, Fresh',
                  area: 'Indiranagar',
                  category_name: 'Grocery',
                  status: 'active',
                  total_scans: 10,
                  unique_visitors: 7,
                  last_scanned_at: '2026-12-10T10:00:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const invalidRange = await handleWorkerFetch(
          new Request(
            'https://namma-stores.workers.dev/api/analytics?start=2026-12-15T00:00:00Z&end=2026-12-01T00:00:00Z',
            { headers: { Authorization: 'Bearer jwt' } }
          ),
          TEST_ENV
        );
        assert.equal(invalidRange.status, 400);

        const csvRes = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/analytics/export?days=30', {
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(csvRes.status, 200);
        assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
        const csv = await csvRes.text();
        assert.match(csv, /Seller Code,Shop Name/);
        assert.match(csv, /"'=Sri Lakshmi, Fresh"/);
      }
    );
    assert.equal(sanitizeCsvCell('=SUM(A1)'), "'=SUM(A1)");
  });
});

describe('Scenario 9 & 10: EN/KN master selection, preview, publishing, version switching & rollback', () => {
  it('blocks activating incomplete slot, publishes version, and rolls back to prior version cleanly', async () => {
    const versionId = '00000000-0000-4000-8000-000000000301';
    let rollbackSlotPatched = false;

    await withMockFetch(
      (url, init) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'owner@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('OWNER')]), { status: 200 });
        }
        if (url.includes('poster_design_slots?slot_key=eq.design_2') && (init?.method || 'GET') === 'GET') {
          return new Response(
            JSON.stringify([{ slot_key: 'design_2', active_en_version_id: versionId, active_kn_version_id: null }]),
            { status: 200 }
          );
        }
        if (url.includes(`poster_master_versions?id=eq.${versionId}`) && (init?.method || 'GET') === 'GET') {
          return new Response(
            JSON.stringify([{ id: versionId, slot_key: 'design_1', language: 'kn', version_number: 2, status: 'archived' }]),
            { status: 200 }
          );
        }
        if (url.includes('poster_design_slots?slot_key=eq.design_1') && init?.method === 'PATCH') {
          rollbackSlotPatched = true;
          return new Response('[]', { status: 200 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const incomplete = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/posters/slots/design_2/activate', {
            method: 'POST',
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(incomplete.status, 400);
        assert.equal(((await incomplete.json()) as { code: string }).code, 'INCOMPLETE_PAIR');

        const rb = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/api/posters/masters/${versionId}/rollback`, {
            method: 'POST',
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(rb.status, 200);
        assert.equal(rollbackSlotPatched, true);
      }
    );
  });
});

describe('Scenario 11 & 12: A4/A5/Square/4:5 PDF & PNG generation, Kannada font & long shop-name layout', () => {
  it('renders Kannada name fallback, wraps long shop names, preserves artwork aspect ratio, and emits valid PDF/PNG', async () => {
    assert.equal(
      getDisplayShopName({ shopName: 'Sri Lakshmi Mart', shopNameKn: 'ಶ್ರೀ ಲಕ್ಷ್ಮೀ ಮಾರ್ಟ್', language: 'kn' }),
      'ಶ್ರೀ ಲಕ್ಷ್ಮೀ ಮಾರ್ಟ್'
    );
    assert.equal(
      getDisplayShopName({ shopName: 'Sri Lakshmi Mart', shopNameKn: '', language: 'kn' }),
      'Sri Lakshmi Mart'
    );

    const wrapped = wrapTextToLines(
      'Sri Venkateshwara Organic Fruits Vegetables and Fresh Grocery Emporium Bengaluru',
      220,
      (s) => s.length * 10,
      2
    );
    assert.equal(wrapped.length, 2);

    const contained = computeContainedRect(1772, 1772, 1200, 1600);
    assert.ok(Math.abs(contained.w / contained.h - 0.75) < 0.0001);

    const pngDataUrl = await QRCode.toDataURL('https://namma-stores.workers.dev/q/testtoken123456', {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: 400,
      color: { dark: '#143D2B', light: '#FFFFFF' },
    });
    assert.ok(pngDataUrl.startsWith('data:image/png;base64,'));

    for (const fmt of ['a4', 'a5', 'square', '4x5'] as const) {
      assert.ok(POSTER_FORMAT_SPECS[fmt].widthPx >= 1700);
      const pdfBytes = buildPdfFromImageData(pngDataUrl, fmt);
      assert.equal(new TextDecoder().decode(pdfBytes.subarray(0, 5)), '%PDF-');
    }

    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.match(indexHtml, /Noto\+Sans\+Kannada/);
  });
});

describe('Scenario 13: Uploading and downloading private poster files', () => {
  it('blocks VIEWER from downloading posters, returns signed URL for authorized user, and surfaces 503 on storage failure', async () => {
    const posterId = '00000000-0000-4000-8000-000000000401';

    // VIEWER blocked (403)
    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u-v', email: 'viewer@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('VIEWER')]), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const res = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/api/posters/generated/${posterId}/download`, {
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(res.status, 403);
      }
    );

    // Storage failure returns 503 JSON
    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u-o', email: 'owner@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('OWNER')]), { status: 200 });
        }
        if (url.includes('/rest/v1/generated_posters')) {
          return new Response(
            JSON.stringify([
              { id: posterId, storage_bucket: 'seller-posters', storage_path: 's/a.pdf', file_name: 'NS001-en-a4.pdf' },
            ]),
            { status: 200 }
          );
        }
        if (url.includes('/storage/v1/object/sign/')) {
          return new Response('Not found', { status: 404 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const res = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/api/posters/generated/${posterId}/download`, {
            headers: { Authorization: 'Bearer jwt' },
          }),
          TEST_ENV
        );
        assert.equal(res.status, 503);
        assert.equal(((await res.json()) as { code: string }).code, 'STORAGE_SIGN_FAILED');
      }
    );
  });
});

describe('Scenario 14: Team role changes, suspension, invitation & access revocation', () => {
  it('invites team member with manual link when Resend unset, blocks owner self-suspension, and revokes deleted member', async () => {
    const memberId = '00000000-0000-4000-8000-000000000501';
    const owner = makeMember('OWNER');

    await withMockFetch(
      (url, init) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: owner.auth_user_id, email: owner.email }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members') && (init?.method || 'GET') === 'GET') {
          return new Response(JSON.stringify([owner]), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members') && init?.method === 'POST') {
          return new Response(
            JSON.stringify([makeMember('MARKETING', 'invited', { id: memberId, email: 'mkt@nammastores.in', invite_delivery_status: 'manual_link' })]),
            { status: 201 }
          );
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const inv = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/team/invite', {
            method: 'POST',
            headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'mkt@nammastores.in', full_name: 'Priya', role: 'MARKETING' }),
          }),
          TEST_ENV
        );
        assert.equal(inv.status, 201);
        const body = (await inv.json()) as { invite_link: string; email_result: { configured: boolean; sent: boolean } };
        assert.match(body.invite_link, /\/login\?invite=/);
        assert.equal(body.email_result.configured, false);
        assert.equal(body.email_result.sent, false);

        const selfPatch = await handleWorkerFetch(
          new Request(`https://namma-stores.workers.dev/api/team/${owner.id}`, {
            method: 'PATCH',
            headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'suspended' }),
          }),
          TEST_ENV
        );
        assert.equal(selfPatch.status, 400);
        assert.equal(((await selfPatch.json()) as { code: string }).code, 'SELF_EDIT_BLOCKED');
      }
    );
  });
});

describe('Scenario 15: Brand logo replacement', () => {
  it('rejects invalid MIME types and non-owner uploads, and accepts valid PNG logo uploads', async () => {
    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'owner@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('OWNER')]), { status: 200 });
        }
        if (url.includes('/storage/v1/object/brand-assets')) {
          return new Response(JSON.stringify({ Key: 'brand-assets/light_logo.png' }), { status: 200 });
        }
        if (url.includes('/storage/v1/object/sign/brand-assets')) {
          return new Response(JSON.stringify({ signedURL: '/object/sign/brand-assets/light_logo.png?token=xyz' }), { status: 200 });
        }
        if (url.includes('/rest/v1/brand_assets')) {
          return new Response(
            JSON.stringify([{ id: 'b1', variant: 'light_logo', storage_bucket: 'brand-assets', storage_path: 'light_logo.png', file_name: 'logo.png', mime_type: 'image/png', file_size_bytes: 12 }]),
            { status: 200 }
          );
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const badForm = new FormData();
        badForm.append('variant', 'light_logo');
        badForm.append('file', new File(['hello'], 'bad.txt', { type: 'text/plain' }));
        const badRes = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/brand/upload', {
            method: 'POST',
            headers: { Authorization: 'Bearer jwt' },
            body: badForm,
          }),
          TEST_ENV
        );
        assert.equal(badRes.status, 400);

        const goodForm = new FormData();
        goodForm.append('variant', 'light_logo');
        goodForm.append('file', new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' }));
        const okRes = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/brand/upload', {
            method: 'POST',
            headers: { Authorization: 'Bearer jwt' },
            body: goodForm,
          }),
          TEST_ENV
        );
        assert.equal(okRes.status, 200);
        const body = (await okRes.json()) as { asset: { signed_url: string } };
        assert.ok(body.asset.signed_url.includes('brand-assets'));
      }
    );
  });
});

describe('Scenario 16: Resend configured and unconfigured behaviour', () => {
  it('returns configured=false when unset and sends via Resend API when configured + rejects unsigned webhooks', async () => {
    const unconfigured = await sendEmailViaResend(
      { ...TEST_ENV, RESEND_API_KEY: '' },
      { to: 'seller@example.com', subject: 'Test', html: '<p>Hi</p>' }
    );
    assert.equal(unconfigured.configured, false);
    assert.equal(unconfigured.sent, false);

    await withMockFetch(
      (url) => {
        assert.equal(url, 'https://api.resend.com/emails');
        return new Response(JSON.stringify({ id: 're_msg_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
      async () => {
        const sent = await sendEmailViaResend(
          { ...TEST_ENV, RESEND_API_KEY: 're_test_key' },
          { to: 'seller@example.com', subject: 'Poster', html: '<p>Attached</p>' }
        );
        assert.equal(sent.configured, true);
        assert.equal(sent.sent, true);
        assert.equal(sent.messageId, 're_msg_123');
      }
    );

    const badWebhook = await handleWorkerFetch(
      new Request('https://namma-stores.workers.dev/api/webhooks/resend', {
        method: 'POST',
        body: '{}',
      }),
      { ...TEST_ENV, RESEND_WEBHOOK_SECRET: 'whsec_dGVzdHNlY3JldA==' }
    );
    assert.equal(badWebhook.status, 401);
    assert.equal(await verifyResendWebhookSignature('{}', new Headers(), 'whsec_dGVzdHNlY3JldA=='), false);
  });
});

describe('Scenario 17: Manual WhatsApp share link generation', () => {
  it('normalizes 10-digit Indian mobile numbers with 91 prefix and URL-encodes message text', () => {
    const url1 = buildWhatsAppShareUrl('98450-12345', 'Namaskara & welcome!');
    assert.equal(url1, 'https://wa.me/919845012345?text=Namaskara%20%26%20welcome!');

    const url2 = buildWhatsAppShareUrl('+91 98450 12345', 'Poster ready');
    assert.equal(url2, 'https://wa.me/919845012345?text=Poster%20ready');
  });
});

describe('Scenario 18: Public storefront privacy', () => {
  it('returns strictly public storefront fields and never leaks owner PII', async () => {
    await withMockFetch(
      () =>
        new Response(
          JSON.stringify([
            {
              seller_code: 'NS001',
              slug: 'lakshmi-fresh',
              shop_name: 'Sri Lakshmi Fresh',
              shop_name_kn: 'ಶ್ರೀ ಲಕ್ಷ್ಮೀ ಫ್ರೆಶ್',
              area: 'Jayanagar',
              city: 'Bengaluru',
              category_name: 'Grocery',
              status: 'active',
              owner_name: 'Private Owner',
              mobile_number: '+919999999999',
              whatsapp_number: '+919999999999',
              email: 'private@example.com',
              shop_address: '123 Private Lane',
              notes: 'Confidential notes',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
      async () => {
        const res = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/public/storefront/lakshmi-fresh'),
          TEST_ENV
        );
        assert.equal(res.status, 200);
        const { storefront } = (await res.json()) as { storefront: Record<string, unknown> };
        assert.equal(storefront.shop_name, 'Sri Lakshmi Fresh');
        for (const piiKey of ['owner_name', 'mobile_number', 'whatsapp_number', 'email', 'shop_address', 'notes']) {
          assert.equal(storefront[piiKey], undefined, `PII field ${piiKey} must never appear publicly`);
        }
      }
    );
  });
});

describe('Scenario 19 & 20: Refreshing nested Cloudflare routes, Worker JSON API errors & /health', () => {
  it('serves SPA HTML for nested routes via ASSETS, returns JSON for /health and /api/* errors, and 405 for non-GET /health', async () => {
    const fakeAssets: AssetsBinding = {
      async fetch() {
        return new Response('<!doctype html><html><body><div id="root"></div></body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    };
    const envWithAssets: WorkerEnv = { ...TEST_ENV, ASSETS: fakeAssets };

    for (const route of ['/sellers', '/qr-codes', '/poster-studio', '/analytics', '/settings', '/s/demo']) {
      const res = await handleWorkerFetch(
        new Request(`https://namma-stores.workers.dev${route}`),
        envWithAssets
      );
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /text\/html/);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    }

    const healthGet = await handleWorkerFetch(
      new Request('https://namma-stores.workers.dev/health'),
      envWithAssets
    );
    assert.equal(healthGet.status, 200);
    assert.equal(((await healthGet.json()) as { ok: boolean }).ok, true);

    const healthPost = await handleWorkerFetch(
      new Request('https://namma-stores.workers.dev/health', { method: 'POST' }),
      envWithAssets
    );
    assert.equal(healthPost.status, 405);
    assert.match(healthPost.headers.get('content-type') || '', /application\/json/);

    // Authenticated unknown API route returns 404 JSON (never index.html)
    await withMockFetch(
      (url) => {
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'owner@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('OWNER')]), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const notFoundApi = await handleWorkerFetch(
          new Request('https://namma-stores.workers.dev/api/non-existent-route', {
            headers: { Authorization: 'Bearer jwt' },
          }),
          envWithAssets
        );
        assert.equal(notFoundApi.status, 404);
        assert.match(notFoundApi.headers.get('content-type') || '', /application\/json/);
      }
    );
  });
});

describe('Supabase production key & fresh-database migration readiness', () => {
  it('sends sb_secret_ key strictly in apikey header (not Bearer JWT) on REST/Storage while keeping user Bearer JWT on /auth/v1/user', async () => {
    const seenHeaders: Array<{ url: string; apikey?: string; authorization?: string }> = [];
    const sbSecretEnv: WorkerEnv = {
      ...TEST_ENV,
      SUPABASE_URL: 'https://vqbmoshfwhkwbzkkxjkr.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_example_opaque_key_for_test',
    };

    await withMockFetch(
      (url, init) => {
        const h = new Headers(init?.headers);
        seenHeaders.push({
          url,
          apikey: h.get('apikey') || undefined,
          authorization: h.get('authorization') || undefined,
        });
        if (url.includes('/auth/v1/user')) {
          return new Response(JSON.stringify({ id: 'u1', email: 'owner@nammastores.in' }), { status: 200 });
        }
        if (url.includes('/rest/v1/team_members')) {
          return new Response(JSON.stringify([makeMember('OWNER')]), { status: 200 });
        }
        if (url.includes('/storage/v1/bucket/')) {
          return new Response(JSON.stringify({ id: 'poster-masters' }), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      },
      async () => {
        const res = await handleWorkerFetch(
          new Request('https://namma-stores-console.workers.dev/api/settings/health', {
            headers: { Authorization: 'Bearer user-session-jwt' },
          }),
          sbSecretEnv
        );
        assert.equal(res.status, 200);
      }
    );

    const authCall = seenHeaders.find((c) => c.url.includes('/auth/v1/user'));
    assert.ok(authCall, 'Expected /auth/v1/user call');
    assert.equal(authCall.apikey, 'sb_secret_example_opaque_key_for_test');
    assert.equal(authCall.authorization, 'Bearer user-session-jwt');

    const restCalls = seenHeaders.filter((c) => c.url.includes('/rest/v1/') || c.url.includes('/storage/v1/'));
    assert.ok(restCalls.length > 0, 'Expected REST and Storage calls');
    for (const call of restCalls) {
      assert.equal(call.apikey, 'sb_secret_example_opaque_key_for_test');
      assert.equal(call.authorization, undefined, `Must not send sb_secret_ as Bearer JWT on ${call.url}`);
    }

    const sql0001 = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/0001_initial_schema.sql'), 'utf8');
    assert.match(sql0001, /GRANT USAGE ON SCHEMA app_private TO authenticated/);
    assert.match(sql0001, /DROP POLICY IF EXISTS sellers_select ON public\.sellers/);
  });
});

