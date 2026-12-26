// Icon path data and the small icon/idea components shared across Console views.

export const ICON = {
  chat: ["M7.9 20A9 9 0 1 0 4 16.1L2 22z", "M8 10.5h8", "M8 14h5"],
  prompt: ["M4.2 5.6C4 4.4 5.2 3.6 6.3 4.2l8.9 4.8c1.2.6 1.2 2.4 0 3l-8.9 4.8c-1.1.6-2.3-.2-2.1-1.4.3-1.6 2.3-3.2 2.3-4.9S4.5 7.2 4.2 5.6z", "M13 20h8"],
  repeat: ["M17 2l4 4-4 4", "M3 11v-1a4 4 0 0 1 4-4h14", "M7 22l-4-4 4-4", "M21 13v1a4 4 0 0 1-4 4H3"],
  history: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5", "M12 7v5l3 2"],
  plus: ["M12 5v14M5 12h14"],
  search: ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z", "M20 20l-4-4"],
  bell: ["M6 9a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7z", "M10 20a2 2 0 0 0 4 0"],
  sidebar: ["M4 5h16v14H4z", "M9 5v14"],
  bolt: ["M13 3L5 13h6l-1 8 8-10h-6z"],
  shapes: ["M12 3l3.5 6h-7z", "M4 14h6v6H4z", "M17 14.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  laptop: ["M5 6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v9H5z", "M2.5 18.5h19", "M10 8.5v2", "M14 8.5v2"],
  plug: ["M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0V8zM12 17v4"],
  monitor: ["M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z", "M8 21h8", "M12 17v4", "M9.5 10.5h.01", "M14.5 10.5h.01"],
  down: ["M6 9l6 6 6-6"],
  right: ["M9 6l6 6-6 6"],
  back: ["M15 6l-6 6 6 6"],
  external: ["M7 17L17 7M8 7h9v9"],
  mic: ["M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z", "M5 11a7 7 0 0 0 14 0", "M12 18v3"],
  up: ["M12 19V5", "M5 12l7-7 7 7"],
  hash: ["M5 9h14M5 15h14M10 4L8 20M16 4l-2 16"],
  shuffle: ["M16 3h5v5", "M4 20L21 3", "M21 16v5h-5", "M15 15l6 6", "M4 4l5 5"],
  clock: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 7v5l3 2"],
  checklist: ["M9 6h11M9 12h11M9 18h11", "M3.5 6l1.5 1.5L7 5M3.5 12l1.5 1.5L7 11M3.5 18l1.5 1.5L7 17"],
  calendar: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4M16 3v4"],
  code: ["M8 8l-4 4 4 4", "M16 8l4 4-4 4", "M13.5 6l-3 12"],
  doc: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5"],
  grid: ["M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
  rows: ["M4 5h16v5H4zM4 14h16v5H4z"],
  filter: ["M4 7h16M7 12h10M10 17h4"],
  x: ["M6 6l12 12M18 6L6 18"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  menu: ["M4 7h16M4 12h16M4 17h16"],
  folder: ["M3 6a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"],
  paperclip: ["M20 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"],
  globe: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18", "M12 3c2.6 2.4 4 5.5 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.5-4-9s1.4-6.6 4-9z"],
  pencil: ["M4 20h4L19 9l-4-4L4 16z", "M13.5 6.5l4 4"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13", "M10 11v6M14 11v6"],
  sparkle: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"],
}

export const ic = (paths: string[], cls?: string) => (
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {paths.map((d) => (
      <path d={d} />
    ))}
  </svg>
)

export const AUTO_IDEAS: { icon: string[]; title: string; text: string; prompt: string }[] = [
  { icon: ICON.code, title: "Dependency version tracker", text: "Monitor the latest stable versions of the tools your project uses.", prompt: "every Monday at 9am: check the latest stable versions of Node.js, TypeScript and React and tell me what changed" },
  { icon: ICON.doc, title: "Tech news digest", text: "Get a short summary of the day's most important tech news.", prompt: "every day at 9am: search the web for the top tech news and summarise it in five bullets" },
  { icon: ICON.checklist, title: "Weekly planning brief", text: "Start the week with a prioritised plan and open questions.", prompt: "every Monday at 8am: write a short plan for my week with three priorities and open questions" },
  { icon: ICON.globe, title: "Competitor watch", text: "Track what a competitor published or changed this week.", prompt: "every Friday at 4pm: search the web for new announcements from my main competitors and summarise them" },
  { icon: ICON.sparkle, title: "Morning briefing", text: "A quick brief on the weather, news and your day.", prompt: "every day at 7am: give me a short morning briefing with the top news and one idea to try today" },
  { icon: ICON.clock, title: "End-of-day recap", text: "Wrap up what happened and what is still open.", prompt: "every day at 6pm: write a short end-of-day recap template I can fill in" },
]
