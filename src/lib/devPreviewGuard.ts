declare const __NAMMA_VITE_SERVE__: boolean | undefined;

export interface DevPreviewEnvLike {
  DEV?: boolean;
  VITE_ENABLE_DEV_PREVIEW?: string;
}

/**
 * Strictly requires:
 * 1) Vite dev server (`command === 'serve'`, statically compiled to `false` on `vite build`),
 * 2) Vite development mode (`import.meta.env.DEV === true`), AND
 * 3) explicit `VITE_ENABLE_DEV_PREVIEW === 'true'`.
 *
 * It is structurally impossible to activate development preview in production builds.
 */
export function canEnableDevPreview(envOverride?: DevPreviewEnvLike): boolean {
  if (envOverride !== undefined) {
    return envOverride.DEV === true && envOverride.VITE_ENABLE_DEV_PREVIEW === 'true';
  }
  const isServeBuild = typeof __NAMMA_VITE_SERVE__ !== 'undefined' && __NAMMA_VITE_SERVE__ === true;
  if (!isServeBuild) return false;
  const isDev = Boolean(import.meta.env && import.meta.env.DEV === true);
  const flagEnabled = Boolean(import.meta.env && import.meta.env.VITE_ENABLE_DEV_PREVIEW === 'true');
  return isDev && flagEnabled;
}

let devPreviewActive = false;

export function isDevPreviewActive(envOverride?: DevPreviewEnvLike): boolean {
  return devPreviewActive && canEnableDevPreview(envOverride);
}

export function setDevPreviewActive(next: boolean, envOverride?: DevPreviewEnvLike): boolean {
  if (!next) {
    devPreviewActive = false;
    return false;
  }
  if (!canEnableDevPreview(envOverride)) {
    devPreviewActive = false;
    return false;
  }
  devPreviewActive = true;
  return true;
}
