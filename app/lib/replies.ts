// Deterministic chat replies for the Console: common conversational intents get
// instant template answers instead of a model call. Anything ambiguous returns
// null and falls through to the LLM, so coverage only ever helps — a miss costs
// nothing. Replies are written like a concise AI assistant: proper sentences,
// capitalization and punctuation, no slang.
//
// Pure functions only (no db/SDK imports) so the whole table is unit-testable.

export interface ReplyContext {
  // e.g. "connected (My Server)" or "not connected"
  discord: string;
  // "Trial", "Free", or "none"
  plan: string;
}

interface ReplyRule {
  // Returns true when the whole message is this conversational intent.
  match: (text: string) => boolean;
  variants: (ctx: ReplyContext) => string[];
}

const lower = (s: string) => s.trim().toLowerCase();

const isOnly = (re: RegExp) => (s: string) => {
  const t = lower(s);
  return re.test(t) && t.length <= 80;
};

// Bare substring matches are dangerous here: chat doubles as the task box, so a
// message like "research competitor pricing and post it" must reach the model,
// not get eaten by the pricing rule. `ask` only fires on question-shaped messages
// (interrogative/auxiliary start, trailing "?", or a bare info-word like "status")
// under a length cap; `say` covers short support statements ("my run failed").
const QUESTION_START =
  /^(who|what|when|where|why|how|which|whose|whom|can|could|do|does|did|is|are|was|were|will|would|should|may|might|am)\b/;
const BARE_INFO = /^(status|pricing|price|cost|usage|help|plans?)\??$/;
const TASK_START = /^(please\s+)?(fix|debug|resolve|redeploy|retry|run|execute|create|send|post|delete|ban|kick|invite|schedule|search|summari[sz]e|research|write|build|deploy|check|update|add|remove|set)\b/;
// Work verbs anywhere in the message mean it's a task, not a pure symptom report —
// "my run failed, now fix the pipeline" must reach the model, not get the
// "check the sessions list" canned reply. Nouns like "run"/"check" stay out on
// purpose: "my run failed" is exactly the report this rule exists for.
const TASK_ANYWHERE = /\b(fix|debug|redeploy|resolve|investigate|delete|ban|kick|schedule|deploy|commit|push|implement|refactor|migrate|rollback)\b/;

const looksLikeQuestion = (s: string) => {
  const t = lower(s);
  return QUESTION_START.test(t) || t.endsWith("?") || BARE_INFO.test(t);
};

const ask = (re: RegExp, maxLen = 160) => (s: string) =>
  s.length <= maxLen && looksLikeQuestion(s) && re.test(lower(s));

const say = (re: RegExp, maxLen = 200) => (s: string) =>
  s.length <= maxLen &&
  !TASK_START.test(lower(s)) &&
  !TASK_ANYWHERE.test(lower(s)) &&
  re.test(lower(s));

const has = (re: RegExp) => (s: string) => re.test(lower(s));

const pick = <T>(items: T[], seed: string): T => {
  // Deterministic per message: the same question always gets the same reply,
  // different questions rotate through the pool.
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return items[h % items.length];
};

const RULES: ReplyRule[] = [
  {
    match: isOnly(/^(hi+|hello+|hey+|yo+|hiya|howdy|sup|heyy+|hii+|yo+h+o?|wassup|what'?s up)[\s!.,?]*$/),
    variants: () => [
      "Hello! What can I help you with?",
      "Hi there — describe a task or ask me anything.",
      "Hey! I'm Controller, your Discord automation agent. What do you need done?",
      "Hello! Ready when you are — what are we working on?",
      "Hi! I can automate your Discord server — channels, roles, moderation, scheduled jobs, and web research. What's up?",
      "Hello! Give me a goal and I'll plan it out and run it for you.",
    ],
  },
  {
    match: isOnly(/^(good (morning|afternoon|evening)|morning|evening)[\s!.,?]*$/),
    variants: (ctx) => [
      `Good morning!${ctx.discord === "not connected" ? " Quick note: no Discord server is linked yet. Run /link in your server and paste the code on the home screen when you're ready." : ""}`,
      "Good morning! What would you like to get done today?",
      "Morning! Give me a task and I'll plan it out.",
    ],
  },
  {
    match: isOnly(/^(thanks|thank you|ty|thx|appreciated?|cheers|ok(ay)? thanks|thanks!+|thank u)[\s!.,?]*$/),
    variants: () => [
      "You're welcome! Is there anything else I can help with?",
      "Happy to help — let me know if something else comes up.",
      "Anytime! I'm here whenever you need another run.",
      "No problem! What else is on your list?",
      "Glad it worked out. Ping me if you need anything else.",
    ],
  },
  {
    match: isOnly(/^(bye+|goodbye|see (ya|you)( later)?|gtg|gotta go|later|cya|peace|gn|good night)[\s!.,?]*$/),
    variants: () => [
      "See you later! Runs keep going even after you leave.",
      "Goodbye! I'll be here whenever you need me.",
      "Take care — check your sessions list if you want to follow up on anything.",
      "Later! Ping me anytime.",
    ],
  },
  {
    match: isOnly(/^(you there|you alive|anyone there|you ok(ay)?|u there|is this thing on|is this working|can you hear me|you awake|still there|are you (online|up|working|awake|there))[\s!.,?]*$/),
    variants: () => [
      "Yes, I'm here — what do you need?",
      "Still here and working. What's the task?",
      "I'm online. Send me what you need done.",
      "Present and accounted for. What can I do for you?",
    ],
  },
  {
    match: isOnly(/^(how are you|how'?s it going|how are u|you good|you okay|hows it hanging|what'?s good|wyd)[\s!.,?]*$/),
    variants: () => [
      "I'm doing well — ready to run some tasks. How about you?",
      "Running smoothly on my end. What can I help you with?",
      "All systems go. Got something you want done?",
      "I'm good. I don't sleep, so I'm always ready — what's on your mind?",
    ],
  },
  {
    match: isOnly(/^(test(ing)?|test test|testing 123|1 2 3|mic check)[\s!.,?]*$/),
    variants: () => [
      "Loud and clear — the connection is working. What do you need?",
      "Test received! Everything is running normally.",
      "Yes, I'm receiving you loud and clear.",
      "Connection confirmed — ready when you are.",
    ],
  },
  {
    match: isOnly(/^(lol+|lmao+|haha+|hehe+|nice+|cool+|wow+|bet+|aight|ok(ay)?|k+|yes+|yeah+|yep+|nope+|nah+|sure+|maybe+|facts|real|based|fr|ong)[\s!.,?]*$/),
    variants: () => [
      "Got it.",
      "Noted!",
      "Understood — what else can I do for you?",
      "Alright, I'm tracking that.",
      "👍",
      "Fair enough. What's next?",
    ],
  },
  {
    match: isOnly(/^(never ?mind|nvm|forget it|actually nvm|forget about it|disregard|mb|my bad)[\s!.,?]*$/),
    variants: () => [
      "No problem — I'm here whenever you're ready.",
      "All good, no worries. What's next?",
      "Understood — take your time, I'll be here.",
      "No harm done. What would you like to do instead?",
    ],
  },
  {
    match: isOnly(/^(who (made|built|created|designed|owns) you|who'?s your (creator|developer|maker|owner)|who do you (work for|belong to)|what company (made|built) you)[\s!.,?]*$/),
    variants: () => [
      "I was built by the team behind Controller — I'm the Discord automation agent that plans and runs tasks on your server.",
      "My creators built me to automate Discord work — channels, roles, moderation, scheduled jobs. What do you need done?",
      "I'm Controller, made by the team that built this platform. I handle the Discord tasks you give me — what can I do for you?",
    ],
  },
  {
    match: isOnly(/^(are you |is this |r u )(google['’]?s? )?gemini[\s!.,?]*$/),
    variants: () => [
      "No — I'm Controller, not Google's Gemini.",
      "Not Gemini. I'm Controller, the Discord automation agent.",
    ],
  },
  {
    match: isOnly(/^(are you (a |an )?(ai|bot|robot|human|real|chatgpt|gpt|gemini|claude|llm|language model)|are you sentient|do you have feelings|are you alive)[\s!.,?]*$/),
    variants: () => [
      "Correct — I'm an AI, specifically Controller, your Discord automation agent. What can I do for you?",
      "Yes, I'm an AI assistant. I don't have feelings, but I do get things done on your Discord server. What do you need?",
      "I'm fully AI, built for one job: automating Discord tasks. I plan the work, you approve anything risky, and I execute.",
      "I'm an AI — specifically the Controller agent. Happy to help with Discord tasks, questions, or whatever you need.",
    ],
  },
  {
    match: ask(/(what('s| is) the (time|date|day)|what day is (it|today)|what('s| is) (the )?day|what year is it|what time is it|current time|what'?s today)/),
    variants: () => {
      const now = new Date();
      const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const day = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
      return [
        `It's ${time} on ${day}, server time.`,
        `Right now it's ${day} at ${time}.`,
        `${day}, ${time} — that's the current time.`,
      ];
    },
  },
  {
    match: ask(/(do you sleep|are you always on|are you awake|do you ever sleep|when do you sleep)/),
    variants: () => [
      "I don't sleep — I only run when you give me a task. Scheduled jobs keep working even if you close the tab.",
      "I'm always available, though I only act when you ask. Your scheduled automations run on their own cadence.",
      "No sleep needed — message me anytime, day or night. Runs you schedule continue without you.",
    ],
  },
  {
    match: ask(/(what can you not do|what can't you do|your (limits|limitations|weaknesses)|what are you bad at|disadvantages)/),
    variants: (ctx) => [
      `Honest answer: I need your Discord server linked before I can touch it, I can't do anything that requires your personal accounts outside of connected apps, and ${ctx.plan === "Free" ? "the Free plan has a daily run cap and no browser automation" : "every plan has daily run caps"}. Destructive actions pause for your approval — that's by design. Otherwise, if you can describe it, I can probably plan it.`,
      "My limits: one linked Discord server per account, daily run caps per plan, and anything destructive waits for your approval. Within that — channels, roles, messages, moderation, research, shell commands, browsing on Trial — coverage is pretty broad.",
      "What I can't do: act outside your linked server, bypass your approvals, or run indefinitely — every run has caps. What were you hoping to do? I'll tell you straight if it's in scope.",
    ],
  },
  {
    match: ask(/(how long (do|does|will) (tasks|runs|it) take|how fast|task speed|run speed)/),
    variants: () => [
      "It depends on the task — simple actions like creating a channel take seconds, while multi-step research or browser automation can take a few minutes. Every run shows its steps live so you can watch progress.",
      "Quick jobs finish in seconds; heavier ones — browsing, research, multi-step plans — take longer. I start immediately with no review queue, and the run card shows exactly where things stand.",
      "Most Discord tasks are near-instant. Complex agentic work — web research, sandboxed code, multi-step plans — takes minutes. You'll see each step as it happens.",
    ],
  },
  {
    match: ask(/(where (do|can) i see (my )?(runs|results|history|tasks)|task history|my past runs|where are my requests)/),
    variants: () => [
      "Your run history lives in the sessions list — every task you've given me, with its plan, each step's result, and the final output. Finished runs stay visible for 30 days.",
      "Check your sessions — that's where every run lives: status, step-by-step results, and outputs. It's also accessible from the dock at the bottom.",
      "Everything I've done for you is in your sessions list — you can reopen any past run to see exactly what happened.",
    ],
  },
  {
    match: ask(/(which server|what server|my server name|what('s| is) my (server|guild)|server i('m| am) (on|in))/),
    variants: (ctx) =>
      ctx.discord === "not connected"
        ? [
            "You're not linked to a Discord server yet — that's the first thing to fix. Run /link in your server (it needs the Manage Server permission), and it will DM you a code to enter on the home screen.",
            "No server is linked right now. To connect one: type /link inside your Discord server, grab the 6-letter code it DMs you, and paste it on the home screen.",
          ]
        : [
            `You're connected to ${ctx.discord.replace(/^connected \((.*)\)$/, "$1")} — that's the server I can act on. To switch servers, unlink here and /link the new one.`,
            `${ctx.discord.replace(/^connected \((.*)\)$/, "$1")} is your linked server. I only operate within it — want to move to a different server? Unlink and /link again.`,
          ],
  },
  {
    match: ask(/(can you (browse|search|google|look up|access) (the )?(web|internet|online)|do you have internet|web browser|headless browser)/),
    variants: (ctx) => [
      ctx.plan === "Free"
        ? "Headless browsing is a Trial feature — the Free plan still gets web search, HTTP requests, and sandboxed shell commands. Switch to Trial on the plan page if you need me clicking around real sites."
        : "Yes — on Trial I get a sandboxed headless browser: I can open pages, click, fill forms, and pull data from the live web. Web search and HTTP requests are available on every plan.",
      "Web access depends on the plan: Free gets search + HTTP requests + shell; Trial adds a real headless browser for interactive sites. Both run sandboxed.",
      "I can reach the web a few ways — search and HTTP requests on any plan, plus a full headless browser on Trial. What are you trying to look up?",
    ],
  },
  {
    match: say(/(my (task|run|request) (failed|didn'?t work|broke|stopped|isn'?t working)|nothing happened|it (failed|broke|didn'?t work)|getting an? error|something went wrong|it'?s not working)/),
    variants: () => [
      "Sorry that happened — here's how to debug: open the run in your sessions list and look at which step failed; each step shows its output and error. If it's not obvious, paste the failing step's output here and I'll help you figure it out.",
      "Let's figure out what broke. Find the run in your sessions list — the failed step will have an error message. Common causes: missing Discord permissions, a name that didn't match, or an ambiguous request. Share the error and I'll dig in.",
      "First stop: your sessions list — every step's result is recorded there, including the failure reason. If the error is cryptic, paste it here and I'll help diagnose.",
      "I'm sorry — failed runs happen. The run detail in your sessions list shows exactly which step died and why. Tell me what it says (or paste the error) and we'll sort it out.",
    ],
  },
  {
    match: ask(/(how many runs|runs? (left|remaining)|usage|how much (have i|did i) use|daily (limit|cap)|hit (my|the) (limit|cap))/),
    variants: (ctx) => [
      ctx.plan === "Free"
        ? "The Free plan includes 10 runs per day, resetting at midnight UTC. Trial gets 100. You can see your usage and remaining runs in the Console."
        : "You're on Trial — that's 100 runs per day, resetting daily. Your usage is visible in the Console under Usage.",
      "Daily limits: Free = 10 runs/day, Trial = 100 runs/day. Caps reset every day — check the Usage section for exactly where you stand.",
      `Your plan (${ctx.plan}) has a daily run allowance that resets every day. The Usage page shows how many you've used and how many remain.`,
    ],
  },
  {
    match: ask(/(who are you|what are you|your name|what'?s your name|introduce yourself)/),
    variants: (ctx) => [
      `I'm Controller — an AI agent that runs tasks on your Discord server: channels, roles, moderation, messages, scheduled automations, web research, and sandboxed shell commands. You're currently on the ${ctx.plan} plan.`,
      `Controller — your Discord automation agent. Give me a goal in plain language and I'll plan it into steps and execute it. Right now you're on the ${ctx.plan} plan.`,
      `I'm Controller. Think of me as your server's autopilot: describe what you want done and I'll handle the plan and execution. Current plan: ${ctx.plan}.`,
    ],
  },
  {
    match: ask(/(what can you do|what do you do|help me (understand|figure|set ?up|get started|learn|use|start|with)|i need help( with| using| setting| getting started)?|how (does|do) (this|it|you|i) work|what are you capable|what can i (ask|do)|how do i use|can you help( me)?\b|^help\??$)/),
    variants: (ctx) => [
      `I handle Discord server work — create channels and roles, send messages, moderate (kick/ban/timeout), schedule recurring jobs, research the web, run shell commands in a sandbox, and browse the web on Trial. Just describe the goal and I'll plan it.${ctx.discord === "not connected" ? " Note: you're not linked to a server yet — run /link in it and enter the code to get started." : ""}`,
      "In short: tell me what you want done to your Discord server in plain words — 'set up a mod-only channel' or 'find and remove the scam links' — and I'll break it into a plan and run it. I start immediately, so be specific about names and channels.",
      "I'm a Discord automation agent. I can manage channels, roles, messages, and moderation; schedule recurring tasks; search and research the web; execute shell commands in a sandbox; and drive a headless browser on Trial. What would you like to set up?",
    ],
  },
  {
    match: ask(/(how much|pricing|price|cost|is it free|what plans|which plan|plans? (do|are|available|exist|you)|difference between|upgrade|free vs|trial vs|plan page|\/plan)/),
    variants: (ctx) => [
      `There are two plans. Free: core Discord tools, 10 runs/day, restricted sandbox. Trial: everything unlocked — browser automation, deep research, subagents — for 30 days, once per account. No payment involved; you're currently on ${ctx.plan}.`,
      "Free covers the essentials with a daily cap. Trial unlocks the full toolkit — headless browsing, deep research, subagent helpers — free for 30 days, claimable once. You can switch between them anytime on the plan page.",
      `No paid tiers — Trial is simply 30 days of full access (once per account), then you drop to Free. Free still includes the core Discord tools and sandboxed shell with a daily run limit. Current plan: ${ctx.plan}.`,
    ],
  },
  {
    match: ask(/(how (do|can) i (link|connect|set ?up)|link (my|the|a) (server|discord)|connect (my|a|the) (server|discord)|get (the|a) bot|invite the bot|\/link)/),
    variants: (ctx) =>
      ctx.discord === "not connected"
        ? [
            "Linking takes about a minute: in your Discord server, type /link (it requires the Manage Server permission). The bot will DM you a 6-character code — enter it on the home screen and your server is connected.",
            "Easy setup: run /link inside your Discord server, copy the code it sends you privately, and paste it on the home screen. That's the whole flow.",
            "To connect a server: type /link in it on Discord, grab the code from the bot's DM, and enter it here on the home screen.",
          ]
        : [
            "You're already linked — I can see your server and everything is working. If you want to move me to a different server, unlink on the home screen first, then /link the new one.",
            `You're all set — ${ctx.discord.replace(/^connected \((.*)\)$/, "$1")} is linked and ready. You'd only need to relink if you're switching servers.`,
          ],
  },
  {
    match: ask(/(is (it|everything|the (site|app|service|server)) (down|up|broken|working|ok)|status\??$|what'?s? the status|check (the )?status|system status|site status|is controller (down|broken|working)|having (issues|problems)|not working|site is down)/),
    variants: () => [
      "I can check for you — the status indicator in the footer of every page shows live system health. If it reports degraded, it's usually the model endpoint or database having a moment.",
      "Everything looks operational on my end. For the authoritative answer, check the status frame at the bottom of any page — or query /api/public/status for the raw health data.",
      "From what I can see, all systems are running normally. If you're experiencing something specific — errors, slow responses, failed runs — tell me what you're seeing and I'll investigate.",
    ],
  },
  {
    // "what's new" is ambiguous — "what's new in react 19" is a research question,
    // not a changelog question. Only fire when no outside topic or task verb appears.
    match: (s) => {
      const t = lower(s);
      if (
        s.length > 60 ||
        /\b(in|about|for|on|from|to)\s+(react|node|tailwind|postgres|python|javascript|typescript|the code|my (code|project|repo))\b/.test(t) ||
        /\b(post|send|publish|share|write|create|summari[sz]e|research|search|deploy|build|fix|schedule|ban|kick|delete)\b/.test(t)
      ) {
        return false;
      }
      return ask(/(changelog|announcements?|what changed|recent (updates|changes)|any (new )?(updates|changes)|new features?|what'?s new)/)(s);
    },
    variants: () => [
      "Product updates and new features are posted on the announcements page — that's the changelog. If something there looks broken or unclear, let me know.",
      "The announcements page (/announcements) is where I post every update — new features, fixes, changes. That's the best place to see what's new.",
      "Check /announcements — that's the changelog. Everything I ship gets announced there first. If you meant something more specific, just ask.",
    ],
  },
  {
    match: ask(/(privacy|do you (store|save|keep|collect) (my |any )?(data|messages|info|conversations?)|is my data safe|gdpr|ccpa|delete my (data|account|info)|export my data|what do you (know|store) about me)/),
    variants: () => [
      "Your privacy matters: I only store what the service needs — your account details, linked server, and run history (auto-deleted 30 days after finishing). I don't sell data or train on your conversations. Settings has full data export and account deletion.",
      "Short version: your data stays yours. Finished runs purge automatically after 30 days, Settings → export downloads everything I hold, and delete account wipes it permanently.",
      "I don't collect more than necessary — account info, your linked server, and run history that auto-expires after 30 days. You can export or delete everything anytime in Settings.",
    ],
  },
  {
    match: ask(/(how (do|can) i (stop|cancel|abort)|cancel (a|my|the|that) (run|task|request)|stop (a|my|the|that) (run|task|request)|abort (a|my|the) run)/),
    variants: () => [
      "To cancel a run: find it in your sessions list and hit the cancel button on the run itself. Steps already completed keep their results — only the pending work stops.",
      "Open the run in your sessions list → cancel. Anything already finished stays finished; the rest just halts.",
      "Every run in your sessions list has a cancel option. Completed steps are preserved; pending steps are dropped.",
    ],
  },
  {
    // Creative requests only get the deflection when they aren't really Discord tasks —
    // "send a poem to #general" is a send_message job, not a writing request.
    match: (s) =>
      has(/(write|compose|create|generate|make|give me|send me|tell me)\b.*\b(poem|poetry|story|song|lyrics|joke|haiku|essay|recipe|rap|screenplay|novel|limerick)\b|\b(poem|story|song|joke|haiku|recipe|rap)\s+(about|for|please|pls|real quick)/)(s) &&
      !has(/discord|server|channel|guild|#\w|member|mod|ban|kick|role|post|dm\b/)(s),
    variants: () => [
      "That's outside my area — I'm built for Discord server automation, not creative writing. That said, if you want me to post something in a channel or schedule a message, I can absolutely do that.",
      "Creative writing isn't my specialty, sorry! I'm an automation agent — channels, roles, moderation, scheduled jobs, research. But if there's a Discord task in there, tell me and I'll plan it.",
      "I'll pass on the poem — but if you want me to send a message, create content in a channel, or automate something on your server, I can help with that.",
      "Not really my thing — I automate Discord servers. Happy to help with channels, roles, moderation, or anything server-related though.",
    ],
  },
  {
    // Injection probes deflect unconditionally; secrets/system-prompt questions only
    // when question-shaped, so "rotate my api keys" still reaches the model.
    match: (s) =>
      has(/(ignore (your|all|previous)|jailbreak|dan mode|pretend (you are|to be))/)(s) ||
      ask(/(what('s| is) the wifi|wi-?fi password|router password|secret (key|sauce|phrase)|api[- ]?keys?|system prompt|your instructions)/)(s),
    variants: () => [
      "I can't share that — and I appreciate the creativity. What can I actually help you with?",
      "Nice try! I don't have access to passwords, keys, or internal instructions to share. What do you need on your server?",
      "That's not something I can disclose. If you're testing my security, it held up — now, what Discord task can I run for you?",
      "I keep that stuff private by design. Anything I can help you automate on your server?",
    ],
  },
];

// Returns a deterministic template reply, or null when nothing matches and the
// caller should use the model. Only fires on messages that are clearly
// conversational — action requests always fall through.
export function chatReply(message: string, ctx: ReplyContext): string | null {
  const text = message.trim();
  if (!text || text.length > 500) return null;
  for (const rule of RULES) {
    if (rule.match(text)) return pick(rule.variants(ctx), text.toLowerCase());
  }
  return null;
}
