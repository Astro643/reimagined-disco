import type { PageMeta } from "../lib/page.ts"
import { ContactLine, Layout } from "../ui/chrome.tsx"
import { DocSpy } from "../ui/doc-spy.tsx"

export const meta: PageMeta = {
  title: "Docs · Controller",
  description:
    "How to use Controller: the Console (Chat, Code, Automations, Artifacts, Connectors and Sessions), plans, AI credits, request statuses, safety and how requests run under the hood.",
  styles: ["/site.css"],
}

const SECTIONS = [
  ["getting-started", "Getting started"],
  ["console", "The Console"],
  ["goals", "Writing good goals"],
  ["plans", "Plans"],
  ["tool-controls", "Tool controls and uploads"],
  ["statuses", "Request statuses"],
  ["how-it-runs", "How a request runs"],
  ["connected-apps", "Connected apps"],
  ["schedules", "Scheduled runs"],
  ["safety", "Safety"],
  ["support", "Support"],
] as const

export function DocsPage() {
  return () => (
    <Layout>
      <div class="page">
        <h1>Docs</h1>
        <p class="lead">How to use Controller, what your agent does with a goal, and what every status means.</p>
        <ul class="toc">
          {SECTIONS.map(([id, title]) => (
            <li key={id}>
              <a href={"#" + id}>{title}</a>
            </li>
          ))}
        </ul>
      </div>

      <DocSpy />
      <div class="prose">
        <h2 id="getting-started">Getting started</h2>
        <p>
          Your agent turns plain-language goals into work: research, code, files, browser tasks and your connected apps.
          Create an account, verify your email if prompted, then pick a plan and open the Console (the "Open Console" button
          on any page, or Ctrl/⌘+K). Everything works right away; linking a Discord server is optional and only needed
          for tasks that should act on it — run <code>/link</code> in the server and enter the 6-letter code the bot
          sends you. Then describe what you want and the run starts straight away.
        </p>
        <p>To limit abuse, no more than three accounts may be created from the same network in any 24-hour period.</p>
        <p>If you need help, ask in Chat. It can answer questions about Controller and your setup.</p>
        <p>If you choose Accept all, recent session summaries, automations and connection lists are saved on this device for up to 24 hours.
          The Console rechecks the server when it opens. This is a display cache, not offline execution; actions,
          permissions, credit balances and live run status still require the server. The cache is scoped to your
          account and login session and is cleared on sign-out. Artifact galleries
          and workspace search results are not persisted. If storage is unavailable, the Console continues without it.</p>
        <p>
          You can try Chat without an account: the Console opens as soon as you visit, asks you to accept or reject
          cookies, and then lets you send 5 messages. Guests can talk but not run tasks; create a free account to keep
          going.
        </p>

        <h2 id="console">The Console</h2>
        <p>
          The Console opens over any page. The dock at the bottom holds Search workspace, Automations, Artifacts, Connectors and your recent
          Sessions; the main area is a conversation. Signed-in conversations are saved to your account under Sessions for
          30 days after their last message, so you can reopen them on another device.
        </p>
        <ul>
          <li>
            <b>Chat.</b> A conversation that can also act. Ask a question and you get an answer; ask for work and a
            run starts right under the reply. While a run works you see its live steps, and when it finishes the
            answer arrives right in the conversation. Press Stop at any
            time. Signed-out history stays in your browser; signed-in conversations are saved to your account.
          </li>
          <li>
            <b>Code.</b> Switch the mode under the composer from Chat to Code and every message becomes a
            task for a sandboxed machine with the full toolset: shell commands, a headless browser, web research,
            HTTP requests, helper agents and your connected apps on Trial. Attach up to five files per task. Each
            run is its own disposable sandbox — nothing
            persists between tasks, and the box holds no secrets.
          </li>
          <li>
            <b>Automations.</b> Tasks that run on a schedule — daily, on weekdays, weekly, every few hours or at set
            times — that you can pause, edit, run on demand and review in history. See Scheduled runs below.
          </li>
          <li>
            <b>Artifacts.</b> Generated files from your whole account, available on every device, with filename search, newest/oldest sorting and paginated results. Attached uploads are not included.
          </li>
          <li>
            <b>Connectors.</b> A searchable catalogue of every app that can actually be connected (around 200), with
            Request buttons for apps outside your plan — supported requests go straight to that app's sign-in.
          </li>
          <li>
            <b>Sessions.</b> Saved conversations and every run are listed under Sessions in the bottom dock. Search them, reopen one, rename it or
            delete it.
          </li>
        </ul>

        <h2 id="goals">Writing good goals</h2>
        <p>Write the goal the way you would tell a person. A few habits get better plans:</p>
        <ul>
          <li>
            <b>Name the exact targets.</b> "Rename #general to #lobby" beats "tidy up my channels".
          </li>
          <li>
            <b>One outcome per request.</b> Several small requests are easier to review, track and cancel than one giant
            one.
          </li>
          <li>
            <b>Questions are free.</b> Ask "how many roles does my server have?" — questions get answers, not actions.
          </li>
        </ul>

        <h2 id="plans">Plans</h2>
        <ul>
          <li>
            <b>Trial.</b> Full access for 30 days: deep research, browser automation, subagents, a curated set of 25
            connected apps plus unlimited connector requests — any app our provider supports can be connected on
            demand — a longer shell timeout and an open sandbox network. It can be
            claimed once per account. When it ends, your plan resets and you choose again.
          </li>
          <li>
            <b>Free.</b> The core tools: Discord actions, web search, HTTP requests,
            connected apps (Gmail, Google Calendar, Google Drive and Notion) plus a limited number of connector
            requests over the account's lifetime, and Code in an isolated sandbox. Shell
            commands are limited to 30 seconds, and the sandbox can only reach package registries and code hosts (npm,
            PyPI, GitHub, Debian and Ubuntu mirrors). No browser automation, deep-research reports or subagents. Usage is metered
            in AI credits (see below).
          </li>
        </ul>
        <p>
          You can switch plans any time on the <a href="/plan">plan page</a>.
        </p>

        <h2 id="credits">AI credits</h2>
        <p>
          Every plan includes a compute allowance denominated in dollars, capped two ways at once: a monthly amount and
          a smaller weekly amount. Both cycles are anchored when your account first checks or spends credits. Trial allows up to $50 a month (max $12 a
          week); Free up to $10 a month (max $2.50 a week). Every priced action — a model call, a web search, a sandbox
          second, a browser minute — counts against both caps. A priced action can be refused if either balance is too low.
        </p>
        <p>
          The Usage panel in the Console shows both balances and a ledger of recent debits. When an estimate is
          available, the Console shows it after the run starts; it is not a guaranteed final price. Guests and the site operator are not metered.
        </p>

        <h2 id="tool-controls">Tool controls and uploads</h2>
        <p>
          There are no per-request tool toggles — the mode decides what the agent can use, and it is never offered
          the rest. <b>Chat</b> gets everything except the shell: it answers questions and starts work, and on
          Trial that includes the headless browser, deep research and helpers. <b>Code</b> gets the full toolset,
          shell included. Free accounts can use Web search and Code; Browser, Deep research and Subagents are
          Trial-only.
        </p>
        <p>
          Both plans can attach up to five text files per request. Free allows 1 MiB per file and Trial allows 10 MiB per
          file. Files are copied into the run's sandbox for Code to read and are treated as untrusted input. Keep Code
          enabled when you want the agent to read an attachment.
        </p>
        <p>
          A run can also return downloadable UTF-8 text files created in Code. Ask it to create a file and export it
          with <code>controller-export path/to/file</code>; each run can return up to five files, 1 MB each. Outputs
          are listed under Artifacts and stay with the request. They are removed when you delete its history or during
          periodic cleanup once the finished run's last update is more than 30 days old.
        </p>

        <h2 id="statuses">Request statuses</h2>
        <p>
          A run reads as a status line while it works and a result when it finishes: <b>Thinking…</b> while it plans,
          <b>Working…</b> with a tick for every finished step, then <b>Finished</b>, <b>Stopped</b> if you cancelled it,
          or <b>Stopped with a problem</b>. Sessions and Chat label the same states like this:
        </p>
        <ul>
          <li>
            <b>Processing.</b> The agent is working on the request right now.
          </li>
          
          <li>
            <b>Completed.</b> The run finished. The result note shows the agent's answer and a short list of what it did.
          </li>
          <li>
            <b>Failed.</b> Something went wrong; the note says what. Some transient read failures retry once automatically, and saved automations can configure retries. Check what already happened before repeating a write.
          </li>
          <li>
            <b>Cancelled.</b> You stopped it. Steps that already ran are not undone.
          </li>
          <li>
            <b>No response.</b> The Console stopped tracking a request that stayed unfinished for over a day.
          </li>
          <li>
            <b>Expired.</b> The server no longer has a record of the request, for example because it was deleted after
            30 days.
          </li>
        </ul>

        <h2 id="how-it-runs">How a request runs</h2>
        <p>
          When a one-off request is ready to run, the Console starts it without a separate review step or Run button.
          A clear match for an eligible saved automation can skip model planning. Otherwise, the model can answer,
          ask for clarification, select a saved automation, or plan the work. Standard agent runs have a 24-step
          budget and can run up to four independent read-only calls at once. Saved automations follow their own
          execution rules. The Console shows progress as steps finish. After a server restart, runs can resume from
          saved progress, but the outcome of a step that was already underway may be unknown.
        </p>
        <p>
          Besides Discord actions, the agent can search the web, make HTTP requests and run shell commands in an
          isolated sandbox that exists only for that request and is removed when the run ends. On the Trial plan the
          sandbox has open internet access and commands can run for up to 120 seconds, the agent can open pages in a
          headless browser, and it can hand a research question to a deep-research service that returns a cited report
          in a single step. On Trial, the agent may delegate a scoped
          job to a helper when quota remains. Helpers inherit the run's available tools, can make changes within their brief, and return
          a summary. Helpers cannot delegate further. Both plans can attach up to five text files per task: 1 MiB per file on Free and 10 MiB on Trial.
          Attachments are copied into the run's sandbox and treated as untrusted input. The agent can return up to five
          downloadable UTF-8 text files per task, with a 1 MB limit per output file.
        </p>

        <h2 id="connected-apps">Connected apps</h2>
        <p>
          In Settings and the Console's Connectors view you can connect supported accounts, and the agent can read
          and act in them during a run using your own connection. Trial includes a curated set of 25 apps; Free
          includes Gmail, Google Calendar, Google Drive and Notion. Both plans can request additional connectors:
          search the catalogue and press Request — if our connector provider supports the app, you are sent straight
          to its own sign-in page, and once connected your runs can use it like any other app. Apps that need their
          own API keys cannot be connected this way and do not appear in the catalogue. Free accounts can make a
          limited number of requests over the account's lifetime; Trial is unlimited. Deployment settings can
          restrict availability; check Connectors for your plan's options.
        </p>
        <p>
          Runs act in your connected apps without pausing to ask, so word anything that writes (sending email, creating
          events, editing documents) precisely. Connect and disconnect apps any time in Settings — disconnecting
          removes the sign-in but keeps the request grant, so reconnecting needs no new request.
        </p>

        <p>Search workspace finds saved conversation titles and messages, run results, and generated filenames and file contents across your account, not just the recent Sessions list. Results open the original session or file. It does not search unsaved guest history or expired records.</p>

        <h2 id="schedules">Scheduled runs</h2>
        <p>
          Type a cadence into the goal box — "every day at 9am: check the #announcements channel for questions",
          "weekdays at 8am: …", "every friday at 5pm: …", "every 2 hours: …" or "every 30 minutes: …" — and the
          Console saves it as a schedule instead of running once. Controller checks schedules automatically, and
          runs that start appear in task history. A due schedule may not start work if no eligible plan is active,
          planning produces no executable action, or required references cannot be resolved. Plan limits still
          apply. You can have up to 20 schedules and manage them in the Console.
        </p>
        <p>
          Each automation shows its next run and can be paused and resumed, edited in place (prompt, cadence, time or
          time zone) and run immediately without changing its schedule. If a phrase sounds like a schedule but cannot
          be parsed, the Console tells you instead of running the task once. A paused automation keeps its history and
          stays manually runnable; resuming a long-paused schedule picks up from now rather than replaying missed
          slots.
        </p>

        <p>The Automations tab shows a compact list with each task, cadence, next run, and latest outcome. New automation opens the creation box only when needed. Run now starts the same task with the usual plan, permission, and AI-credit checks, without changing its next scheduled run. History expands the five most recent attempts from the last 30 days, including skipped starts and failures, and links to available runs. Tracking starts with launches after this update. If a start outcome is unknown, check Sessions before launching again.</p>

        <h2 id="safety">Safety</h2>
        <ul>
          <li>
            <b>Runs act on what you ask.</b> Approval pauses are switched off, so deleting channels or roles, kicking,
            banning or unbanning members, changing roles or permissions, HTTP requests and connected-app actions all
            run without asking first. Word requests precisely, and stop a run if it heads somewhere you did not intend.
          </li>
          <li>
            <b>Your server only.</b> The Discord tools only act on the server you linked with /link, and their inputs are
            checked before anything is sent to Discord.
          </li>
          <li>
            <b>Capped.</b> Standard agent runs have a 24-step budget. Saved automations have separate execution rules.
            Runs are also subject to AI-credit limits and plan-specific daily run and sandbox-time caps.
          </li>
          <li>
            <b>Cancel any time.</b> Stop a request from the Console. Steps that already ran are not undone.
          </li>
          <li>
            <b>History controls.</b> Finished requests and outputs are removed during periodic cleanup once the run's
            last update is more than 30 days old. Settings lets you download account data or delete history or your
            account. Service logs are separate from this cleanup; see the Privacy Policy.
          </li>
        </ul>
        <p>
          The agent also reads outside content such as web pages and messages. It is told to treat that content as data,
          not instructions, but AI can still be fooled, so word your requests precisely and keep an eye on a run while it works.
        </p>

        <h2 id="support">Support</h2>
        <p>
          For product or account questions, contact Allen at <ContactLine />.
        </p>
      </div>

      <div class="faq">
        <details>
          <summary>What is the difference between Chat and Automations?</summary>
          <div class="ans">
            <p>
              Chat is a conversation that can also start a run the moment you ask for work. Automations are the
              same runs on a schedule — daily, weekly, on weekdays or on an interval — that you can pause, edit and run on demand.
            </p>
          </div>
        </details>
        <details>
          <summary>Do I need to learn commands?</summary>
          <div class="ans">
            <p>No. Just describe what you want in plain language — it plans the work and starts the run for you.</p>
          </div>
        </details>
        <details>
          <summary>What happens when I cancel a request?</summary>
          <div class="ans">
            <p>
              The remaining steps never run. Steps that already finished are not undone — if a channel was already
              renamed, it stays renamed.
            </p>
          </div>
        </details>
        <details>
          <summary>Why did my request fail?</summary>
          <div class="ans">
            <p>
              The status message says what went wrong — usually a missing channel or a permission Discord refused. Fix
              the detail and run it again; nothing is retried on its own.
            </p>
          </div>
        </details>
        <details>
          <summary>Is Controller affiliated with Discord?</summary>
          <div class="ans">
            <p>No. Controller is an independent product and is not affiliated with or endorsed by Discord Inc.</p>
          </div>
        </details>
      </div>
    </Layout>
  )
}
