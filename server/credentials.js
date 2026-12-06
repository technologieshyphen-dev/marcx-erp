// Resolves the Google login the server uses: environment variables first, then the in-app connection (vault).
import { config, googleCredentialsKind } from './config.js';
import { readVault } from './vault.js';

/** @returns {Promise<null | {kind:'oauth', source, clientId, clientSecret, refreshToken, email?} | {kind:'service', source, email, key}>} */
export async function googleCreds() {
  const envKind = googleCredentialsKind();
  if (envKind === 'oauth') {
    return { kind: 'oauth', source: 'env', clientId: config.googleClientId, clientSecret: config.googleClientSecret, refreshToken: config.googleRefreshToken };
  }
  if (envKind === 'service') return { kind: 'service', source: 'env', ...config.serviceAccount };
  const v = (await readVault())?.active;
  if (v?.clientId && v?.clientSecret && v?.refreshToken) return { kind: 'oauth', source: 'app', ...v };
  return null;
}

/** 'drive' | 'file' | 'none' – STORAGE wins; otherwise Drive when any Google login is available. */
export async function resolveStorageMode() {
  const explicit = (process.env.STORAGE || '').toLowerCase();
  if (explicit) return explicit;
  return (await googleCreds()) ? 'drive' : 'none';
}
