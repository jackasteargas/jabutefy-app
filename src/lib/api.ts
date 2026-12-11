import { useAppStore } from '../store/useAppStore';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { tokenOverride?: string } = {}
): Promise<T> {
  const token = options.tokenOverride ?? useAppStore.getState().token;
  const headers = new Headers(options.headers);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const text = await res.text();
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(parsed?.error || `Request failed (${res.status})`, res.status);
  }
  return parsed as T;
}

export function uploadMediaWithProgress(
  file: File,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<{ id: number; kind: 'image' | 'video' | 'file'; url: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }
    const token = useAppStore.getState().token;
    const xhr = new XMLHttpRequest();
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      xhr.abort();
      cleanup();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    xhr.open('POST', '/api/media/upload');
    xhr.timeout = 300_000;
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status === 413) {
        reject(new Error('File is too large. Please keep uploads under 150MB.'));
        return;
      }
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status || 'server error'})`));
      }
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error('Upload timed out. Check your connection and try a smaller file.'));
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error('Network error during upload'));
    };
    xhr.onabort = () => {
      cleanup();
    };
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}
