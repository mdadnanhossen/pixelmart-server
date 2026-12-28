
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { admin } from "better-auth/plugins";
import { APIError } from "better-auth/api";
import { ObjectId } from "mongodb";
import { client, db } from "./mongodb.js";
import env from "./env.js";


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

  trustedOrigins: [
    ...env.CLIENT_URL.split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    env.BETTER_AUTH_URL,
  ],
});
