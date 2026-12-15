// Transactional email via Maileroo (https://maileroo.com). Env: MAILEROO_API_KEY
// (a sending key from Domains → Sending Keys or an Application), MAILEROO_FROM
// ("Name <addr@domain>" — the domain MUST be verified in Maileroo). Both are
// REQUIRED: the server refuses to start without them (assertMailConfigured,
// called from server.ts), so email verification is always enforced.

const API = "https://smtp.maileroo.com/api/v2/emails"

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string)
}

// Branded shell for transactional mail: inline styles only (email clients strip <style>), a
// recognizable header, one clear button, and a footer that says why the person got the email —
// the details spam filters look for that a bare "click here" paragraph lacks.
export function mailLayout(opts: { heading: string; bodyHtml: string; footer?: string }) {
  const footer =
    opts.footer ??
    "If you didn't request this, you can ignore this email — nothing happens without the link."
  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:520px;margin:0 auto;padding:32px 16px;">
    <div style="font-size:20px;font-weight:bold;color:#111;padding:0 4px 20px;">Controller</div>
    <div style="background:#ffffff;border:1px solid #e4e4e0;border-radius:10px;padding:28px 24px;">
      <h1 style="margin:0 0 14px;font-size:19px;color:#111;">${opts.heading}</h1>
      ${opts.bodyHtml}
    </div>
    <p style="margin:18px 4px 0;font-size:12px;line-height:1.5;color:#8a8a85;">
      ${escapeHtml(footer)}<br>Controller · you're receiving this because you have a Controller account.
    </p>
  </div>
</body></html>`
}

// Bulletproof button: table-based so Outlook doesn't eat it; the URL is escaped for the href.
export function mailButton(url: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;"><tr>
    <td style="background:#111;border-radius:8px;">
      <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a>
    </td></tr></table>`
}

export function mailConfigured() {
  return Boolean(process.env.MAILEROO_API_KEY?.trim() && process.env.MAILEROO_FROM?.trim())
}

// Called once at startup: crash early rather than run with verification and password reset silently broken.
export function assertMailConfigured() {
  const missing = ["MAILEROO_API_KEY", "MAILEROO_FROM"].filter((name) => !process.env[name]?.trim())
  if (missing.length) {
    throw new Error(`${missing.join(" and ")} must be set: Controller sends verification and password-reset email through Maileroo and will not start without it.`)
  }
}

export interface MailResult {
  ok: boolean
  /** Why the send failed, safe to show the person who asked for the email. */
  reason?: string
}

// The reason the most recent sendMail call failed (or null). Read right after triggering a
// send — verification, password reset — so the page can say why nothing arrived instead of
// silently claiming it was sent.
let lastMailFailure: { reason: string; at: number } | null = null

export function recentMailFailure(maxAgeMs = 60_000): string | null {
  return lastMailFailure && Date.now() - lastMailFailure.at < maxAgeMs ? lastMailFailure.reason : null
}

function fail(reason: string): MailResult {
  lastMailFailure = { reason, at: Date.now() }
  return { ok: false, reason }
}

// Accepts "Name <addr@host>" or a bare "addr@host".
function parseFrom(value: string): { address: string; display_name?: string } {
  const m = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/)
  if (m) {
    const name = m[1].replace(/^"|"$/g, "").trim()
    return { address: m[2].trim(), ...(name ? { display_name: name } : {}) }
  }
  return { address: value.trim() }
}

export async function sendMail(opts: { to: string; subject: string; html: string; text?: string }): Promise<MailResult> {
  const key = process.env.MAILEROO_API_KEY?.trim()
  const from = process.env.MAILEROO_FROM?.trim()
  if (!key || !from) {
    console.warn(`[mail] MAILEROO_API_KEY/MAILEROO_FROM not set — skipping "${opts.subject}" to ${opts.to}`)
    return fail("The mail service is not configured on the server.")
  }
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "X-Api-Key": key,
      },
      body: JSON.stringify({
        from: parseFrom(from),
        to: { address: opts.to },
        subject: opts.subject,
        html: opts.html,
        plain: opts.text ?? opts.html.replace(/<[^>]+>/g, ""),
      }),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => "")
      console.error(`[mail] maileroo ${res.status}: ${detail}`)
      // Maileroo errors are JSON like {"message":"..."} — surface its message when there is one.
      let reason = `The mail service rejected the email (HTTP ${res.status}).`
      try {
        const message = (JSON.parse(detail) as { message?: unknown })?.message
        if (typeof message === "string" && message.trim()) reason += ` ${message.trim().slice(0, 200)}`
      } catch {}
      return fail(reason)
    }
    lastMailFailure = null
    return { ok: true }
  } catch (error) {
    console.error("[mail] send failed:", error)
    return fail("The mail service could not be reached.")
  }
}
