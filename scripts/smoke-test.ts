import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleWorkerFetch } from '../worker/index';
import type { AssetsBinding, WorkerEnv } from '../worker/types';

interface HealthPayload {
  ok?: boolean;
  service?: string;
  runtime?: string;
  supabase_configured?: boolean;
  owner_email_configured?: boolean;
  app_url_configured?: boolean;
  resend_configured?: boolean;
  resend_webhook_configured?: boolean;
}

async function runLiveSmoke(baseUrl: string): Promise<void> {
  const origin = baseUrl.replace(/\/$/, '');
  const accessToken = process.env.SMOKE_ACCESS_TOKEN?.trim() || '';
  const qrToken = process.env.SMOKE_QR_TOKEN?.trim() || '';

  console.log(`Running production smoke test against ${origin}...`);

  // 1. /health returns 200 JSON with expected Worker status flags
  const health = await fetch(`${origin}/health`);
  assert.equal(health.status, 200, 'Expected /health to return 200');
  assert.ok(
    (health.headers.get('content-type') || '').includes('application/json'),
    '/health did not return application/json'
  );
  const healthJson = (await health.json()) as HealthPayload;
  assert.equal(healthJson.ok, true, 'Expected /health ok=true');
  assert.equal(healthJson.service, 'namma-stores-console');
  assert.equal(healthJson.runtime, 'cloudflare-worker');
  console.log(
    `  [OK] /health -> supabase=${healthJson.supabase_configured}, owner=${healthJson.owner_email_configured}, app_url=${healthJson.app_url_configured}, resend=${healthJson.resend_configured}`
  );

  // 2. Missing API routes return strict 404 JSON (never index.html)
  for (const missingPath of ['/api', '/api/__smoke_non_existent']) {
    const res = await fetch(`${origin}${missingPath}`);
    assert.equal(res.status, 404, `Expected ${missingPath} to return 404, got ${res.status}`);
    assert.ok(
      (res.headers.get('content-type') || '').includes('application/json'),
      `Missing API route ${missingPath} returned non-JSON content-type`
    );
  }
  console.log('  [OK] Missing API routes return strict 404 JSON');

  // 3. Protected API route blocks unauthenticated requests with 401 JSON
  const unauthSellers = await fetch(`${origin}/api/sellers`);
  assert.ok(
    [401, 503].includes(unauthSellers.status),
    `Expected /api/sellers without token to return 401/503, got ${unauthSellers.status}`
  );
  assert.ok((unauthSellers.headers.get('content-type') || '').includes('application/json'));
  console.log(`  [OK] Unauthenticated /api/sellers rejected (${unauthSellers.status} JSON)`);

  // 4. Public brand API returns 200 JSON
  const brandRes = await fetch(`${origin}/api/public/brand`);
  assert.equal(brandRes.status, 200, 'Expected /api/public/brand to return 200');
  assert.ok((brandRes.headers.get('content-type') || '').includes('application/json'));
  console.log('  [OK] /api/public/brand returns 200 JSON');

  // 5. Invalid QR token returns 404 HTML
  const badQrRes = await fetch(`${origin}/q/invalid`, { redirect: 'manual' });
  assert.equal(badQrRes.status, 404, 'Expected invalid /q token to return 404');
  assert.ok((badQrRes.headers.get('content-type') || '').includes('text/html'));
  console.log('  [OK] /q/invalid returns 404 HTML');

  // Optional live QR token redirect verification
  if (qrToken) {
    const liveQr = await fetch(`${origin}/q/${encodeURIComponent(qrToken)}`, { redirect: 'manual' });
    assert.equal(liveQr.status, 302, `Expected /q/${qrToken} to return 302, got ${liveQr.status}`);
    assert.ok(liveQr.headers.get('location'), 'Expected Location header on 302 QR redirect');
    assert.ok((liveQr.headers.get('set-cookie') || '').includes('ns_vid='), 'Expected ns_vid cookie');
    console.log(`  [OK] Live QR redirect -> 302 ${liveQr.headers.get('location')}`);
  }

  // 6. Login, OAuth callback, and nested SPA routes return 200 HTML (no 404 on refresh)
  for (const route of [
    '/',
    '/login',
    '/auth/callback',
    '/sellers',
    '/qr-codes',
    '/poster-studio',
    '/analytics',
    '/settings',
    '/s/demo-store',
  ]) {
    const res = await fetch(`${origin}${route}`);
    assert.equal(res.status, 200, `Expected ${route} to return 200`);
    const ct = res.headers.get('content-type') || '';
    assert.ok(ct.includes('text/html'), `Expected HTML for SPA route ${route}, got ${ct}`);
  }
  console.log('  [OK] Login & nested SPA routes serve 200 HTML');

  // Optional authenticated API verification (pass SMOKE_ACCESS_TOKEN from a logged-in browser session)
  if (accessToken) {
    const authHeaders = { Authorization: `Bearer ${accessToken}` };

    const meRes = await fetch(`${origin}/api/auth/me`, { headers: authHeaders });
    assert.equal(meRes.status, 200, `Expected /api/auth/me 200, got ${meRes.status}`);
    console.log('  [OK] Authenticated /api/auth/me returned 200');

    const overviewRes = await fetch(`${origin}/api/overview`, { headers: authHeaders });
    assert.equal(overviewRes.status, 200, `Expected /api/overview 200, got ${overviewRes.status}`);
    console.log('  [OK] Authenticated /api/overview returned 200');

    const sellersRes = await fetch(`${origin}/api/sellers`, { headers: authHeaders });
    assert.equal(sellersRes.status, 200, `Expected /api/sellers 200, got ${sellersRes.status}`);
    console.log('  [OK] Authenticated /api/sellers returned 200');

    const slotsRes = await fetch(`${origin}/api/posters/slots`, { headers: authHeaders });
    assert.equal(slotsRes.status, 200, `Expected /api/posters/slots 200, got ${slotsRes.status}`);
    console.log('  [OK] Authenticated /api/posters/slots returned 200');

    const sysHealthRes = await fetch(`${origin}/api/settings/health`, { headers: authHeaders });
    assert.equal(sysHealthRes.status, 200, `Expected /api/settings/health 200, got ${sysHealthRes.status}`);
    const sysHealth = (await sysHealthRes.json()) as {
      health?: {
        database_reachable?: boolean;
        storage_buckets?: { poster_masters?: boolean; brand_assets?: boolean; seller_posters?: boolean };
        resend_configured?: boolean;
      };
    };
    assert.equal(sysHealth.health?.database_reachable, true, 'Expected Supabase PostgreSQL reachable');
    assert.equal(sysHealth.health?.storage_buckets?.poster_masters, true, 'Missing poster-masters bucket');
    assert.equal(sysHealth.health?.storage_buckets?.brand_assets, true, 'Missing brand-assets bucket');
    assert.equal(sysHealth.health?.storage_buckets?.seller_posters, true, 'Missing seller-posters bucket');
    console.log(
      `  [OK] System health verified (DB reachable, 3 storage buckets OK, resend=${sysHealth.health?.resend_configured})`
    );
  } else {
    console.log(
      '  [INFO] Set SMOKE_ACCESS_TOKEN and SMOKE_QR_TOKEN to also verify authenticated APIs, Storage buckets, and live QR redirects.'
    );
  }

  console.log('Live smoke test passed.');
}

async function runLocalBuildSmoke(): Promise<void> {
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  assert.ok(
    fs.existsSync(indexHtmlPath),
    'dist/index.html missing — run "npm run build" before "npm run smoke"'
  );
  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  assert.match(indexHtml, /Namma Stores/, 'dist/index.html missing Namma Stores title');

  const headersFile = path.join(distDir, '_headers');
  assert.ok(fs.existsSync(headersFile), 'dist/_headers missing from static assets output');

  // Verify no real server secret tokens or key prefixes were bundled into client assets
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    const secretValues = [
      process.env.SUPABASE_SECRET_KEY?.trim(),
      process.env.RESEND_API_KEY?.trim(),
      process.env.RESEND_WEBHOOK_SECRET?.trim(),
    ].filter((v): v is string => Boolean(v && v.length >= 8));

    for (const file of fs.readdirSync(assetsDir)) {
      if (file.endsWith('.js')) {
        const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
        assert.ok(
          !/\bsb_secret_[A-Za-z0-9_-]{16,}\b/.test(content) && !/\bre_[A-Za-z0-9]{24,}\b/.test(content),
          `Server secret key prefix leaked into frontend bundle ${file}`
        );
        for (const secretVal of secretValues) {
          assert.ok(
            !content.includes(secretVal),
            `Configured server secret value leaked into frontend bundle ${file}`
          );
        }
        assert.ok(
          !content.includes('rcxyqobpmsnjutmtzvmf') && !content.includes('klyycufrnmdjihvpexcv'),
          `Legacy Supabase project reference found in frontend bundle ${file}`
        );
        assert.ok(
          !content.includes('DEV:!0'),
          `Frontend production bundle ${file} was compiled with DEV=true; production preview guard requires DEV=false`
        );
      }
    }
  }

  // Simulate Cloudflare Workers Static Assets binding with SPA fallback
  const localAssets: AssetsBinding = {
    async fetch(req: Request): Promise<Response> {
      const p = new URL(req.url).pathname;
      const candidate = path.resolve(distDir, `.${p}`);
      if (candidate.startsWith(distDir + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return new Response(fs.readFileSync(candidate), {
          status: 200,
          headers: { 'Content-Type': p.endsWith('.js') ? 'application/javascript' : 'application/octet-stream' },
        });
      }
      return new Response(indexHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };

  const env: WorkerEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    OWNER_EMAIL: process.env.OWNER_EMAIL,
    APP_URL: process.env.APP_URL || 'https://namma-stores-console.workers.dev',
    ASSETS: localAssets,
  };

  // 1. /health
  const health = await handleWorkerFetch(new Request('https://namma-stores-console.workers.dev/health'), env);
  assert.equal(health.status, 200);
  const healthBody = (await health.json()) as HealthPayload;
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.service, 'namma-stores-console');
  assert.equal(healthBody.runtime, 'cloudflare-worker');

  // 2. Non-GET /health returns 405 JSON
  const healthPost = await handleWorkerFetch(
    new Request('https://namma-stores-console.workers.dev/health', { method: 'POST' }),
    env
  );
  assert.equal(healthPost.status, 405);
  assert.ok((healthPost.headers.get('content-type') || '').includes('application/json'));

  // 3. Missing API routes return strict 404 JSON (never index.html)
  for (const missingPath of ['/api', '/api/non-existent-route']) {
    const notFoundRes = await handleWorkerFetch(
      new Request(`https://namma-stores-console.workers.dev${missingPath}`),
      env
    );
    assert.equal(notFoundRes.status, 404, `Expected 404 for ${missingPath}`);
    assert.ok((notFoundRes.headers.get('content-type') || '').includes('application/json'));
  }

  // 4. Protected API route returns 401/503 JSON (never index.html)
  const apiRes = await handleWorkerFetch(
    new Request('https://namma-stores-console.workers.dev/api/sellers'),
    env
  );
  assert.ok([401, 503].includes(apiRes.status));
  assert.ok((apiRes.headers.get('content-type') || '').includes('application/json'));

  // 5. Invalid QR token returns 404 HTML
  const badQr = await handleWorkerFetch(
    new Request('https://namma-stores-console.workers.dev/q/bad'),
    env
  );
  assert.equal(badQr.status, 404);
  assert.ok((badQr.headers.get('content-type') || '').includes('text/html'));

  // 6. Public brand endpoint returns JSON cleanly even without Supabase env
  const brandRes = await handleWorkerFetch(
    new Request('https://namma-stores-console.workers.dev/api/public/brand'),
    env
  );
  assert.equal(brandRes.status, 200);
  const brandJson = (await brandRes.json()) as { brand_name: string };
  assert.equal(brandJson.brand_name, 'Namma Stores');

  // 7. Nested SPA routes resolve to built dist/index.html with security headers
  for (const route of [
    '/',
    '/login',
    '/auth/callback',
    '/sellers',
    '/qr-codes',
    '/poster-studio',
    '/analytics',
    '/settings',
    '/s/demo-store',
  ]) {
    const res = await handleWorkerFetch(
      new Request(`https://namma-stores-console.workers.dev${route}`),
      env
    );
    assert.equal(res.status, 200, `Expected 200 for ${route}`);
    assert.ok((res.headers.get('content-type') || '').includes('text/html'));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  }

  console.log('Local build & Worker smoke test passed (dist/ + _headers + secret leak check + 7 Worker & SPA checks).');
}

async function main() {
  const targetUrl = process.argv[2] || process.env.SMOKE_URL;
  if (targetUrl) {
    await runLiveSmoke(targetUrl);
  } else {
    await runLocalBuildSmoke();
  }
}

main().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
