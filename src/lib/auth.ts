import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { ac, roles } from "@shared/roles";

/** Sign-in, sign-up, sessions, workspaces, members and invitations (served by the Worker at /api/auth). */
export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [organizationClient({ ac, roles })],
});

export type Provider = "microsoft" | "google";

/** Which sign-in options this deployment offers. */
export function useAuthConfig() {
  return useQuery({
    queryKey: ["auth-config"],
    queryFn: () => api.get<{ signup: "open" | "invite"; firstAccount: boolean; providers: Provider[]; email: boolean; turnstileSiteKey: string | null; demo?: boolean }>("/auth-config"),
    staleTime: Infinity,
  });
}

/** Better Auth returns { data, error }; turn an error into a thrown Error with a readable message. */
export async function must<T>(p: Promise<{ data: T | null; error: { message?: string; code?: string; status?: number } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) {
    const e = new Error(friendly(error)) as Error & { code?: string; status?: number };
    e.code = error.code;
    e.status = error.status;
    throw e;
  }
  return data as T;
}

function friendly(error: { message?: string; code?: string }) {
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match.";
    case "EMAIL_NOT_VERIFIED":
      return "Please confirm your email first. We've sent you a link.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "There's already an account with that email. Sign in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Use at least 10 characters for your password.";
    default:
      return error.message || "Something went wrong. Please try again.";
  }
}

export const SOCIAL_LABEL: Record<Provider, string> = { microsoft: "Microsoft", google: "Google" };

/** Make a URL-safe workspace slug that's very unlikely to clash. */
export function slugFor(name: string) {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "workspace"}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Only allow in-app redirects after sign-in. */
export function safeNext(next: string | null | undefined, fallback = "/") {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}
