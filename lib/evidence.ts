// What counts as evidence in a P2P dispute. Shown to traders when they upload and to arbiters when they decide.
export const EVIDENCE = [
  { kind: "bank_statement", label: "Bank statement PDF or bank app export", strength: "Strong" },
  { kind: "transfer_receipt", label: "Transfer receipt with a reference number", strength: "OK" },
  { kind: "chat_screenshot", label: "Chat screenshot", strength: "Supporting only: never enough on its own" },
] as const;

export const evidenceLabel = (kind: string) => EVIDENCE.find((e) => e.kind === kind)?.label ?? kind;

export const ARBITER_RULES = [
  "Decide on the bank evidence. A bank statement or bank app export showing the exact amount arriving is strong proof.",
  "A transfer receipt counts only if it has a reference number you can match.",
  "Chat screenshots support a story but are never enough alone: they are easy to fake.",
  "Never judge a trade involving yourself or anyone you know.",
  "Decide within 48 hours; the vote closes after that.",
  "2 of 3 arbiters must agree (3 of 5 once there are five).",
];
