import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthorizeUrl,
  challengeFor,
  createVerifier,
  exchangeCode,
  SCOPES,
} from "./pkce";

describe("challengeFor", () => {
  it("matches the RFC 7636 appendix B test vector", async () => {
    const challenge = await challengeFor(
      "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    );
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("createVerifier", () => {
  it("is 43 to 128 unreserved characters, as RFC 7636 requires", () => {
    expect(createVerifier()).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
  });
});

describe("buildAuthorizeUrl", () => {
  it("requests an authorization code with an S256 challenge", () => {
    const url = new URL(
      buildAuthorizeUrl(
        "client-1",
        "http://127.0.0.1:5173/callback",
        "challenge-1",
        "state-1",
      ),
    );
    expect(url.origin + url.pathname).toBe(
      "https://accounts.spotify.com/authorize",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client-1",
      response_type: "code",
      redirect_uri: "http://127.0.0.1:5173/callback",
      code_challenge_method: "S256",
      code_challenge: "challenge-1",
      scope: SCOPES,
      state: "state-1",
    });
  });
});

describe("exchangeCode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(status: number, body: unknown) {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status })),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("posts the code and verifier and returns the access token", async () => {
    const fetchMock = stubFetch(200, { access_token: "token-1" });
    const result = await exchangeCode(
      "client-1",
      "http://127.0.0.1:5173/callback",
      "code-1",
      "verifier-1",
    );
    expect(result).toEqual({ ok: true, value: "token-1" });
    const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init[1].body).toBeInstanceOf(URLSearchParams);
    expect(Object.fromEntries(init[1].body as URLSearchParams)).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      redirect_uri: "http://127.0.0.1:5173/callback",
      client_id: "client-1",
      code_verifier: "verifier-1",
    });
  });

  it("reports an HTTP failure", async () => {
    stubFetch(400, { error: "invalid_grant" });
    expect(await exchangeCode("c", "r", "x", "v")).toEqual({
      ok: false,
      error: "Token exchange failed (HTTP 400)",
    });
  });

  it("reports a response without an access token", async () => {
    stubFetch(200, {});
    expect(await exchangeCode("c", "r", "x", "v")).toEqual({
      ok: false,
      error: "Token response had no access_token",
    });
  });
});
