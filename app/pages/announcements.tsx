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
          Chat and Code — the Console modes have new names <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          The Console's two modes were renamed to match what they do: <strong>Search</strong> is now{" "}
          <strong>Chat</strong> — ask questions or start work — and <strong>Computer</strong> is now{" "}
          <strong>Code</strong> — hand a task to a sandboxed machine. Nothing else changed: same tools, same
          AI credits, same sessions. Older announcements below that say "Search" or "Computer" refer to Chat
          and Code.
        </p>

        <h2>
          Automations: schedule it, pause it, change it <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          Scheduled tasks are now a full feature, not just a create-and-forget list. Type a cadence in plain
          language — "every day at 9am: …", "weekdays at 8am: …", "every friday at 5pm: …", "every 2 hours: …",
          "every 30 minutes: …" — and Controller parses it without asking the model. Each automation shows its
          next run, keeps a history of its last five attempts, and can be run immediately without disturbing
          its schedule.
        </p>
        <p>
          Anything can be edited in place: fix the prompt, change the cadence or the time, or switch the
          timezone — no more deleting and recreating. Pause an automation when you don't need it and resume
          later; a long-paused schedule picks up from now rather than replaying every slot it missed. If a
          phrase sounds like a schedule but can't be parsed, the Console says so instead of quietly running
          the task once.
        </p>

        <h2>
          Connect any app in one click <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          The Connectors page now searches Composio's entire catalog — around 200 apps that can actually be
          connected, far beyond the curated list. Found one you want? Hit Request and, if Composio supports
          it, you're sent straight to that app's own sign-in page. Once connected, the agent can use it in
          runs like any other app. Apps that need their own API keys simply don't appear, and names Composio
          doesn't carry can't be requested at all.
        </p>
        <p>
          Free accounts can request five connectors over the life of the account; Trial is unlimited. Apps
          that need no sign-in at all connect instantly with no OAuth step.
        </p>

        <h2>
          A guided first run — and a cookie choice that sticks <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          New accounts get an interactive walkthrough the first time they open the Console: a spotlight tour
          that highlights the real message box, mode switcher, sessions, automations, artifacts, connectors
          and settings, with the page opening each section as it explains it. Finished early or want it
          again? Replay it any time from Settings → Onboarding.
        </p>
        <p>
          Signed-in accounts now choose their cookie and storage preference explicitly — Accept all keeps
          chats and page data in this browser for faster loads; Essential only stores nothing beyond the
          sign-in cookie. The choice is remembered per account and can be revisited from the account menu.
        </p>

        <h2>
          Console speed and live progress <span class="ann-tag">Live</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          Runs now stream their progress live: watch each step as it happens instead of waiting for the next
          poll, with a graceful fallback if the stream can't connect. Pages you've visited are cached on
          this device (once you've accepted storage), so revisiting the Console, Search, Automations or
          Artifacts is near-instant. Search workspace finds chats, runs, generated files and blueprint runs
          across your whole account.
        </p>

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
          Introducing Computer and AI credits <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          The Console's two modes are now <strong>Search</strong>, a conversation that can also start work, and{" "}
          <strong>Computer</strong>, where you give a task to a sandboxed machine: shell commands, a headless browser,
          research and connected apps. Priced actions for signed-in users count against <strong>AI credits</strong>
          denominated in dollars, with weekly and monthly allowances. The Usage panel shows balances and recent
          charges. When available, an estimate appears after a run starts; it is not a guaranteed final price. Teammates has been retired; Computer takes its
          place. <em>(Update: the modes are now called Chat and Code — see the announcement above. AI credits are unchanged.)</em>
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
          <em>(Search is now called Chat.)</em>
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
          The website now shares the Console's light theme: the same warm off-white background, serif headings,
          near-black ink and blue accent on the home page, docs, sign-in, plans, settings and the welcome tour.
        </p>

        <h2>
          Teammates reply the way they work <span class="ann-tag ann-tag-old">Earlier</span>
        </h2>
        <p class="updated">December 2026</p>
        <p>
          At the time, teammate replies used the same layout as their runs: its icon, a status line (Thinking…, Working…,
          Finished), each step ticked off as it completes, then a short summary. Your teammate's name sits in a chip at
          the top of the conversation. <em>(Teammates was later retired — Computer replaced it, and Computer is
          now called Code.)</em>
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
          Computer — now called Code. Search is now called Chat.)</em>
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
          <em>(These modes are now called Chat and Code.)</em>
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
