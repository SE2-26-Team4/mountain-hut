import { afterEach, expect, it, vi } from "vitest";

import SessionAPI from "../../src/API/session-api.js";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["logout", undefined, "/sessions/current", "DELETE", undefined, undefined],
  [
    "changePassword",
    {
      currentPassword: "old password",
      newPassword: "new password",
      confirmPassword: "new password",
    },
    "/sessions/current/password",
    "PUT",
    { user: { id: 11 } },
    { id: 11 },
  ],
  [
    "requestPasswordReset",
    "anna@example.com",
    "/password-reset-requests",
    "POST",
    { message: "Check your inbox." },
    "Check your inbox.",
  ],
  [
    "checkPasswordResetLink",
    "sample-token",
    "/password-reset-checks",
    "POST",
    undefined,
    undefined,
  ],
  [
    "registerHiker",
    {
      fullName: "Anna Rossi",
      email: "anna@example.com",
      phone: "+393331234567",
      password: "new password",
      confirmPassword: "new password",
    },
    "/hikers",
    "POST",
    { id: 11 },
    { id: 11 },
  ],
])(
  "sends the expected request for %s",
  async (action, input, path, method, response, result) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        response === undefined
          ? new Response(null, { status: 204 })
          : Response.json(response),
      );
    vi.stubGlobal("fetch", fetchMock);

    expect(await SessionAPI[action](input)).toEqual(result);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, options] = fetchMock.mock.calls[0];
    expect(url.endsWith(path)).toBe(true);
    expect(options.method).toBe(method);
    expect(options.credentials).toBe("include");

    const expectedBody =
      {
        requestPasswordReset: { email: input },
        checkPasswordResetLink: { token: input },
      }[action] ?? input;

    expect(options.body).toBe(
      expectedBody === undefined ? undefined : JSON.stringify(expectedBody),
    );
  },
);
