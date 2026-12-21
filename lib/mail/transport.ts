import type SMTPTransport from 'nodemailer/lib/smtp-transport';

export type MailSettings = {
  MAIL_FROM?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  RESEND_API_KEY?: string;
  MAIL_OTP_SECRET?: string;
  MAIL_SERVICE_URL?: string;
  MAIL_SERVICE_TOKEN?: string;
};

type Message = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey?: string;
  attempted?: number;
  attachments?: { filename: string; content: string; contentType: string; cid?: string }[];
};

function transport(config: MailSettings) {
  const from = config.MAIL_FROM?.trim();
  if (!from) return null;
  if (config.SMTP_USER || config.SMTP_PASSWORD) {
    const user = config.SMTP_USER?.trim();
    const pass = config.SMTP_PASSWORD;
    return user && pass ? { provider: 'smtp' as const, from, auth: { user, pass } } : null;
  }
  return config.RESEND_API_KEY ? { provider: 'resend' as const, from, key: config.RESEND_API_KEY } : null;
}

function serviceUrl(config: MailSettings) {
  const raw = config.MAIL_SERVICE_URL;
  if (!raw || !config.MAIL_SERVICE_TOKEN || !/^[a-f0-9]{64}$/.test(config.MAIL_SERVICE_TOKEN)) return null;
  const url = URL.parse(raw);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  return new URL('/send', url);
}

export const mailConfigured = (config: MailSettings) => config.MAIL_SERVICE_URL
  ? serviceUrl(config) !== null : transport(config) !== null;
export const mailCodeSecret = (config: MailSettings) => config.MAIL_OTP_SECRET || config.RESEND_API_KEY;
export const registrationMailConfigured = (config: MailSettings) => Boolean(
  mailConfigured(config) && mailCodeSecret(config),
);

export class Undeliverable extends Error {}

// Only permanent recipient failures. Authentication, sender policy, outages and
// ambiguous timeouts must still be visible as operational failures.
export function recipientRejected(error: unknown) {
  const e = error as {command?: string; responseCode?: number; response?: string} | null;
  return e?.command === 'RCPT TO' && [550,551,553].includes(e.responseCode ?? 0)
    && /\b5\.1\.[1236]\b|\b5\.2\.1\b/i.test(e.response ?? '');
}

// Nodemailer's message and SMTP response can contain addresses or message content.
// Retain only recognized error codes, protocol stages and the numeric SMTP status.
export function smtpDiagnostic(error: unknown) {
  const failure = error as { code?: string; command?: string; responseCode?: number } | null;
  const reasons = {
    ETIMEDOUT: 'smtp_timeout',
    ECONNECTION: 'smtp_connection',
    ECONNREFUSED: 'smtp_connection',
    ECONNRESET: 'smtp_connection',
    ESOCKET: 'smtp_connection',
    EDNS: 'smtp_dns',
    ENOTFOUND: 'smtp_dns',
    EAI_AGAIN: 'smtp_dns',
    ETLS: 'smtp_tls',
    EAUTH: 'smtp_auth',
    EENVELOPE: 'smtp_envelope',
    EMESSAGE: 'smtp_message',
  } as const;
  const code = failure?.code;
  const command = failure?.command;
  const smtpStatus = failure?.responseCode;
  return {
    reason: code && Object.hasOwn(reasons, code) ? reasons[code as keyof typeof reasons] : 'smtp_unknown',
    ...(command && ['CONN', 'EHLO', 'HELO', 'STARTTLS', 'AUTH', 'AUTH PLAIN', 'AUTH LOGIN',
      'MAIL FROM', 'RCPT TO', 'DATA'].includes(command) ? { command } : {}),
    ...(typeof smtpStatus === 'number' && Number.isInteger(smtpStatus) &&
      smtpStatus >= 400 && smtpStatus < 600 ? { smtpStatus } : {}),
  };
}

export async function sendMail(config: MailSettings, { idempotencyKey, attempted, attachments, ...message }: Message) {
  if (config.MAIL_SERVICE_URL) {
    const url = serviceUrl(config);
    if (!url) throw new Error('Mail service configuration is unavailable');
    const response = await fetch(url, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${config.MAIL_SERVICE_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...message, idempotencyKey, attempted, attachments }),
    });
    if (response.status === 422 && response.headers.get('x-invitro-delivery') === 'undelivered') {
      throw new Undeliverable();
    }
    if (response.status !== 204) throw new Error('Mail service did not accept the message');
    return;
  }
  const selected = transport(config);
  if (!selected) throw new Error('Mail is not configured');
  if (selected.provider === 'smtp') {
    const { default: nodemailer } = await import('nodemailer');
    const { createConnection } = await import('node:net');
    const host = 'smtp.go2.unisender.ru';
    const port = 587;
    const connectionTimeout = 5000;
    const options: SMTPTransport.Options = {
      host, port, secure: false, requireTLS: true,
      tls: { servername: host, minVersion: 'TLSv1.2' },
      auth: selected.auth,
      connectionTimeout, greetingTimeout: 5000, socketTimeout: 10000,
      disableFileAccess: true, disableUrlAccess: true,
      getSocket(_options, callback) {
        // Use the runtime's TCP resolver. Nodemailer still negotiates and verifies STARTTLS.
        const connection = createConnection({ host, port });
        const timer = setTimeout(() => {
          connection.destroy(Object.assign(new Error('SMTP connection timed out'), { code: 'ETIMEDOUT' }));
        }, connectionTimeout);
        const onError = (error: Error) => {
          clearTimeout(timer);
          callback(error, {});
        };
        connection.once('error', onError);
        connection.once('connect', () => {
          clearTimeout(timer);
          connection.removeListener('error', onError);
          callback(null, { connection });
        });
      },
    };
    const client = nodemailer.createTransport(options);
    try {
      const result = await client.sendMail({
        ...message, from: selected.from,
        headers: { 'X-UNISENDER-GO': JSON.stringify({
          global_language:'ru', track_links:0, track_read:0,
          ...(attempted && idempotencyKey ? {global_metadata:{invitro_attempt:idempotencyKey+'@'+attempted}} : {}),
        }) },
        messageId: idempotencyKey ? `<${idempotencyKey}@invitrotv.ru>` : undefined,
        attachments: attachments?.map(attachment => ({ ...attachment, encoding: 'base64' })),
      });
      if (!result.accepted.length || result.rejected.length) throw new Error('Mail recipient rejected');
      return;
    } catch (error) {
      const { reason, ...diagnostic } = smtpDiagnostic(error);
      console.warn(JSON.stringify({
        event: 'mail_delivery_failed',
        stage: 'smtp',
        reason,
        kind: idempotencyKey?.startsWith('postcard-') ? 'postcard'
          : idempotencyKey?.startsWith('ticket-') ? 'ticket' : 'otp',
        ...diagnostic,
      }));
      if (recipientRejected(error)) throw new Undeliverable();
      throw error;
    } finally {
      client.close();
    }
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${selected.key}`, 'Content-Type': 'application/json',
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      ...message, from: selected.from, to: [message.to],
      attachments: attachments?.map(({ filename, content, cid, contentType }) => ({
        filename, content, ...(cid && { content_id: cid, content_type: contentType }),
      })),
    }),
  });
  if (!response.ok) throw new Error('Mail was not accepted');
}
