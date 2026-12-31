// Fresh, server-owned balances are supplied by the controller; never persisted here.
import { on } from "remix/component"
import { centsMoney, DEBIT_LABELS, stamp, type CreditInfo } from "./shared.ts"

export function usageView(credits: CreditInfo | null, state: { loading: boolean; error: string; updatedAt: number; retry: () => void }) {
  return (
              <div class="cx-pop top-right" data-pop="" role="dialog" aria-label="Usage">
                <h4>AI credits</h4>
                <p class="cx-pop-note">Spending counts toward both the weekly and monthly limit.</p>
                {credits ? (
                  <>
                    <div class="cx-pop-row"><span>This week</span><b>{centsMoney(credits.weekCents)} left</b></div>
                    <div class="cx-pop-row"><span>This month</span><b>{centsMoney(credits.monthCents)} left</b></div>
                    <div class="cx-pop-row"><span>Weekly grant</span><span>{centsMoney(credits.weeklyGrantCents)}</span></div>
                    <div class="cx-pop-row"><span>Monthly grant</span><span>{centsMoney(credits.monthlyGrantCents)}</span></div>
                    {credits.debits.length ? (
                      <>
                        <hr />
                        <h4>Recent</h4>
                        {credits.debits.slice(0, 6).map((d) => (
                          <div class="cx-pop-row" key={String(d.created_at) + d.reason}>
                            <span>{DEBIT_LABELS[d.reason] ?? d.reason}</span>
                            <span>−{centsMoney(-d.delta_cents)} · {stamp(typeof d.created_at === "string" ? Date.parse(d.created_at) : d.created_at.getTime())}</span>
                          </div>
                        ))}
                      </>
                    ) : null}
                  </>
                ) : (
                  state.loading ? <p role="status">Loading balances…</p> : null
                )}
                <hr />
                  {state.error ? <p role="alert">{state.error} <button class="cx-btn-line" type="button" disabled={state.loading} mix={on("click", state.retry)}>Retry</button></p> : null}
                  {credits && state.loading ? <p role="status">Refreshing balances…</p> : null}
                  {state.updatedAt ? <p class="cx-pop-note">Last updated {stamp(state.updatedAt)}</p> : null}
                  <a href="/plan" role="menuitem">Plans &amp; more compute</a>
              </div>

  )
}
