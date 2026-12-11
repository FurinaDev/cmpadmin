import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { dbClient, writeAuditLogAsync } from '../db.ts';
import { isValidEmail } from '../security.ts';

export interface HostingerMailAttachmentMeta {
  partId: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface HostingerMailConfigStatus {
  imapConfigured: boolean;
  smtpConfigured: boolean;
  apiTokenPresent: boolean;
  defaultMailbox: string;
  imapHost: string;
  smtpHost: string;
  configuredAccounts: string[];
}

interface MailboxAccountCredential {
  email: string;
  user: string;
  pass: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

function parseAccountMap(): MailboxAccountCredential[] {
  const defaultImapHost = (process.env.MAIL_IMAP_HOST || '').trim();
  const defaultImapPort = Number(process.env.MAIL_IMAP_PORT || 993);
  const defaultSmtpHost = (process.env.MAIL_SMTP_HOST || '').trim();
  const defaultSmtpPort = Number(process.env.MAIL_SMTP_PORT || 465);
  const defaultUser = (process.env.MAIL_USER || '').trim();
  const defaultPass = process.env.MAIL_PASS || '';

  const list: MailboxAccountCredential[] = [];
  if (defaultUser && defaultPass) {
    list.push({
      email: defaultUser.toLowerCase(),
      user: defaultUser,
      pass: defaultPass,
      imapHost: defaultImapHost,
      imapPort: defaultImapPort,
      smtpHost: defaultSmtpHost,
      smtpPort: defaultSmtpPort,
    });
  }

  const rawJson = (process.env.MAIL_ACCOUNTS_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.email && item?.pass) {
            list.push({
              email: String(item.email).trim().toLowerCase(),
              user: String(item.user || item.email).trim(),
              pass: String(item.pass),
              imapHost: String(item.imapHost || defaultImapHost).trim(),
              imapPort: Number(item.imapPort || defaultImapPort),
              smtpHost: String(item.smtpHost || defaultSmtpHost).trim(),
              smtpPort: Number(item.smtpPort || defaultSmtpPort),
            });
          }
        }
      } else if (parsed && typeof parsed === 'object') {
        for (const [emailKey, item] of Object.entries(parsed as Record<string, any>)) {
          if (item?.pass) {
            list.push({
              email: String(emailKey).trim().toLowerCase(),
              user: String(item.user || emailKey).trim(),
              pass: String(item.pass),
              imapHost: String(item.imapHost || defaultImapHost).trim(),
              imapPort: Number(item.imapPort || defaultImapPort),
              smtpHost: String(item.smtpHost || defaultSmtpHost).trim(),
              smtpPort: Number(item.smtpPort || defaultSmtpPort),
            });
          }
        }
      }
    } catch {
      // Ignore malformed env JSON gracefully
    }
  }

  return list;
}

export function getHostingerMailConfigStatus(): HostingerMailConfigStatus {
  const imapHost = (process.env.MAIL_IMAP_HOST || '').trim();
  const smtpHost = (process.env.MAIL_SMTP_HOST || '').trim();
  const accounts = parseAccountMap();
  const hasCreds = accounts.length > 0;
  return {
    imapConfigured: Boolean(imapHost && hasCreds),
    smtpConfigured: Boolean(smtpHost && hasCreds),
    apiTokenPresent: Boolean((process.env.HOSTINGER_MAIL_API_TOKEN || '').trim()),
    defaultMailbox: accounts[0]?.email || '',
    imapHost,
    smtpHost,
    configuredAccounts: accounts.map((a) => a.email),
  };
}

export function resolveMailboxCredentials(mailboxEmail?: string): MailboxAccountCredential | null {
  const accounts = parseAccountMap();
  if (accounts.length === 0) return null;
  if (!mailboxEmail) return accounts[0];
  const target = mailboxEmail.trim().toLowerCase();
  return accounts.find((a) => a.email === target) || accounts[0];
}

function extractBodyStructureAttachments(node: any, out: HostingerMailAttachmentMeta[] = []): HostingerMailAttachmentMeta[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node.childNodes)) {
    for (const child of node.childNodes) {
      extractBodyStructureAttachments(child, out);
    }
  }
  const disp = String(node.disposition || '').toLowerCase();
  const filename =
    node.dispositionParameters?.filename ||
    node.parameters?.name ||
    '';
  if ((disp === 'attachment' || filename) && node.part) {
    out.push({
      partId: String(node.part),
      filename: String(filename || `ek-${node.part}`),
      mimeType: `${node.type || 'application'}/${node.subtype || 'octet-stream'}`.toLowerCase(),
      size: Number(node.size || 0),
    });
  }
  return out;
}

function stripSimpleHtml(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function syncHostingerInbox(params: {
  actor: { id: number; fullName: string };
  unitId: number | null;
  mailboxEmail: string;
  limit?: number;
}): Promise<{ ok: boolean; syncedCount: number; skippedCount: number; unconfigured?: boolean; error?: string }> {
  const creds = resolveMailboxCredentials(params.mailboxEmail);
  if (!creds || !creds.imapHost) {
    return {
      ok: false,
      syncedCount: 0,
      skippedCount: 0,
      unconfigured: true,
      error:
        'Hostinger IMAP sunucu bilgileri (.env içinde MAIL_IMAP_HOST, MAIL_USER, MAIL_PASS) tanımlanmadığı için gerçek posta senkronizasyonu yapılamıyor.',
    };
  }

  const client = new ImapFlow({
    host: creds.imapHost,
    port: creds.imapPort || 993,
    secure: (creds.imapPort || 993) === 993,
    auth: {
      user: creds.user,
      pass: creds.pass,
    },
    logger: false,
  });

  let syncedCount = 0;
  let skippedCount = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const status = await client.status('INBOX', { messages: true });
      const total = Number(
        status && typeof status === 'object' && 'messages' in status ? status.messages : 0,
      );
      if (total > 0) {
        const take = Math.min(params.limit || 25, total);
        const startSeq = Math.max(1, total - take + 1);
        for await (const msg of client.fetch(`${startSeq}:*`, {
          uid: true,
          envelope: true,
          bodyStructure: true,
          source: true,
        })) {
          const uidStr = String(msg.uid);
          const messageId = String(msg.envelope?.messageId || '').slice(0, 240);
          const existing = await dbClient.get<{ id: number }>(
            `SELECT id FROM mail_messages
             WHERE mailbox_email = ? AND (imap_uid = ? OR (? != '' AND message_id = ?))
             LIMIT 1`,
            [creds.email, uidStr, messageId, messageId],
          );
          if (existing) {
            skippedCount++;
            continue;
          }

          const fromObj = msg.envelope?.from?.[0];
          const fromAddress = fromObj?.address || fromObj?.name || 'bilinmeyen@gonderici';
          const toObj = msg.envelope?.to?.[0];
          const toAddress = toObj?.address || creds.email;
          const subject = String(msg.envelope?.subject || '(Konusuz)').slice(0, 300);
          const inReplyTo = String(msg.envelope?.inReplyTo || '').slice(0, 240);
          const attachments = extractBodyStructureAttachments(msg.bodyStructure);

          let bodyText = '';
          if (msg.source) {
            const rawStr = msg.source.toString('utf8');
            const splitIdx = rawStr.search(/\r?\n\r?\n/);
            const rawBody = splitIdx >= 0 ? rawStr.slice(splitIdx + 2) : rawStr;
            bodyText = stripSimpleHtml(rawBody).slice(0, 12000);
          }

          await dbClient.run(
            `INSERT INTO mail_messages
             (mailbox_email, unit_id, direction, folder, from_address, to_address, subject, body_text, labels_json, approval_status, imap_uid, message_id, in_reply_to, attachments_json, created_by)
             VALUES (?, ?, 'inbound', 'inbox', ?, ?, ?, ?, '[]', 'not_required', ?, ?, ?, ?, ?)`,
            [
              creds.email,
              params.unitId,
              fromAddress,
              toAddress,
              subject,
              bodyText,
              uidStr,
              messageId,
              inReplyTo,
              JSON.stringify(attachments),
              params.actor.id,
            ],
          );
          syncedCount++;
        }
      }
    } finally {
      lock.release();
    }
    await client.logout();
    await writeAuditLogAsync(params.actor, 'mail_imap_synced', 'mail_mailbox', creds.email, {
      syncedCount,
      skippedCount,
      unitId: params.unitId,
    });
    return { ok: true, syncedCount, skippedCount };
  } catch (err: any) {
    try {
      await client.logout();
    } catch {
      // ignore close errors
    }
    return {
      ok: false,
      syncedCount,
      skippedCount,
      error: err?.message || 'Hostinger IMAP sunucusuna bağlanılamadı.',
    };
  }
}

export async function fetchHostingerAttachment(params: {
  mailboxEmail: string;
  imapUid: string;
  partId: string;
}): Promise<{ ok: boolean; filename?: string; contentType?: string; buffer?: Buffer; unconfigured?: boolean; error?: string }> {
  const creds = resolveMailboxCredentials(params.mailboxEmail);
  if (!creds || !creds.imapHost) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Hostinger IMAP yapılandırılmadığı için ek indirilemiyor.',
    };
  }

  const client = new ImapFlow({
    host: creds.imapHost,
    port: creds.imapPort || 993,
    secure: (creds.imapPort || 993) === 993,
    auth: { user: creds.user, pass: creds.pass },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const dl = await client.download(params.imapUid, params.partId, { uid: true });
      if (!dl?.content) {
        return { ok: false, error: 'E-posta ek içeriği alınamadı.' };
      }
      const chunks: Buffer[] = [];
      for await (const chunk of dl.content) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);
      return {
        ok: true,
        filename: dl.meta?.filename || `ek-${params.partId}`,
        contentType: dl.meta?.contentType || 'application/octet-stream',
        buffer,
      };
    } finally {
      lock.release();
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'E-posta eki indirilemedi.' };
  } finally {
    try {
      await client.logout();
    } catch {
      // ignore
    }
  }
}

export async function sendHostingerMail(params: {
  mailboxEmail: string;
  fromAddress: string;
  toAddress: string;
  subject: string;
  bodyText: string;
  inReplyTo?: string;
}): Promise<{ ok: boolean; messageId?: string; unconfigured?: boolean; error?: string }> {
  if (!isValidEmail(params.toAddress)) {
    return { ok: false, error: 'Geçerli bir alıcı e-posta adresi belirtilmelidir.' };
  }
  const creds = resolveMailboxCredentials(params.mailboxEmail || params.fromAddress);
  if (!creds || !creds.smtpHost) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Hostinger SMTP yapılandırılmamış (.env: MAIL_SMTP_HOST, MAIL_USER, MAIL_PASS).',
    };
  }

  const transporter = nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort || 465,
    secure: (creds.smtpPort || 465) === 465,
    auth: {
      user: creds.user,
      pass: creds.pass,
    },
  });

  try {
    const info = await transporter.sendMail({
      from: params.fromAddress || creds.email,
      to: params.toAddress,
      subject: params.subject,
      text: params.bodyText,
      inReplyTo: params.inReplyTo || undefined,
    });
    return { ok: true, messageId: info.messageId || '' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'SMTP gönderimi başarısız oldu.' };
  }
}
