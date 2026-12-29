// Runtime configuration for the MARCX ERP API, read from environment variables.

const env = (name, fallback = '') => {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
};

/** Google login set through environment variables: 'oauth', 'service' or '' (see credentials.js for the in-app one). */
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
  /** One-time key that lets the first visitor connect Google before the company (and its owner) exists. */
  get setupKey() {
    return env('SETUP_KEY');
  },
  get sessionSecret() {
    return env('SESSION_SECRET');
  },
  /** The address of the site for links in e-mails. On Vercel it does not come from the request, so nobody can put another one in. */
  get siteUrl() {
    return env('VERCEL_ENV') === 'production' && env('VERCEL_PROJECT_PRODUCTION_URL') ? `https://${env('VERCEL_PROJECT_PRODUCTION_URL')}` : '';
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
  /** Vercel AI Gateway ("Read with AI") and Meta's Graph API (WhatsApp); tests point them at a stand-in. */
  get aiGateway() {
    return env('AI_GATEWAY_URL', 'https://ai-gateway.vercel.sh/v1');
  },
  get graphApi() {
    return env('WHATSAPP_GRAPH_API', 'https://graph.facebook.com/v24.0');
  },
  /** Set TWO_STEP=off to disable e-mailed sign-in codes (emergency switch if mail stops working). */
  get twoStepDisabled() {
    return ['off', 'false', '0', 'no'].includes(env('TWO_STEP').toLowerCase());
  },
  get tokenUrl() {
    return env('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token');
  },
};
