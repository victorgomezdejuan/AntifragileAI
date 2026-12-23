/**
 * Double of the proxy seen from the app (Jest only): `/v1/token` issues `fakeToken(1)`,
 * `fakeToken(2)`... and any other route answers with `content`. No network.
 */
import type { ClientFetch } from '../client';

export const TOKEN_ENDPOINT = 'https://proxy.example.test/v1/token';

/** A token with the issued shape (its signature is fictitious). */
export const fakeToken = (n: number): string => `p1_${n.toString(16).padStart(104, '0')}`;

type Response = Awaited<ReturnType<ClientFetch>>;
type FetchMock = jest.Mock<Promise<Response>, Parameters<ClientFetch>>;

export const reply = (status: number, body: unknown): Response => ({
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

export interface FakeProxyFetch {
  /** `fetch` that serves both kinds of request. */
  readonly fetchFn: ClientFetch;
  /** Token requests only. */
  readonly token: FetchMock;
  /** Requests with content only. */
  readonly content: FetchMock;
  /** Token sent in the nth request with content. */
  bearer(call: number): string;
}

export function createFakeProxyFetch(
  answer: (...args: Parameters<ClientFetch>) => Promise<Response>,
  issue: (n: number) => Promise<Response> = async (n) => reply(200, { token: fakeToken(n) }),
): FakeProxyFetch {
  const token: FetchMock = jest.fn((..._args) => issue(token.mock.calls.length));
  const content: FetchMock = jest.fn(answer);
  return {
    fetchFn: (url, init) => (url === TOKEN_ENDPOINT ? token(url, init) : content(url, init)),
    token,
    content,
    bearer: (call) => content.mock.calls[call][1].headers.authorization.replace('Bearer ', ''),
  };
}
