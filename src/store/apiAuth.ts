// Bearer token for studios served on the LAN with INKFRAME_TOKEN set on the
// server. Stored locally after first entry (or a ?token= URL visit) and attached
// to every mutating request; harmless when the server runs without auth.
const TOKEN_KEY = 'inkframe-token';

export const getApiToken = (): string => localStorage.getItem(TOKEN_KEY) ?? '';

export const setApiToken = (token: string): void => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
};

export const authHeaders = (extra?: Record<string, string>): Record<string, string> => {
  const token = getApiToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
};
