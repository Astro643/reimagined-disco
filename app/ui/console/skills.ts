// Built-in skills: saved instructions that are loaded into the message box, so the person can read and edit them.
export const SKILLS = [
  { name: "Research brief", text: "Answer a question with sources.", prompt: "Research the topic below. Use several reliable sources, link each one, give the answer first, then the key evidence and what is still uncertain.\nTopic: " },
  { name: "Compare options", text: "Weigh choices side by side.", prompt: "Compare the options below. Check current prices and features, show a short table, then recommend one and say what you give up by choosing it.\nOptions and what matters to me: " },
  { name: "Debug an error", text: "Find the cause before fixing.", prompt: "Debug the problem below. Explain the likely cause, say how to confirm it, then give the smallest fix.\nError and context: " },
  { name: "Weekly plan", text: "Turn goals into a week.", prompt: "Plan my week from the goals below: three priorities, a day-by-day outline, and any open questions.\nGoals: " },
]
