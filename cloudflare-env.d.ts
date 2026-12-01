declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    INVITRO_SUPPORT_API_URL?: string;
    INVITRO_SUPPORT_API_KEY?: string;
    INVITRO_SUPPORT_SITE_ORIGIN?: string;
    INVITRO_SUPPORT_LOCAL_TEST?: string;
  }
}
