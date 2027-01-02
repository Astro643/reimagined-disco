// Plan tiers. "trial" grants everything for TRIAL_DAYS then expires — the
// sweeper (expireTrials) nulls plan, and trialUsed keeps the trial card
// grayed out so it can only ever be claimed once per account.

export const TRIAL_DAYS = 30

export interface TierUser {
  plan?: string | null
  trialEndsAt?: string | Date | null
  trialUsed?: boolean | null
}

// The plan that is actually in force right now. An expired trial behaves as
// "no plan" even before the hourly sweeper nulls it in the database.
export function effectivePlan(user: TierUser | null | undefined): string | null {
  const plan = user?.plan ?? null
  if (plan !== "trial") return plan
  const ends = user?.trialEndsAt ? new Date(user.trialEndsAt) : null
  if (ends && ends.getTime() < Date.now()) return null
  return plan
}

export function canClaimTrial(user: TierUser | null | undefined) {
  return !user?.trialUsed
}

export type PlanKind = "free" | "trial"

// The plan that limits a user right now, or null when no plan limits apply to them.
export function planKind(user: TierUser | null | undefined): PlanKind | null {
  const plan = effectivePlan(user)
  return plan === "free" || plan === "trial" ? plan : null
}

export function intFromEnv(name: string, fallback: number) {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}
