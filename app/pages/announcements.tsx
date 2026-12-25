import type { PageMeta } from "../lib/page.ts"
import { Layout } from "../ui/chrome.tsx"

export const meta: PageMeta = {
  title: "Announcements · Controller",
  description: "What's new in Controller — shipped changes and how your data is handled.",
  styles: ["/site.css"],
}

export function AnnouncementsPage() {
  return () => (
    <Layout>
      <div class="page">
        <h1>Announcements</h1>
        <p class="lead">What changed, what shipped, and how your data is handled.</p>
      </div>

      <div class="prose">
        <h2>
          Controller's agent model is self-hosted again <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          Controller uses a self-hosted model on Modal for agent planning and runtime decisions. There is no fallback
          inference provider. An eligible saved automation can run without a model call.
        </p>
        <p>
          This applies to agent inference, not to all task data. Search and research can use Exa or Parallel,
          connected-app requests can pass through Composio to the selected app, and shell commands run in a Modal
          sandbox. See the Privacy Policy for how task data is shared.
        </p>
        <p>
          The Console, plans and tools remain available. The configured model endpoint alone does not establish
          model training provenance, comparative performance, or current service health.
        </p>

        <h2>
          Introducing Computer and AI credits <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          The Console's two modes are now <strong>Search</strong>, a conversation that can also start work, and{" "}
          <strong>Computer</strong>, where you give a task to a sandboxed machine: shell commands, a headless browser,
          research and connected apps. Priced actions for signed-in users count against <strong>AI credits</strong>
          denominated in dollars, with weekly and monthly allowances. The Usage panel shows balances and recent
          charges. When available, an estimate appears after a run starts; it is not a guaranteed final price. Teammates has been retired; Computer takes its
          place.
        </p>
        <p>
          Saved conversations: signed-in chats now sync to your account, so they reopen on any device next to your
          runs under Sessions.
        </p>

        <h2>
          A third-party AI provider powered part of Controller <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          For a period, Controller routed some agent requests through Google Gemini after our self-hosted model
          reached the limits of what a small model could reliably do. That experiment has ended — inference is fully
          self-hosted again, as announced above. Exactly what was sent during that period, and to whom, remains
          covered by the <a href="/privacy">Privacy Policy</a>; the current policy describes the current service.
        </p>

        <h2>
          Try Search without an account <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          Visiting the site opens the Console directly. After a cookie notice (accept or reject), guests can send up to five Search
          messages per 24 hours, subject to shared network limits; create a free account to keep going and to run tasks.
        </p>

        <h2>
          Runs start straight away <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          When a one-off request is ready to execute, it starts without a separate review step or Run button.
          A request can instead need clarification or create a schedule. Approval pauses are switched off. Watch each step as it happens and press Stop at any time. Steps
          that already ran are not undone, so word requests precisely.
        </p>

        <h2>
          One look across the whole site <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          The website now shares the Console's light, teal-ink theme: the same warm background, serif headings and soft
          rounded buttons on the home page, docs, sign-in, plans, settings and the welcome tour.
        </p>

        <h2>
          Teammates reply the way they work <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          At the time, teammate replies used the same layout as their runs: its icon, a status line (Thinking…, Working…,
          Finished), each step ticked off as it completes, then a short summary. Your teammate's name sits in a chip at
          the top of the conversation. <em>(Teammates was later retired — Computer replaced it.)</em>
        </p>

        <h2>
          Search and Teammates <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          The Console introduced <strong>Search</strong>, a conversation that can also start work, and
          <strong>Teammates</strong>, where Trial plans create a named teammate with its own icon and hand it tasks. The
          sidebar brings Automations, Artifacts, Connectors and your recent Sessions together. Each run is saved as its
          own session, so you can reopen it, rename it or start a fresh one. <em>(Teammates was later replaced by
          Computer.)</em>
        </p>

        <h2>
          Subagents for big research tasks <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          On Trial, the agent may delegate a scoped job to a <strong>subagent</strong> when the tool is enabled
          and quota remains. A helper inherits the run's available tools, can make changes within its brief, and
          returns a summary. Helpers cannot delegate further. Per-run and daily quotas apply; ordinary parallel
          read-only calls do not spawn helpers.
        </p>
        <p>
          The same release made runs remember more: the agent's task list and working notes are now computed from
          what the run actually did — resolved channel and role IDs carry forward between steps instead of being
          looked up again — and consecutive read-only steps run in parallel, so multi-step tasks finish faster.
        </p>

        <h2>
          Controller is live <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          Controller uses a model to plan requests, including Discord actions and web searches. A clear match for
          an eligible saved automation can skip model planning.
        </p>

        <h2>
          A fast lane for everyday actions <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          An earlier version planned some common Discord requests without a model. That route has been retired.
          Today, eligible saved automations can still be matched directly and run without model planning.
        </p>

        <h2>
          One agent inference backend <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          Controller uses one self-hosted inference backend for agent planning and runtime decisions. The agent can
          keep a task list and working notes during a run.
        </p>

        <h2>
          The Console <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">November 2026</p>
        <p>
          The Console is an overlay on every page — open it from any page or with Ctrl/⌘+K. Search is for
          questions and conversation that can start work; Computer is where you hand over tasks and watch them run.
        </p>

        <h2>
          Connect your Discord server <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">November 2026</p>
        <p>
          Linking is per-server and per-account: run <code>/link</code> inside your Discord server (needs Manage
          Server), get a 6-letter code, and enter it in the Console. One server per account, one account per server —
          the bot only ever acts where you connected it.
        </p>

        <h2>
          Plans and limits <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">November 2026</p>
        <p>
          Trial is full access for 30 days; Free keeps the core toolsets with a restricted sandbox. Every run is
          capped in steps, and usage is metered in AI credits — Free refills $2.50 a week and $10 a month, Trial
          refills more. See the Computer announcement above for details.
        </p>

        <h2>
          Sandboxes and account controls <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">November 2026</p>
        <p>
          Every run gets its own disposable sandbox — shell commands on all plans, a headless browser on Trial — with
          no shared state and no secrets inside. Accounts verify by email, support password reset, and can export
          their data, delete run history, or delete the account entirely from Settings.
        </p>
      </div>
    </Layout>
  )
}
