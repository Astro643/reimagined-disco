import type { PageMeta } from "../lib/page.ts"
import { ContactLine, Layout } from "../ui/chrome.tsx"

export const meta: PageMeta = {
  title: "Privacy Policy · Controller",
  description: "What Controller collects, why, who it is shared with and how long it is kept.",
  styles: ["/site.css"],
}

export function PrivacyPage() {
  return () => (
    <Layout>
      <div class="page">
        <h1>Privacy Policy</h1>
        <p class="lead">What the Service handles, why, and for how long.</p>
      </div>

      <div class="prose">
        <p class="updated">Last updated: December 29, 2026</p>

        <h2>Who this covers</h2>
        <p>
          This policy applies to this website, its Console, the Discord bot account the Service operates, scheduled
          automations, connected apps, and the guest Chat described below (together, the "Service"). Signed-in users
          can ask an agent to research, work with files and code, act in connected accounts (including Discord and
          apps such as Gmail or Calendar), or run tasks on a schedule. Guests can use limited Chat conversations
          without starting runs.
        </p>

        <h2>What we handle</h2>
        <ul>
          <li>
            <b>Your account.</b> Your email address, your password (stored only as a hash), a display name taken from
            your email, your chosen plan and trial dates, whether your email is verified, when the account was
            created, and any onboarding state. For each signed-in session we store a session token, the IP address
            and the browser details it was created from.
          </li>
          <li>
            <b>Signup abuse prevention.</b> We store a keyed HMAC of the network IP used to create each account (not
            the raw address in this counter) to enforce a limit of three new accounts per network in any 24-hour
            period. The entries are removed by an hourly cleanup after they are 24 hours old, so they may remain for
            up to about 25 hours. They are not tied to an account ID.
          </li>
          <li>
            <b>Rate-limit and usage counters.</b> Some counters are held in server memory and expire within minutes
            or an hour. Others are stored in our database with expiry times and are deleted automatically: guest
            message counters (24-hour windows), per-account connector request counters, per-account daily subagent
            counters, sandbox name hints (7 days), and generic key-value entries that carry their own expiry. None
            of these store message content.
          </li>
          <li>
            <b>Your requests.</b> The goal or task you type into the Console, the Chat message that prompted it, and
            the plan preview drafted from it — including any files you attached and their names.
          </li>
          <li>
            <b>Request history.</b> For every request: its status, each step the agent took, the output of every tool
            it used, and its final answer. This includes anything the agent read along the way: the server's name and
            ID, channels, roles, member lists (IDs, usernames, nicknames and roles), recent messages from channels it
            was asked to read, web pages, responses to HTTP requests, output from the sandbox, and data returned by
            connected apps. It also records the actions the agent took, such as bans, kicks, deletions, messages
            sent, and changes made in connected apps.
          </li>
          <li>
            <b>Blueprint runs.</b> If you build or run a multi-step blueprint, we store its definition (nodes,
            connections and settings, including retired versions kept for replay), each run's inputs, status and
            result, and the output or error of every node.
          </li>
          <li>
            <b>Sandbox and browser sessions.</b> Shell commands run in an isolated environment and, on the Trial
            plan, web pages open in a headless browser session. Both belong to a single request and are released when
            it ends. We keep only a short-lived lookup hint for a sandbox's name so an interrupted run can resume.
          </li>
          <li>
            <b>Attached files.</b> Text files you attach are temporarily stored in our database so they can be copied
            into that request's sandbox. The agent may read them as part of the request.
          </li>
          <li>
            <b>Generated files and artifacts.</b> UTF-8 text files the agent produces are stored with that run so you
            can download them. The Artifacts view lists your generated files across your account on any device.
          </li>
          <li>
            <b>Schedules and automation history.</b> If you create a scheduled task, we store its prompt, cadence
            (daily, weekdays, weekly, interval or a specific time), time zone, next-run time and enabled state with
            your account. We also store launch receipts with the trigger, time, outcome, a brief failure note when
            available, and a link to the run — including manual "run now" attempts.
          </li>
          <li>
            <b>Console conversations.</b> Messages you send in Chat are used to write a reply, and to start a run
            when you ask for work. When you are signed in, your conversations are saved with your account so you can
            reopen them on any device; each run a message starts is stored as described under "Request history".
            Guest conversations are not saved in our application database.
          </li>
          <li>
            <b>Preferences.</b> Small per-account settings such as the Console mode, sidebar state and whether the
            welcome hint was dismissed.
          </li>
          <li>
            <b>Credits and usage.</b> We store your compute-credit balance anchor and a ledger of every charge and
            refund (amount, reason, linked run, time), plus a daily count of sandbox seconds used. The Usage panel
            shows these to you.
          </li>
          <li>
            <b>Discord linking.</b> To connect a server, the bot issues a short-lived link code (up to 10 minutes)
            tied to the server and your Discord account. Once linked we store the server's ID and name, who created
            the link, and when.
          </li>
          <li>
            <b>Connected apps and connector requests.</b> When you connect an app through Composio, the connection and
            its credentials live with Composio, not in our database; we store which of your accounts may use which
            apps. When you request a connector that is in Composio's catalog, we record a lifetime grant for that app
            under your account so runs can use it, and count the request against your plan's allowance (Free accounts
            have a lifetime cap; Trial is unlimited). If a requested name is not in the catalog, only the app name —
            not your identity — is emailed to the operator's request inbox as a demand signal.
          </li>
          <li>
            <b>Helper agents (subagents).</b> On full-access plans the agent may hand a self-contained brief to a
            helper that uses the same tools within that brief and reports back a summary. The brief, the helper's
            steps and its result are part of the run's history like any other step.
          </li>
          <li>
            <b>Workspace search.</b> The Search workspace view queries the chats, runs, generated files and blueprint
            runs already stored under your account. It stores nothing extra of its own.
          </li>
        </ul>
        <p>
          We do not continuously read or store the messages members post in your server. The agent reads messages only
          when a request asks it to, and what it reads is kept in that request's history as described above.
        </p>

        <h2>How we use it</h2>
        <p>
          Only to run the Service: to sign you in, to turn your goal into a plan, to carry it out — including on a
          schedule and inside connected apps — to show you the result, to send verification, email-change and
          password-reset emails, to answer connector requests, to meter AI credits, and to enforce plan limits and
          prevent abuse. We do not sell your data, show advertising, or run third-party analytics scripts on the
          website.
        </p>

        <h2>Who it is shared with</h2>
        <ul>
          <li>
            <b>Agent model.</b> Your goal, plan and working conversation — including relevant tool outputs and, for
            helpers, their briefs — are sent to the self-hosted AI model service that powers the agent, operated by
            the deployment owner, so it can choose each step, run helpers and review its answer. Guest Chat messages
            and their supplied history go to the same service.
          </li>
          <li>
            <b>Discord.</b> The agent carries out actions on the server you linked through Discord's API. We store the
            server's ID and name with your account until you disconnect it, and short-lived link codes for up to 10
            minutes.
          </li>
          <li>
            <b>Connected apps via Composio.</b> If you connect an app, Composio handles the connection and managed
            authorization. Tool searches, action arguments and the data returned by an action pass through Composio;
            the selected app provider receives the requests needed to perform that action. Connected-app credentials
            are managed by Composio rather than stored in our application database. Apps you request become usable by
            your account's runs once connected.
          </li>
          <li>
            <b>Search and research.</b> Search queries are sent to Exa or Parallel, depending on which keys are
            configured. Trial/operator searches prefer Exa; Free searches prefer Parallel, but either may use the
            other when only that provider is configured. Deep-research objectives are sent to Parallel's Task API.
            Results and reports are returned to the run and may appear in its history.
          </li>
          <li>
            <b>Browsing and HTTP requests.</b> When the agent opens a page or makes an HTTP request, the site it
            contacts receives the request, including any text the agent puts in it, and our servers' network address.
            Trial browser sessions are provided through Steel.
          </li>
          <li>
            <b>Sandbox provider.</b> Shell commands run in an isolated environment provided by Modal. If you attach
            files, their contents are copied into that sandbox for the run.
          </li>
          <li>
            <b>Maileroo.</b> Your email address and message content are sent to our email provider for account
            verification, email-change verification, and password-reset emails. Connector requests for apps outside
            the catalog send only the app name to the operator's request inbox.
          </li>
          <li>
            <b>Better Auth (only if the operator turns it on).</b> If the operator enables Better Auth's hosted
            dashboard, account events such as sign-ups and sign-ins are reported to it for security and analytics.
          </li>
          <li>
            <b>Google Fonts.</b> Pages load the Geist and Geist Mono typefaces from Google Fonts, so Google receives
            your IP address and browser details when a page loads. Google handles that data under its own privacy
            policy.
          </li>
          <li>
            <b>Hosting.</b> Render hosts the website and Prisma hosts the database (Prisma Postgres), where your
            account and request data is stored. Both may keep standard technical logs such as IP address and request
            time.
          </li>
        </ul>

        <h2 id="cookies">Cookies, browser storage and guest Chat</h2>
        <p>
          The Console opens as soon as you visit. Until you sign in you are a guest and can send a few Chat messages
          (5 per 24 hours). Guests can talk but cannot start runs, attach files, use connected apps or create
          schedules. Before your first message the Console asks you to accept or reject cookies, and remembers your
          choice in your browser.
        </p>
        <p>
          Signed-in users are asked too. Accept all saves chats and page data in your browser. Essential only keeps
          just the sign-in cookie and your settings.
        </p>
        <ul>
          <li>
            <b>Essential.</b> A session cookie keeps you signed in. It is needed to run the Service and is not part of
            the choice.
          </li>
          <li>
            <b>If you accept.</b> We set one first-party cookie, <code>ctl_guest</code>: a random id (nothing about
            you), HttpOnly, kept for 30 days, so your free messages are counted for this browser. Your guest chat
            history stays in your browser's local storage, and signed-in page snapshots (conversation lists,
            schedules, connector availability, Discord connection details — never full conversations, tool outputs or
            credit balances) are cached in your browser's IndexedDB, scoped to your account and login session, usable
            for up to 24 hours and cleared on sign-out or account deletion.
          </li>
          <li>
            <b>If you reject.</b> We set no cookie and your browser keeps no guest chat or page cache. Your messages
            are counted against a keyed hash of your network address instead, so people sharing a network share the
            allowance. Rejecting removes an earlier <code>ctl_guest</code> cookie.
          </li>
          <li>
            <b>The counter.</b> In both cases the server stores only a keyed hash (never the raw address or id) and a
            count, and deletes it after its 24-hour window (the cleanup runs hourly). When a model is needed, the
            current guest message and supplied conversation history are sent to the same model service as signed-in
            chat. Guest conversations are not saved in our application database.
          </li>
          <li>
            <b>Your browser's own lists.</b> Independently of the choice above, your browser keeps a list of your last
            50 requests and your last 40 chat messages in its local storage. They stay on your device, and you can
            clear them any time in your browser settings.
          </li>
        </ul>

        <h2>How long we keep it</h2>
        <ul>
          <li>
            Finished agent, blueprint and scheduled requests — including stored node results, steps, tool outputs,
            results and generated files — are removed during periodic cleanup once the run's last update is more than
            30 days old. Processing runs and runs waiting for approval are excluded from this cleanup.
          </li>
          <li>
            Saved conversations are deleted 30 days after their last message, or sooner if you delete them, your run
            history or your account.
          </li>
          <li>Expired sessions and expired verification and password-reset tokens are deleted automatically.</li>
          <li>
            Attached files are deleted from upload storage when their run finishes, or after two hours if they have
            not been used. Copies in a run's sandbox are removed when the sandbox ends.
          </li>
          <li>
            Schedules remain until you delete them or delete your account. Automation launch receipts are removed
            during periodic cleanup after 30 days, or when the automation or account is deleted. Clearing history
            hides finished launch history and removes its notes, but keeps bounded receipts to prevent a retried
            request from launching twice; active work stays visible.
          </li>
          <li>
            Personal blueprint definitions, including retired versions used for replay, remain until you delete your
            account. Clearing run history does not delete definitions or schedules. Shared blueprint definitions are
            not personal account data and remain available to other people.
          </li>
          <li>
            Credit ledger entries, preferences, connector grants and connector-request counters remain until your
            account is deleted — request counters also expire on their own schedule.
          </li>
          <li>Guest message counters are deleted after their 24-hour window; sandbox usage counters after 7 days.</li>
          <li>Signup-counter HMACs are removed by an hourly cleanup after they are 24 hours old (within about 25 hours).</li>
          <li>Your account details are kept until you delete your account, which you can do yourself in Settings.</li>
        </ul>

        <p>
          If the operator enables trajectory logging, service logs can include account and run IDs, prompts, plan
          summaries, step details, tool outputs and final answers. These logs are separate from saved run history.
          Database cleanup and the deletion controls in Settings do not remove log copies; their retention depends
          on the deployment's logging settings.
        </p>

        <h2>Security</h2>
        <p>
          The application uses HTTPS APIs for services such as email delivery. Database transport depends on the
          deployment's connection settings. Passwords are stored as hashes, and runs are subject to execution and
          plan limits. Connector permissions are checked against your plan and any grants you hold on every tool
          call, and connected-app credentials stay with Composio. No system is perfectly secure, so please use a
          strong, unique password and keep your connected accounts secure.
        </p>

        <h2>Your choices</h2>
        <p>
          Settings exports account details, your preferences, your Discord connection, schedules, automation launch
          receipts, connector grants (the extra apps you requested), plus up to 1,000 recent records each for runs,
          saved conversations, personal blueprint definitions and runs, credit activity, uploads and generated
          files, plus up to 10,000 node results from those blueprint runs, and connected-app names when available.
          Run records include prompts, plans and results, not a complete step log. You can also download generated
          files from the Console, delete your request history and its generated files, disconnect your Discord
          server and connected apps, and delete your account. Artifacts lists generated files across your account on
          every device, without storing the gallery in browser storage. Deleting your account removes your account
          details, preferences, agent and blueprint request history, personal blueprint definitions, generated
          files, schedules and their receipts, uploads, credit records, connector grants and request counters,
          server connection and sign-in sessions, and removes connected-app authorizations from Composio; anything
          still running is cancelled first. Cancellation stops further dispatch when observed, but cannot undo
          actions already sent to external services — including actions already taken in connected apps or on your
          Discord server. If deletion is interrupted, wait 15 minutes before retrying it from Settings. You can also
          stop all Discord activity at any time by removing the bot from your server, and stop an app's access by
          disconnecting it in Settings. For anything Settings does not cover, contact us using the details below.
          Database-history cleanup does not remove copies in service logs.
        </p>

        <h2>Children</h2>
        <p>
          The Service is intended for people aged 13 or over, or older where local law requires, and is not directed
          at children.
        </p>

        <h2>Changes</h2>
        <p>If we change this policy, we will update the date above. Continued use after a change means you accept it.</p>

        <h2>Contact</h2>
        <p>
          Questions about this policy: <ContactLine />
        </p>
      </div>
    </Layout>
  )
}
