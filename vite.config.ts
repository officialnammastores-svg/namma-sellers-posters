import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import dotenv from 'dotenv';
import fs from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

dotenv.config();

function localWorkerBridgePlugin(): Plugin {
  return {
    name: 'namma-stores-local-worker-bridge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const urlPath = (req.url || '').split('?')[0];
        const isWorkerRoute =
          urlPath === '/health' ||
          urlPath === '/api' ||
          urlPath.startsWith('/api/') ||
          urlPath.startsWith('/q/');

        if (!isWorkerRoute) {
          next();
          return;
        }

        try {
          const mod = await server.ssrLoadModule('/worker/index.ts');
          const forwardedHost = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim();
          const host = forwardedHost || req.headers.host || 'localhost:3000';
          const forwardedProto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim();
          const proto = forwardedProto || 'http';
          const requestOrigin = `${proto}://${host}`;
          const fullUrl = `${requestOrigin}${req.url || '/'}`;

          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (Array.isArray(v)) {
              for (const item of v) headers.append(k, item);
            } else if (typeof v === 'string') {
              headers.set(k, v);
            }
          }

          let body: Buffer | undefined;
          if (req.method && !['GET', 'HEAD'].includes(req.method.toUpperCase())) {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            body = Buffer.concat(chunks);
          }

          const webRequest = new Request(fullUrl, {
            method: req.method || 'GET',
            headers,
            body: body ? new Uint8Array(body) : undefined,
          });

          const envAppUrl = process.env.APP_URL?.trim() || '';
          const envPointsToLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(envAppUrl);
          const incomingIsLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
          const effectiveAppUrl =
            !envAppUrl || (envPointsToLocalhost && !incomingIsLocalhost) ? requestOrigin : envAppUrl;

          const workerEnv = {
            SUPABASE_URL: process.env.SUPABASE_URL,
            SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
            OWNER_EMAIL: process.env.OWNER_EMAIL,
            APP_URL: effectiveAppUrl,
            RESEND_API_KEY: process.env.RESEND_API_KEY,
            RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
            RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL,
          };

          const webResponse: Response = await mod.handleWorkerFetch(webRequest, workerEnv);
          res.statusCode = webResponse.status;
          webResponse.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const outBuf = Buffer.from(await webResponse.arrayBuffer());
          res.end(outBuf);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Local Worker bridge error',
            })
          );
        }
      });
    },
  };
}

export default defineConfig(({ command }) => {
  return {
    define: {
      __NAMMA_VITE_SERVE__: JSON.stringify(command === 'serve'),
    },
    plugins: [
      react(),
      tailwindcss(),
      localWorkerBridgePlugin(),
      // Copies src/assets into dist/ so root-relative URLs still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
