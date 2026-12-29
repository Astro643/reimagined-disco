import type { PageMeta } from "../lib/page.ts"
import { ContactLine, Layout } from "../ui/chrome.tsx"

export const meta: PageMeta = {
  title: "Terms of Service · Controller",
  description: "The rules for using Controller.",
  styles: ["/site.css"],
}

export function TermsPage() {
  return () => (
    <Layout>
      <div class="page">
        <h1>Terms of Service</h1>
        <p class="lead">The simple rules for using the Service.</p>
      </div>

      <div class="prose">
        <p class="updated">Last updated: December 27, 2026</p>

        <h2>Agreement</h2>
        <p>
          By creating an account, adding the bot to a server or using its website (the "Service"), you agree
          to these terms. If you do not agree, please do not use the Service.
        </p>

        <h2>Who may use it</h2>
        <p>
          You must be at least 13 years old, or older if your country requires it. Discord is optional. If you connect a
          server, you must be authorised to manage it and follow Discord’s Terms of Service and Community Guidelines.
          You are
          responsible for your account and for keeping your password secure. To limit abuse, no more than three
          accounts may be created from the same network in any 24-hour period.
        </p>

        <h2>What the Service does</h2>
        <p>
          The Service turns your written goals into a plan and starts a run. An AI agent then carries out the plan one step at a time. On your Discord server it can create, rename and delete channels and roles, change
          role and channel permissions, add and remove member roles, read and send messages, and kick, ban and unban
          members. It can also search the web, make HTTP requests and run shell commands in an isolated sandbox, and on
          the Trial plan it can use a headless browser. You can attach up to five text files to a request; the agent
          reads them from its sandbox when needed. The agent can return up to five downloadable UTF-8 text files per
          request, up to 1 MB each. The Console lets you search and start runs from a conversation; it also lets you switch
          supported tools off for an individual request, and those choices apply to that request.
        </p>
        <p>
          Guests who have not created an account can use a limited Chat conversation (a few messages per day) but
          cannot start runs, attach files, connect apps or create schedules.
        </p>
        <p>
          You can schedule tasks to run automatically at a cadence you choose (daily, on weekdays, weekly, on an
          interval, or at a set time), pause and resume them, edit them, and run them manually. Scheduled runs act
          without you present each time they fire, under the same limits as manual runs.
        </p>
        <p>
          You can connect third-party apps (such as email, calendar, documents or chat tools) through our connector
          provider, Composio. You authorize each app on that provider's own sign-in page, and the agent can then read
          and act in the app within the access you granted — sending messages, creating or changing records, and
          similar actions. Some of these actions cannot be undone. You are responsible for reviewing what an app
          allows before connecting it, and you can disconnect an app at any time in Settings. The agent never chooses
          whose account is used: it always acts through the connection you authorized.
        </p>
        <p>
          On full-access plans the agent may delegate a self-contained job to a helper agent that uses the same tools
          within the brief it was given and reports back a summary. Helpers cannot delegate further. You can switch
          helpers off for an individual request.
        </p>
        <p>
          The Console also provides saved conversations that sync to your account, an Artifacts view of files the
          agent generated, a workspace search across your chats, runs and files, and blueprints — reusable
          multi-step workflows you can define and run.
        </p>

        <h2>Plans</h2>
        <p>
          The Trial plan gives full access for 30 days and can be claimed once per account, including text-file uploads
          up to 10 MiB per file. The Free plan includes web search, Code in a restricted sandbox (30-second commands
          with network access limited to package registries and code hosts), and text-file uploads up to 1 MiB per file,
          but no browser automation. Both plans allow up to five attached files per request, and usage is metered in
          AI credits shown in the Console's Usage panel. When a trial ends, your plan resets and you choose again.
          Both plans can connect apps from the included connector list; you can also request additional connectors —
          Free accounts can make a limited number of requests over the life of the account, while Trial is
          unlimited. A requested app that our connector provider supports becomes connectable immediately and, once
          connected, usable by your runs. We may change plans,
          limits or pricing, and we may add paid plans in the future.
        </p>

        <h2>Your responsibility</h2>
        <ul>
          <li>You are responsible for the goals you submit and what they do to your server, your connected apps and their members.</li>
          <li>Some actions cannot be undone, including deleting channels and roles, removing members, and sending, changing or deleting content in connected apps. Cancelling a request does not undo steps that already ran, and neither does deleting an automation — its past runs stay recorded.</li>
          <li>The AI can misunderstand a request or make mistakes. Word requests precisely, watch a run while it works, and check the results.</li>
          <li>The agent reads web pages, messages and other outside content that it does not control. Treat anything it reports from such sources with care.</li>
          <li>You may only attach files you are allowed to share. Do not upload secrets or information you do not want processed in the run's sandbox.</li>
        </ul>

        <h2>Acceptable use</h2>
        <p>
          Do not use the Service to harass or harm people, to spam, to evade bans, to break Discord's rules or the law, to
          try to bypass its limits, to attack other systems through the HTTP, browser or sandbox
          tools, to use connected apps beyond the access you authorized or for purposes the app provider prohibits, to
          exceed connector-request allowances by creating extra accounts, or to attempt to access anything that is not yours.
        </p>

        <h2>Safeguards are not a guarantee</h2>
        <p>
          Step limits and plan limits are safeguards, not a promise that every request will be handled
          correctly. They can fail, and you remain responsible for what you ask it to run.
        </p>

        <h2>Availability</h2>
        <p>
          The Service is provided "as is" and "as available". It may be interrupted, changed or discontinued, and it
          depends on third-party services such as AI model and connected-app providers, our hosting and database providers, our sandbox provider and
          our email provider that we do not control.
        </p>

        <h2>Suspension</h2>
        <p>We may limit or end access to the Service for anyone who breaks these terms or misuses it.</p>

        <h2>Limitation of liability</h2>
        <p>
          To the fullest extent the law allows, we are not liable for indirect or consequential losses, or for loss of
          data, members or content on your server or connected accounts, arising from your use of the Service. Nothing in these terms limits
          liability that cannot be limited by law.
        </p>

        <h2>Privacy</h2>
        <p>
          How we handle data is described in the <a href="/privacy">Privacy Policy</a>.
        </p>

        <h2>Changes</h2>
        <p>
          We may update these terms. If we do, we will change the date above, and continued use means you accept the new
          terms.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about these terms: <ContactLine />
        </p>
      </div>
    </Layout>
  )
}
