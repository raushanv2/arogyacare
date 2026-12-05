import { env } from './env';

/**
 * Shared CORS origin validator for Express and Socket.io.
 * Permits configured origins plus Cordova WebView origins (`file://`, `null`, `capacitor://`, `http://localhost`).
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Mobile native / curl / healthcheck
  if (origin === 'null' || origin === 'file://' || origin.startsWith('file://')) {
    return true;
  }
  if (env.corsOriginList.includes('*')) return true;
  return env.corsOriginList.includes(origin);
}

export function corsOriginCallback(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
): void {
  if (isAllowedOrigin(origin)) {
    callback(null, true);
  } else {
    callback(new Error(`Origin ${origin} not allowed by CORS`));
  }
}
