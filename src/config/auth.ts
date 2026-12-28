
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { admin } from "better-auth/plugins";
import { APIError } from "better-auth/api";
import { ObjectId } from "mongodb";
import { client, db } from "./mongodb.js";
import env from "./env.js";
import { parseOrigins } from "../utils/origins.js";

// cookie support for deployments where the frontend and this
// backend sit on DIFFERENT sites. `vercel.app` is on the Public Suffix
// List, so https://<client>.vercel.app and https://<server>.vercel.app
// are cross-site: browsers omit SameSite=Lax cookies from credentialed
// cross-site fetches and get-session would always return null even with
// correct CORS headers. SameSite=None is only valid together with the
// Secure attribute, which Better Auth enables for https baseURLs — so it
// is applied only when BETTER_AUTH_URL is https. Local http development
// (localhost:3000 -> localhost:5000, same-site) keeps the default
// SameSite=Lax behaviour completely unchanged.
const advanced =
  env.BETTER_AUTH_URL.startsWith("https://")
    ? { defaultCookieAttributes: { sameSite: "none" as const } }
    : {};


export const auth = betterAuth({
  appName: "PixelMart",

  baseURL: env.BETTER_AUTH_URL,

  secret: env.BETTER_AUTH_SECRET,

  database: mongodbAdapter(db, {
    client,
  }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
  },

  // Google OAuth. Both credentials come from the backend .env only — the
  // client secret never reaches the browser bundle.
  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
  },

  // A Google account whose email matches an existing local account is linked
  // to that account instead of creating a duplicate user. Local accounts are
  // created with `emailVerified: false` (requireEmailVerification is off), so
  // `requireLocalEmailVerified` must be false and Google must be trusted,
  // otherwise the sign-in would be rejected with "account not linked".
  // Existing users keep their own role and status: linking only adds an
  // account row, it never rewrites the user.
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
      requireLocalEmailVerified: false,
    },
  },

  user: {
    additionalFields: {
      status: {
        type: "string",
        required: false,
        defaultValue: "active",
        input: false,
      },
    },
  },

  // Blocked accounts must never receive a session, whichever sign-in method
  // they use (email/password or Google). New Google users hit this hook too
  // and are created with the defaults above: role "Buyer" (admin plugin) and
  // status "active" (additionalFields defaultValue). Existing sessions are
  // still rejected by the `authenticate` middleware.
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          if (!session.userId) return;

          let status: unknown;
          try {
            const user = await db.collection("user").findOne(
              { _id: new ObjectId(session.userId) },
              { projection: { status: 1 } }
            );
            status = user?.status;
          } catch {
            // Not an ObjectId-shaped id or a failed lookup: never block the
            // sign-in here — the auth middleware still enforces `status`.
            return;
          }

          if (status === "blocked") {
            throw APIError.from("FORBIDDEN", {
              code: "ACCOUNT_BLOCKED",
              message: "Your account has been blocked.",
            });
          }
        },
      },
    },
  },

  plugins: [
    admin({
      defaultRole: "Buyer",
      adminRoles: ["Admin"],
    }),
  ],

  advanced,

  // Browser origins allowed to talk to the auth endpoints (Better Auth
  // rejects state-changing requests from anything else with 403
  // INVALID_ORIGIN). Built from the SAME canonical origin list as the CORS
  // middleware in app.ts — shared parseOrigins() guarantees the two layers
  // can never disagree — and BETTER_AUTH_URL's own origin is trusted too.
  trustedOrigins: parseOrigins(env.CLIENT_URL, env.BETTER_AUTH_URL),
});
