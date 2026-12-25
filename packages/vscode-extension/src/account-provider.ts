import type { T4vnUserSession } from "@vibecode/studio-ui";
import * as vscode from "vscode";
import type { T4vnVscodeAuth } from "./auth.ts";

const PROVIDER_ID = "t4vn";
const SCOPES = ["openid", "profile", "email"] as const;

/** A person with an emerald tick. The app crops it to a circle, so the tick stays inside that circle. */
const SIGNED_IN_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none">
  <g stroke="#9d9da6" stroke-width="1.5">
    <circle cx="11" cy="11" r="8.6"/>
    <circle cx="11" cy="8.6" r="2.9"/>
    <path d="M5.4 17.4C5.4 14.6 7.6 13.6 11 13.6C14.4 13.6 16.6 14.6 16.6 17.4"/>
  </g>
  <circle cx="16.6" cy="16.6" r="5" fill="#1d7d4f"/>
  <path d="M14.3 16.8L16 18.4L19 15.2" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/** `icon` is not in the stable API types yet. Editors that do not know it ignore it. */
interface AccountWithIcon extends vscode.AuthenticationSessionAccountInformation {
  readonly icon: vscode.Uri;
}

export function toAuthenticationSession(session: T4vnUserSession): vscode.AuthenticationSession {
  const account: AccountWithIcon = {
    id: session.sub,
    label: session.email || session.name || session.sub,
    icon: vscode.Uri.parse(`data:image/svg+xml;base64,${Buffer.from(SIGNED_IN_ICON).toString("base64")}`),
  };
  // Any extension may ask for this session, so it never carries the T4VN token.
  return { id: session.sub, accessToken: "", account, scopes: SCOPES };
}

/** Puts the T4VN account in the editor's own Accounts menu, with sign-in and sign-out. */
export function registerAccountProvider(auth: T4vnVscodeAuth): vscode.Disposable {
  const changes = new vscode.EventEmitter<vscode.AuthenticationProviderAuthenticationSessionsChangeEvent>();
  const current = () => {
    const session = auth.getSession();
    return session ? toAuthenticationSession(session) : null;
  };

  // Asking without creating a session is what adds "Sign in with T4VN" to the menu.
  const offerSignIn = () =>
    vscode.authentication.getSession(PROVIDER_ID, SCOPES, { createIfNone: false }).then(undefined, () => undefined);

  let known = current();
  const provider: vscode.AuthenticationProvider = {
    onDidChangeSessions: changes.event,
    getSessions: async () => {
      const session = current();
      return session ? [session] : [];
    },
    createSession: async () => toAuthenticationSession(await auth.login()),
    removeSession: async () => auth.logout(),
  };

  const parts = [
    changes,
    vscode.authentication.registerAuthenticationProvider(PROVIDER_ID, "T4VN", provider),
    auth.onDidChangeSession(() => {
      const removed = known;
      known = current();
      changes.fire({ added: known ? [known] : [], removed: removed ? [removed] : [], changed: [] });
      if (!known) void offerSignIn();
    }),
  ];
  void offerSignIn();
  return { dispose: () => parts.forEach((part) => part.dispose()) };
}
