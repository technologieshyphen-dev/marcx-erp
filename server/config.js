// Runtime configuration for the MARCX ERP API, read from environment variables.

const env = (name, fallback = '') => {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
};

/** Which storage backend to use: 'drive' (Google Drive), 'file' (local JSON files) or 'none'. */
export function storageMode() {
  const explicit = env('STORAGE').toLowerCase();
  if (explicit) return explicit;
  if (googleCredentialsKind()) return 'drive';
  return 'none';
}

/** 'oauth' when a refresh token is configured, 'service' for a service account, '' when neither. */
export function googleCredentialsKind() {
  if (env('GOOGLE_CLIENT_ID') && env('GOOGLE_CLIENT_SECRET') && env('GOOGLE_REFRESH_TOKEN')) return 'oauth';
  if (env('GOOGLE_SERVICE_ACCOUNT_JSON') || (env('GOOGLE_SERVICE_ACCOUNT_EMAIL') && env('GOOGLE_PRIVATE_KEY'))) return 'service';
  return '';
}

export const config = {
  get folderName() {
    return env('DRIVE_FOLDER_NAME', 'MARCX ERP Data');
  },
  /** Optional: an existing Drive folder id (must be reachable with the configured credentials). */
  get folderId() {
    return env('DRIVE_FOLDER_ID');
  },
  get dataDir() {
    return env('DATA_DIR', '.data');
  },
  get sessionSecret() {
    return env('SESSION_SECRET');
  },
  get sessionHours() {
    return Number(env('SESSION_HOURS', '12')) || 12;
  },
  get googleClientId() {
    return env('GOOGLE_CLIENT_ID');
  },
  get googleClientSecret() {
    return env('GOOGLE_CLIENT_SECRET');
  },
  get googleRefreshToken() {
    return env('GOOGLE_REFRESH_TOKEN');
  },
  get serviceAccount() {
    const raw = env('GOOGLE_SERVICE_ACCOUNT_JSON');
    if (raw) {
      const json = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
      return { email: json.client_email, key: json.private_key };
    }
    return { email: env('GOOGLE_SERVICE_ACCOUNT_EMAIL'), key: env('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n') };
  },
  /** Base URLs can be overridden in tests to point at a mock Drive server. */
  get driveApi() {
    return env('GOOGLE_DRIVE_API', 'https://www.googleapis.com/drive/v3');
  },
  get driveUpload() {
    return env('GOOGLE_DRIVE_UPLOAD', 'https://www.googleapis.com/upload/drive/v3');
  },
  get gmailApi() {
    return env('GOOGLE_GMAIL_API', 'https://gmail.googleapis.com/gmail/v1');
  },
  /** Set TWO_STEP=off to disable e-mailed sign-in codes (emergency switch if mail stops working). */
  get twoStepDisabled() {
    return ['off', 'false', '0', 'no'].includes(env('TWO_STEP').toLowerCase());
  },
  get tokenUrl() {
    return env('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token');
  },
};
