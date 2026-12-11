import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB per file

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.xml',
  '.musicxml',
  '.mxl',
  '.mid',
  '.midi',
  '.wav',
  '.mp3',
  '.ogg',
  '.txt',
  '.md',
  '.csv',
  '.docx',
  '.doc',
  '.brf',
  '.brl',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

const EXTENSION_MIME_FALLBACK: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.xml': 'application/xml',
  '.musicxml': 'application/vnd.recordare.musicxml+xml',
  '.mxl': 'application/vnd.recordare.musicxml',
  '.mid': 'audio/midi',
  '.midi': 'audio/midi',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.brf': 'text/plain; charset=utf-8',
  '.brl': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function getUploadBaseDir(): string {
  const configured = process.env.CMP_UPLOAD_DIR
    ? path.resolve(process.env.CMP_UPLOAD_DIR)
    : path.resolve(process.cwd(), 'data', 'uploads');
  if (!fs.existsSync(configured)) {
    fs.mkdirSync(configured, { recursive: true });
  }
  return configured;
}

export function sanitizeFileName(rawName: string): string {
  const base = path.basename(rawName || 'dosya.pdf')
    .replace(/[^a-zA-Z0-9._\-\u00C0-\u024F ]/g, '_')
    .trim();
  return base.length > 0 ? base.slice(0, 140) : 'dosya.pdf';
}

export interface StoredFileMeta {
  fileName: string;
  mimeType: string;
  fileSize: number;
  storageKey: string;
}

export function saveBase64File(input: {
  category: 'scores' | 'documents' | 'connect';
  fileName: string;
  mimeType?: string;
  contentBase64: string;
}): StoredFileMeta {
  const cleanName = sanitizeFileName(input.fileName);
  const ext = path.extname(cleanName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Desteklenmeyen dosya uzantısı: ${ext || '(uzantısız)'}`);
  }

  // Strip optional data URL prefix safely
  const rawB64 = input.contentBase64.includes(',')
    ? input.contentBase64.split(',').pop() || ''
    : input.contentBase64;
  const buffer = Buffer.from(rawB64, 'base64');

  if (buffer.length === 0) {
    throw new Error('Dosya içeriği boş olamaz.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Dosya boyutu en fazla 10 MB olabilir.');
  }

  const baseDir = getUploadBaseDir();
  const categoryDir = path.resolve(baseDir, input.category);
  if (!categoryDir.startsWith(baseDir + path.sep)) {
    throw new Error('Geçersiz depolama dizini.');
  }
  if (!fs.existsSync(categoryDir)) {
    fs.mkdirSync(categoryDir, { recursive: true });
  }

  const uniqueId = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}${ext}`;
  const storageKey = `${input.category}/${uniqueId}`;
  const targetPath = path.resolve(baseDir, storageKey);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('Geçersiz dosya yolu.');
  }

  fs.writeFileSync(targetPath, buffer);

  return {
    fileName: cleanName,
    mimeType: (input.mimeType && input.mimeType.trim()) || EXTENSION_MIME_FALLBACK[ext] || 'application/octet-stream',
    fileSize: buffer.length,
    storageKey,
  };
}

export function resolveConfinedFilePath(storageKey: string): string | null {
  if (!storageKey || storageKey.includes('..') || path.isAbsolute(storageKey)) {
    return null;
  }
  const baseDir = getUploadBaseDir();
  const resolved = path.resolve(baseDir, storageKey);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}
