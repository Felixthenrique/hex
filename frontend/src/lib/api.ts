export const ownerTokenKey = 'hex.owner.session';

export const ownerToken = () => {
  try {
    return sessionStorage.getItem(ownerTokenKey);
  } catch {
    return null;
  }
};

export const clearOwnerToken = () => {
  try {
    sessionStorage.removeItem(ownerTokenKey);
  } catch {
    /* unavailable storage */
  }
};

export async function api<T>(
  path: string,
  options: RequestInit = {},
  candidate?: string,
): Promise<T> {
  const privateRequest = path !== '/status';
  const token = privateRequest ? (candidate ?? ownerToken()) : null;
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  headers.set('X-Hex-Client', 'local');
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch('/api' + path, { ...options, headers, cache: 'no-store' });
  if (!response.ok) {
    if (privateRequest && response.status === 401) {
      if (candidate === undefined && ownerToken() === token) {
        clearOwnerToken();
        window.dispatchEvent(new Event('hex:unauthorized'));
      }
      throw new Error('Credencial inválida ou ausente.');
    }
    let message = 'Não foi possível carregar os dados.';
    try {
      const payload = await response.json();
      message = payload.message || message;
    } catch {}
    throw new Error(message);
  }
  return response.json();
}
