import type { ChatEvent } from "../../../shared/chat-contracts";

interface LocalLine { id: number; time: number; text: string; error?: boolean }
export function sircTimeline(events: readonly ChatEvent[], lines: readonly LocalLine[]) {
  return [
    ...events.map(event => ({ kind: "event" as const, event, time: Number(event.createdAt), key: `event-${event.id}` })),
    ...lines.map(line => ({ kind: "local" as const, line, time: line.time, key: `local-${line.id}` })),
  ].sort((left, right) => left.time - right.time);
}

/** IRC punctuation is presentation only; the server retains the original text. */
export function eventText(event: ChatEvent): string {
  const actor = event.actorName;
  const target = event.targetName;
  switch (event.type) {
    case 0: return event.messageKind === 2 ? `* ${actor} ${event.body}` : event.messageKind === 1 ? `-${actor}- ${event.body}` : `<${actor}> ${event.body}`;
    case 1: return `* ${actor} has joined the channel`;
    case 2: return `* ${actor} has left${event.body ? " (" + event.body + ")" : ""}`;
    case 3: return `* ${actor} changed the topic to: ${event.body}`;
    case 4: return `* ${actor} changed channel modes${event.body ? ": " + event.body : ""}`;
    case 5: return `* ${actor} changed ${target}'s role to ${["member", "voice", "operator", "owner"][event.role] ?? event.role}`;
    case 6: return `* ${actor} invited ${target}`;
    case 7: return `* ${target} was kicked by ${actor}${event.body ? " (" + event.body + ")" : ""}`;
    case 8: return `* ${actor} banned ${target}${event.body ? ": " + event.body : ""}`;
    case 9: return `* ${actor} removed the ban on ${target}`;
    case 10: return `* ${actor} ${event.body ? "is away: " + event.body : "is back"}`;
    case 11: return `* ${actor} created the channel`;
    default: return `* ${actor}${event.body ? ": " + event.body : ""}`;
  }
}

export function nickColor(name: string): number {
  let hash = 0;
  for (const character of name) hash = (Math.imul(hash, 31) + character.codePointAt(0)!) | 0;
  return Math.abs(hash % 8);
}

function quoteArgument(name: string) {
  return /[\s"'\\]/u.test(name) ? JSON.stringify(name) : name;
}

interface CompletionTargets {
  nicknames: string[];
  channels?: string[];
  recentQueries?: string[];
}

/** An offset of zero selects the first match, -1 the last. Always use the original prefix. */
export function completeChatInput(value: string, cursor: number,
  { nicknames, channels = [], recentQueries = [] }: CompletionTargets, offset = 0): { value: string; cursor: number } | undefined {
  if (!value && recentQueries.length) {
    const text = "/msg " + quoteArgument(recentQueries.at(offset % recentQueries.length)!) + " ";
    return { value: text, cursor: text.length };
  }
  const start = value.slice(0, cursor).search(/[^\s]*$/u);
  const prefix = value.slice(start, cursor).toLocaleLowerCase();
  if (!prefix || prefix.startsWith("/")) return;
  const channel = prefix.startsWith("#");
  const names = channel ? channels : nicknames;
  const candidates = [...new Set(names.filter(name => name.toLocaleLowerCase().startsWith(prefix)))].sort();
  if (!candidates.length) return;
  const completion = candidates.at(offset % candidates.length)!;
  const commandArgument = value.startsWith("/") && start > 0;
  const name = commandArgument ? quoteArgument(completion) : completion;
  const text = name + (start === 0 && !channel ? ":" : "") + (/^\s/u.test(value.slice(cursor)) ? "" : " ");
  return { value: value.slice(0, start) + text + value.slice(cursor), cursor: start + text.length };
}
