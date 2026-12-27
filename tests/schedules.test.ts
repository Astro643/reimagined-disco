import * as assert from "remix/assert"
import { describe, it } from "remix/test"

import { describeSchedule, looksLikeSchedule, nextRunAt, parseSchedule } from "../app/lib/schedules.ts"

describe("parseSchedule", () => {
  it("parses a daily schedule with a clock time", () => {
    const r = parseSchedule("every day at 9am post the morning standup")
    assert.equal(r?.spec.kind, "daily")
    assert.equal(r?.spec.runAt, "09:00")
    assert.equal(r?.prompt, "post the morning standup")
  })

  it("parses daily with 24h time and strips the clause from the end", () => {
    const r = parseSchedule("check the logs every day at 17:30")
    assert.equal(r?.spec.runAt, "17:30")
    assert.equal(r?.prompt, "check the logs")
  })

  it("parses weekly on a named day", () => {
    const r = parseSchedule("every friday at 5pm send the weekly recap")
    assert.equal(r?.spec.kind, "weekly")
    assert.equal(r?.spec.weekday, 5)
    assert.equal(r?.spec.runAt, "17:00")
    assert.equal(r?.prompt, "send the weekly recap")
  })

  it("defaults the time when only a cadence is given", () => {
    const r = parseSchedule("daily: water the plants")
    assert.equal(r?.spec.runAt, "09:00")
    assert.equal(r?.prompt, "water the plants")
  })

  it("uses the daypart default for morning/evening", () => {
    assert.equal(parseSchedule("every evening post the digest")?.spec.runAt, "18:00")
    assert.equal(parseSchedule("every morning check backups")?.spec.runAt, "09:00")
  })

  it("returns null for ordinary tasks and questions", () => {
    assert.equal(parseSchedule("list the channels in my server"), null)
    assert.equal(parseSchedule("should I post this every day?"), null)
    assert.equal(parseSchedule("every day"), null)
    assert.equal(parseSchedule("create a channel called everyday"), null)
  })

  it("parses interval cadences", () => {
    const two = parseSchedule("every 2 hours check the deploy status")
    assert.equal(two?.spec.kind, "interval")
    assert.equal(two?.spec.intervalMinutes, 120)
    assert.equal(two?.prompt, "check the deploy status")

    assert.equal(parseSchedule("hourly ping the health endpoint")?.spec.intervalMinutes, 60)
    assert.equal(parseSchedule("every 30 minutes sync the files")?.spec.intervalMinutes, 30)
    assert.equal(parseSchedule("every half hour check the queue")?.spec.intervalMinutes, 30)
    assert.equal(parseSchedule("every other hour rotate the logs")?.spec.intervalMinutes, 120)
    assert.equal(parseSchedule("every 3 days run the backup")?.spec.intervalMinutes, 4320)
  })

  it("rejects intervals outside the bounds", () => {
    assert.equal(parseSchedule("every 2 minutes check this")?.spec.kind === "interval" ? "bad" : "ok", "ok")
    assert.equal(parseSchedule("every 30 days do the thing"), null)
  })

  it("parses weekday cadences", () => {
    const r = parseSchedule("every weekday at 9am post the standup")
    assert.equal(r?.spec.kind, "weekdays")
    assert.equal(r?.spec.runAt, "09:00")
    assert.equal(r?.prompt, "post the standup")

    assert.equal(parseSchedule("weekdays at 17:30 send the digest")?.spec.kind, "weekdays")
    assert.equal(parseSchedule("on weekdays check the inbox")?.spec.runAt, "09:00")
  })
})

describe("looksLikeSchedule", () => {
  it("flags attempted cadences the parser rejects", () => {
    assert.equal(looksLikeSchedule("every weekday morning send updates"), true)
    assert.equal(looksLikeSchedule("monthly on the 1st bill the client"), true)
    assert.equal(looksLikeSchedule("every 2 weeks water the plants"), true)
  })

  it("ignores ordinary prompts", () => {
    assert.equal(looksLikeSchedule("list the channels in my server"), false)
    assert.equal(looksLikeSchedule("should I post this every day?"), false)
    assert.equal(looksLikeSchedule("how often should I water the plants"), false)
    assert.equal(looksLikeSchedule("tell me about every day"), false)
  })
})

describe("nextRunAt", () => {
  const spec = { kind: "daily" as const, runAt: "09:00" }

  it("fires later the same day when the time is still ahead", () => {
    // 2026-01-10 08:00 UTC
    const from = new Date("2026-01-10T08:00:00Z")
    const next = nextRunAt(spec, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-10T09:00:00.000Z")
  })

  it("rolls to tomorrow once the time has passed", () => {
    const from = new Date("2026-01-10T10:00:00Z")
    const next = nextRunAt(spec, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-11T09:00:00.000Z")
  })

  it("respects the schedule's timezone", () => {
    // 13:30 UTC = 08:30 in New York (EST, UTC-5): 09:00 NY is still ahead.
    const from = new Date("2026-01-10T13:30:00Z")
    const next = nextRunAt(spec, "America/New_York", from)
    assert.equal(next.toISOString(), "2026-01-10T14:00:00.000Z")
  })

  it("weekly lands on the named weekday", () => {
    // 2026-01-07 is a Wednesday.
    const from = new Date("2026-01-07T12:00:00Z")
    const next = nextRunAt({ kind: "weekly", runAt: "09:00", weekday: 5 }, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-09T09:00:00.000Z") // Friday
  })

  it("weekly skips today when the time already passed", () => {
    // Friday 2026-01-09 10:00 UTC, schedule Friday 09:00 → next Friday.
    const from = new Date("2026-01-09T10:00:00Z")
    const next = nextRunAt({ kind: "weekly", runAt: "09:00", weekday: 5 }, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-16T09:00:00.000Z")
  })

  it("interval fires exactly one gap later", () => {
    const from = new Date("2026-01-10T08:00:00Z")
    const next = nextRunAt({ kind: "interval", runAt: "00:00", intervalMinutes: 120 }, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-10T10:00:00.000Z")
  })

  it("weekdays skips the weekend", () => {
    // Friday 2026-01-09 10:00 UTC, schedule weekdays 09:00 → Monday 2026-01-12.
    const from = new Date("2026-01-09T10:00:00Z")
    const next = nextRunAt({ kind: "weekdays", runAt: "09:00" }, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-12T09:00:00.000Z")
  })

  it("weekdays fires later the same weekday when ahead", () => {
    // Wednesday 2026-01-07 08:00 UTC → same day 09:00.
    const from = new Date("2026-01-07T08:00:00Z")
    const next = nextRunAt({ kind: "weekdays", runAt: "09:00" }, "UTC", from)
    assert.equal(next.toISOString(), "2026-01-07T09:00:00.000Z")
  })
})

describe("describeSchedule", () => {
  it("renders daily and weekly cadence", () => {
    assert.equal(describeSchedule({ kind: "daily", runAt: "09:00" }), "Every day at 09:00")
    assert.equal(describeSchedule({ kind: "weekly", runAt: "17:00", weekday: 1 }), "Every Monday at 17:00")
  })

  it("renders the new cadence kinds", () => {
    assert.equal(describeSchedule({ kind: "weekdays", runAt: "09:00" }), "Every weekday at 09:00")
    assert.equal(describeSchedule({ kind: "interval", runAt: "00:00", intervalMinutes: 120 }), "Every 2 hours")
    assert.equal(describeSchedule({ kind: "interval", runAt: "00:00", intervalMinutes: 30 }), "Every 30 minutes")
    assert.equal(describeSchedule({ kind: "interval", runAt: "00:00", intervalMinutes: 2880 }), "Every 2 days")
  })
})
