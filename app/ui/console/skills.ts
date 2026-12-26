// Built-in skills: equipped by name, with the instructions added on the server so the message box stays the person's own.
export const SKILLS = [
  { name: "Research brief", text: "Answer a question with sources.", prompt: "Research the topic. Use several reliable sources, link each one, give the answer first, then the key evidence and what is still uncertain." },
  { name: "Compare options", text: "Weigh choices side by side.", prompt: "Compare the options. Check current prices and features, show a short table, then recommend one and say what is given up by choosing it." },
  { name: "Debug an error", text: "Find the cause before fixing.", prompt: "Explain the likely cause of the problem, say how to confirm it, then give the smallest fix." },
  { name: "Weekly plan", text: "Turn goals into a week.", prompt: "Turn the goals into a week: three priorities, a day-by-day outline, and any open questions." },
  { name: "Summarize", text: "Get the main points fast.", prompt: "Summarize the material in a few plain sentences, then list decisions, dates and next steps if there are any." },
  { name: "Improve writing", text: "Clearer, same voice.", prompt: "Rewrite the text to be clearer and shorter while keeping its meaning and voice, then note the main changes briefly." },
  { name: "Draft an email", text: "A ready-to-send draft.", prompt: "Write a short, polite email with a subject line. Do not invent facts; mark anything missing in brackets." },
  { name: "Review code", text: "Bugs and risks first.", prompt: "Review the code. List bugs and security risks first, most serious first, each with a suggested fix." },
  { name: "Write tests", text: "Cover the edge cases.", prompt: "Write focused tests for the code, covering normal use, edge cases and failures, in the project's existing test style." },
  { name: "Explain simply", text: "Plain words and an example.", prompt: "Explain the subject in plain words for a newcomer, with one concrete example." },
]

export function skillInstructions(name: unknown): string {
  return SKILLS.find((s) => s.name === name)?.prompt ?? ""
}
