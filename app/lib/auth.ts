import { betterAuth } from "better-auth"
import { dash } from "@better-auth/infra"

import { pool } from "./db.ts"
import { escapeHtml, mailButton, mailLayout, sendMail } from "./mail.ts"

// Development falls back to a throwaway secret so the server still boots without env vars.
// Production must set BETTER_AUTH_SECRET: signing sessions with a published default would let anyone forge one.
const secret = process.env.BETTER_AUTH_SECRET
if (!secret && process.env.NODE_ENV === "production") {
  throw new Error("BETTER_AUTH_SECRET must be set when NODE_ENV=production")
}

export const auth = betterAuth({
  appName: "Controller",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: secret ?? "dev-only-insecure-secret-do-not-use-in-prod",
  database: pool,
  advanced: {
    ipAddress: {
      // Same trust order as clientIp() in net.ts: Cloudflare's header wins,
      // then true-client-ip, then the proxy-appended X-Forwarded-For chain.
      ipAddressHeaders: ["cf-connecting-ip", "true-client-ip", "x-forwarded-for"],
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: "Reset your Controller password",
        html: mailLayout({
          heading: "Reset your password",
          bodyHtml: `<p style="margin:0 0 6px;font-size:15px;color:#333;">Hi ${escapeHtml(user.name || "there")},</p>
            <p style="margin:0 0 4px;font-size:15px;color:#333;">We got a request to reset the password on your Controller account. The link works once and expires in 1 hour.</p>
            ${mailButton(url, "Reset password")}
            <p style="margin:14px 0 0;font-size:13px;color:#777;">Button not working? Paste this into your browser:<br><a href="${escapeHtml(url)}" style="color:#2f6fed;word-break:break-all;">${escapeHtml(url)}</a></p>`,
          footer: "If you didn't request a reset, ignore this email — your password stays the same.",
        }),
      })
    },
    resetPasswordTokenExpiresIn: 3600,
  },
  emailVerification: {
    // Verification is triggered after plan selection (see controller), not at signup.
    sendOnSignUp: false,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: "Verify your Controller email",
        html: mailLayout({
          heading: "Verify your email",
          bodyHtml: `<p style="margin:0 0 6px;font-size:15px;color:#333;">Hi ${escapeHtml(user.name || "there")},</p>
            <p style="margin:0 0 4px;font-size:15px;color:#333;">Confirm this address to unlock your Controller Console — agents that research, build and deliver.</p>
            ${mailButton(url, "Verify email")}
            <p style="margin:14px 0 0;font-size:13px;color:#777;">Button not working? Paste this into your browser:<br><a href="${escapeHtml(url)}" style="color:#2f6fed;word-break:break-all;">${escapeHtml(url)}</a></p>`,
          footer: "If you didn't create a Controller account, ignore this email.",
        }),
      })
    },
  },
  user: {
    // Email changes go through the normal verification flow: the link is emailed to the NEW
    // address (emailVerification.sendVerificationEmail) and the change only applies once it is
    // clicked — a hijacked session can't move the account to an inbox it can't read.
    changeEmail: { enabled: true },
    additionalFields: {
      plan: {
        type: "string",
        required: false,
        input: false,
      },
      trialUsed: {
        type: "boolean",
        required: false,
        input: false,
        defaultValue: false,
      },
      trialEndsAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
  },
  plugins: [
    // Better Auth Infrastructure: hosted analytics/dashboard. No-op until
    // BETTER_AUTH_API_KEY is set (key comes from the infra dashboard).
    dash({ apiKey: process.env.BETTER_AUTH_API_KEY }),
  ],
})

// Re-exported for the controller: after a plan is chosen we email a
// verification link; better-auth's send-verification endpoint does the work.
export async function sendVerificationForUser(email: string, callbackURL: string) {
  try {
    await auth.api.sendVerificationEmail({
      body: { email, callbackURL },
    })
  } catch (error) {
    console.error("[auth] sendVerificationEmail failed:", error)
  }
}
