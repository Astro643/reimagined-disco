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
        <p class="updated">Last updated: December 25, 2026</p>

        <h2>Who this covers</h2>
        <p>
          This policy applies to this website, its Console, and the Discord bot account the Service operates
          (together, the "Service"). Signed-in users can ask an agent to research, work with files and code, or act in
          connected accounts, including Discord. Guests can use limited Chat conversations without starting runs.
        </p>

        <h2>What we handle</h2>
        <ul>
          <li>
            <b>Your account.</b> Your email address, your password (stored only as a hash), a display name taken from
            your email, your chosen plan and trial dates, and whether your email is verified. For each signed-in session
            we store a session token, the IP address and the browser details it was created from.
          </li>
          <li>
            <b>Signup abuse prevention.</b> We store a keyed HMAC of the network IP used to create each account (not the
            raw address in this counter) to enforce a limit of three new accounts per network in any 24-hour period.
            The entries are removed by an hourly cleanup after they are 24 hours old, so they may remain for up to about
            25 hours. They are not tied to an account ID.
          </li>
          <li>
            <b>Short-lived abuse controls.</b> Failed-login, password-reset, verification, connector and other rate-limit
            counters are held in server memory and expire within minutes or an hour. They are not written to the
            database.
          </li>
          <li>
            <b>Your requests.</b> The goal you type into the Console and the plan preview drafted from it.
          </li>
          <li>
            <b>Request history.</b> For every request: its status, each step the agent took, the output of every tool it
            used, and its final answer. This includes anything the agent read along the way: the server's name and ID,
            channels, roles, member lists (IDs, usernames, nicknames and roles), recent messages from channels it was
            asked to read, web pages, responses to HTTP requests, and output from the sandbox. It also records the
            actions the agent took, such as bans, kicks and deletions.
          </li>
          <li>
            <b>Sandbox and browser sessions.</b> Shell commands run in an isolated environment and, on the Trial plan,
            web pages open in a headless browser session. Both belong to a single request and are released when it ends.
          </li>
          <li>
            <b>Attached files.</b> Text files you attach are temporarily stored in our database so they can be copied
            into that request's sandbox. The agent may read them as part of the request.
          </li>
          <li>
            <b>Generated files.</b> UTF-8 text files the agent exports from a run are stored with that run so you can
            download them from the Console.
          </li>
          <li>
            <b>Schedules.</b> If you create a scheduled run, we store its prompt, cadence, time zone and next-run time
            with your account so it can run on schedule. We also store launch receipts with the trigger, time, outcome, a brief failure note when available, and a link to the run.
          </li>
          <li>
            <b>Console conversations.</b> Messages you send in Chat are used to write a reply, and to
            start a run when you ask for work. When you are signed in, your conversations are saved with your
            account so you can reopen them on any device. We do not save guest conversations in our application database. Any run a message starts is stored as described under
            "Request history".
          </li>
        </ul>
        <p>
          We do not continuously read or store the messages members post in your server. The agent reads messages only
          when a request asks it to, and what it reads is kept in that request's history as described above.
        </p>

        <h2>How we use it</h2>
        <p>
          Only to run the Service: to sign you in, to turn your goal into a plan, to carry it out on your server, to run
          schedules you create, to show you the result, to send verification and password-reset emails, and to enforce
          plan limits and prevent abuse.
          We do not sell your data, show advertising, or run third-party analytics scripts on the website.
        </p>

        <h2>Who it is shared with</h2>
        <ul>
          <li>
            <b>Agent model.</b> Your goal, plan and working conversation, including relevant tool outputs, are sent to
            the self-hosted AI model service that powers the agent, operated by the deployment owner, so it can choose
            each step and review its answer.
          </li>
          <li>
            <b>Discord.</b> The agent carries out actions on the server you linked through Discord's API. We store the server's ID and name with your account until you disconnect it, and short-lived link codes for up to 10 minutes.
          </li>
          <li>
            <b>Search and research.</b> Search queries are sent to Exa or Parallel, depending on which keys are
            configured. Trial/operator searches prefer Exa; Free searches prefer Parallel, but either may use the other
            when only that provider is configured. Deep-research objectives are sent to Parallel's Task API. Results
            and reports are returned to the run and may appear in its history.
          </li>
          <li>
            <b>Connected apps.</b> If you connect an app, Composio handles the connection and managed authorization.
            Tool searches, action arguments and the data returned by an action pass through Composio; the selected app
            provider receives the requests needed to perform that action. Connected-app credentials are managed by
            Composio rather than stored in our application database.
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
            verification, email-change verification, and password-reset emails.
          </li>
          <li>
            <b>Better Auth (only if the operator turns it on).</b> If the operator enables Better Auth's hosted
            dashboard, account events such as sign-ups and sign-ins are reported to it for security and analytics.
          </li>
          <li>
            <b>Google Fonts.</b> Pages load the Geist and Geist Mono typefaces from Google Fonts, so Google receives your
            IP address and browser details when a page loads. Google handles that data under its own privacy policy.
          </li>
          <li>
            <b>Hosting.</b> Render hosts the website and Prisma hosts the database (Prisma Postgres), where your account and request
            data is stored. Both may keep standard technical logs such as IP address and request time.
          </li>
        </ul>

        <h2 id="cookies">Cookies and guest Chat</h2>
        <p>
          The Console opens as soon as you visit. Until you sign in you are a guest and can send a few Chat messages
          (5 per 24 hours). Guests can talk but cannot start runs. Before your first message the Console asks you to accept
          or reject cookies, and remembers your choice in your browser.
        </p>
        <p>
          Signed-in users are asked too. Accept all saves chats and page data in your browser. Essential only keeps just
          the sign-in cookie and your settings. Reject signs you out, because signing in needs the cookie.
        </p>
        <ul>
          <li>
            <b>Essential.</b> A session cookie keeps you signed in. It is needed to run the Service and is not part of the
            choice.
          </li>
          <li>
            <b>If you accept.</b> We set one first-party cookie, <code>ctl_guest</code>: a random id (nothing about you),
            HttpOnly, kept for 30 days, so your free messages are counted for this browser. Your guest chat history stays
            in your browser's local storage.
          </li>
          <li>
            <b>If you reject.</b> We set no cookie and your browser keeps no guest chat. Your messages are counted against a
            keyed hash of your network address instead, so people sharing a network share the allowance. Rejecting removes
            an earlier <code>ctl_guest</code> cookie.
          </li>
          <li>
            <b>The counter.</b> In both cases the server stores only a keyed hash (never the raw address or id) and a
            count, and deletes it after its 24-hour window (the cleanup runs hourly). When a model is needed, the current guest message and supplied conversation history are sent to the same
            model service as signed-in chat. Guest conversations are not saved in our application database.
          </li>
        </ul>

        <h2>How long we keep it</h2>
        <ul>
          <li>
            Finished agent and blueprint requests, including stored node results, steps, tool outputs, results and generated files, are removed during periodic
            cleanup once the run's last update is more than 30 days old. Processing runs and runs waiting for approval
            are excluded from this cleanup.
          </li>
          <li>
            Saved conversations are deleted 30 days after their last message, or sooner if you delete them, your run
            history or your account.
          </li>
          <li>Expired sessions and expired verification and password-reset tokens are deleted automatically.</li>
          <li>
            Attached files are deleted from upload storage when their run finishes, or after two hours if they have not
            been used. Copies in a run's sandbox are removed when the sandbox ends.
          </li>
          <li>Schedules remain until you delete them or delete your account. Automation launch receipts are removed during periodic cleanup after 30 days, or when the automation or account is deleted. Clearing history hides finished launch history and removes its notes, but keeps bounded receipts to prevent a retried request from launching twice; active work stays visible.</li>
          <li>Signup-counter HMACs are removed by an hourly cleanup after they are 24 hours old (within about 25 hours).</li>
          <li>Personal blueprint definitions, including retired versions used for replay, remain until you delete your account. Clearing run history does not delete definitions or schedules. Shared blueprint definitions are not personal account data and remain available to other people.</li>
          <li>Your account details are kept until you delete your account, which you can do yourself in Settings.</li>
          <li>
            Your browser keeps a list of your last 50 requests and your last 40 chat messages in its local storage.
            They stay on your device, and you can clear them any time in your browser settings.
          </li>
        </ul>

        <p>
          If the operator enables trajectory logging, service logs can include account and run IDs, prompts, plan
          summaries, step details, tool outputs and final answers. These logs are separate from saved run history.
          Database cleanup and the deletion controls in Settings do not remove log copies; their retention depends
          on the deployment's logging settings.
        </p>

        <p>
          For signed-in users, this device can keep session-list summaries, schedules, connector availability and
          Discord connection details in IndexedDB and session storage. Snapshots are usable for up to two minutes;
          expired records are discarded when the cache is next opened or read. Setup warms these lists, and the Console
          shows them while refreshing from the server. Snapshots are scoped to the account and login session and
          cleared on sign-out or account deletion. Browser storage may be unavailable or cleared at any time.
          This cache does not contain full conversations, artifact galleries, search results, tool outputs or credit balances.
        </p>

        <h2>Security</h2>
        <p>
          The application uses HTTPS APIs for services such as email delivery. Database transport depends on the
          deployment's connection settings. Passwords are stored as hashes, and runs are subject to execution and plan limits. No system is perfectly secure, so please use a strong, unique password and keep your Discord account
          secure.
        </p>

        <h2>Your choices</h2>
        <p>
          Settings exports account details, your Discord connection and schedules, plus up to 1,000 recent records
          each for runs, saved conversations, automation launch receipts, personal blueprint definitions and runs, credit activity, uploads and generated files, plus up to 10,000 node results from those blueprint runs, and connected-app names when
          available. Run records include prompts, plans and results, not a complete step log. You can also download generated files from the Console, delete
          your request history and its generated files, disconnect your Discord server and connected apps, and delete
          your account. Artifacts lists generated files across your account on every device, without storing the gallery in browser storage. Deleting your account removes your account details, agent and blueprint request history, personal blueprint definitions, generated files, schedules,
          uploads, server connection and sign-in sessions, and removes connected-app authorizations from Composio;
          anything still running is cancelled first. Cancellation stops further dispatch when observed, but cannot undo actions already sent to external services. If deletion is interrupted, wait 15 minutes before retrying it from Settings.
          You can also stop all Discord activity at any time by removing the bot from your server. For anything
          Settings does not cover, contact us using the details below. Database-history cleanup does not remove copies
          in service logs.
        </p>

        <h2>Children</h2>
        <p>
          The Service is intended for people who meet Discord's minimum age requirement and is not directed at children.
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
