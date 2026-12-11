// Memory-only token fallback for strict third-party iframe previews where cookies may be constrained.
// Session tokens are NEVER stored in localStorage or sessionStorage (P0 security hardening).
let inMemoryToken: string | null = null;

// Short-lived memory-only GET cache & in-flight deduplication for snappy tab switching.
// Automatically invalidated on any mutation (POST/PUT/PATCH/DELETE) or auth token change.
const GET_CACHE_TTL_MS = 5000;
const getCache = new Map<string, { expiresAt: number; data: unknown }>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function invalidateApiCache() {
  getCache.clear();
  inFlightGets.clear();
}

function isCacheableGetPath(path: string): boolean {
  if (
    path.startsWith('/auth/') ||
    path.startsWith('/ai/') ||
    path.startsWith('/health') ||
    path.includes('/export') ||
    path.includes('/download')
  ) {
    return false;
  }
  return true;
}

export function getStoredToken(): string | null {
  return inMemoryToken;
}

export function setStoredToken(token: string | null) {
  inMemoryToken = token;
  invalidateApiCache();
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    skipCache?: boolean;
  } = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const token = getStoredToken();
  const canCache = method === 'GET' && !options.skipCache && isCacheableGetPath(path);
  const cacheKey = canCache ? `${token ? 'tok' : 'cookie'}:${path}` : '';

  if (canCache) {
    const cached = getCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existing = inFlightGets.get(cacheKey);
    if (existing) {
      return (await existing) as T;
    }
  } else if (method !== 'GET') {
    invalidateApiCache();
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const reqPromise = (async () => {
    const res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'include',
      body:
        options.body !== undefined
          ? typeof options.body === 'string'
            ? options.body
            : JSON.stringify(options.body)
          : undefined,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `İstek başarısız oldu (${res.status}).`);
    }
    if (canCache) {
      getCache.set(cacheKey, { expiresAt: Date.now() + GET_CACHE_TTL_MS, data });
    }
    return data as T;
  })();

  if (canCache) {
    inFlightGets.set(cacheKey, reqPromise);
    try {
      return await reqPromise;
    } finally {
      inFlightGets.delete(cacheKey);
    }
  }

  return await reqPromise;
}

export const apiFetch = apiRequest;

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
};

export async function readFileAsBase64(file: File): Promise<{
  fileName: string;
  mimeType: string;
  contentBase64: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',').pop() || '' : result;
      resolve({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: base64,
      });
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export async function downloadAuthenticatedFile(apiPath: string, fallbackFileName: string): Promise<void> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api${apiPath}`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Dosya indirilemedi (${res.status}).`);
  }

  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const fileName = match ? decodeURIComponent(match[1]) : fallbackFileName;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatIstanbulDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  const normalized = iso.length === 10 ? `${iso}T12:00:00+03:00` : iso;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
