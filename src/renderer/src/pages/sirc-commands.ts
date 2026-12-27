import {
  parseChatChannelChanges, parseChatTarget,
  type ChatChannelChanges, type ChatMemberAction, type ChatMessageKind, type ChatRole,
} from "../../../shared/chat-contracts.js";

export type SircCommand =
  | { command: "send"; destination?: string; body: string; kind: ChatMessageKind }
  | { command: "join"; name: string; create: boolean; private: boolean }
  | { command: "part"; channel?: string; reason: string }
  | { command: "topic"; channel?: string; topic?: string }
  | { command: "names" | "bans"; channel?: string }
  | { command: "mode"; channel?: string; changes?: ChatChannelChanges }
  | { command: "member"; channel?: string; action: ChatMemberAction; operatorName: string; reason: string; role?: ChatRole }
  | { command: "whois" | "query"; operatorName: string }
  | { command: "away"; message: string }
  | { command: "search"; query: string; global: boolean }
  | { command: "help" | "clear" | "close" | "refresh" | "list" | "who" | "quit" };

export const SIRCCOMMAND_HELP = [
  "/join #channel · /create #channel [private] · /part [#channel] [reason]",
  "/list · /names [#channel] · /query operator · /msg destination message",
  "/me action · /notice destination message · //text sends a literal /text",
  "/topic [#channel] [topic] (use : to clear) · /mode [#channel] [+imptsl] [limit]",
  "/invite operator [#channel] · /kick [#channel] operator [reason]",
  "/ban [#channel] operator [reason] · /unban [#channel] operator · /bans [#channel]",
  "/op|deop|voice|devoice|owner operator [#channel] · /mode [#channel] +/-ovb operator · +q transfers ownership",
  "/who · /whois operator · /away [message] (empty clears away status)",
  "/lastlog text (current conversation) · /search text (all accessible conversations)",
  "/refresh · /clear (local transcript) · /close (conversation) · /quit (close chat window; keep server connected) · /help",
  'Quote operator names containing spaces, for example /msg "Alice Smith" hello.',
] as const;

/** Reads command arguments without interpreting the trailing message as shell syntax. */
class Arguments {
  private offset = 0;
  constructor(private readonly source: string) {}
  remaining(): string { return this.source.slice(this.offset).replace(/^\s+/u, ""); }
  next(): string | undefined {
    while (/\s/u.test(this.source[this.offset] ?? "") && this.offset < this.source.length) this.offset++;
    if (this.offset >= this.source.length) return undefined;
    let value = "";
    const quote = this.source[this.offset];
    if (quote === '"' || quote === "'") {
      this.offset++;
      while (this.offset < this.source.length) {
        const char = this.source[this.offset++]!;
        if (char === quote) {
          if (this.offset < this.source.length && !/\s/u.test(this.source[this.offset]!)) throw new Error("Separate quoted arguments with a space");
          return value;
        }
        if (char === "\\" && (this.source[this.offset] === quote || this.source[this.offset] === "\\")) value += this.source[this.offset++]!;
        else value += char;
      }
      throw new Error("Close the quoted operator name");
    }
    while (this.offset < this.source.length && !/\s/u.test(this.source[this.offset]!)) value += this.source[this.offset++]!;
    return value;
  }
  end(usage: string): void { if (this.remaining()) throw new Error(`Usage: ${usage}`); }
  channel(): { channel?: string } {
    return this.remaining().startsWith("#") ? { channel: channelName(this.next()!) } : {};
  }
  tail(): string { const value = this.remaining(); this.offset = this.source.length; return value.startsWith(":") ? value.slice(1) : value; }
}

function channelName(value: string | undefined): string {
  if (!value || !/^#[a-z0-9_-]{1,63}$/iu.test(value)) throw new Error("Enter a channel name starting with # (letters, numbers, underscores or hyphens)");
  return value.toLowerCase();
}
function operatorName(value: string | undefined): string {
  try { return parseChatTarget({ operatorName: value }).operatorName!; }
  catch { throw new Error("Enter an operator name; quote names containing spaces"); }
}
function boundedText(value: string, label: string, max: number, empty = false, multiline = false): string {
  const bytes = new TextEncoder().encode(value);
  if ((!empty && !value.trim()) || bytes.length > max || new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) !== value ||
      (multiline ? /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u : /[\u0000-\u001f\u007f-\u009f]/u).test(value)) {
    throw new Error(`${label} must ${empty ? "" : "contain text and "}fit within ${max} UTF-8 bytes`);
  }
  return value;
}
function message(body: string, kind: ChatMessageKind, destination?: string): SircCommand {
  return { command: "send", ...(destination === undefined ? {} : { destination }), body: boundedText(body, "Message", 4096, false, true), kind };
}

function parseMode(args: Arguments): SircCommand {
  const selected = args.channel();
  const flags = args.next();
  if (!flags) return { command: "mode", ...selected };
  if (!/^[+-][imptslovbq+-]+$/u.test(flags)) throw new Error("Supported channel modes: i m p s t l; member modes: o v b q");
  const modes: { flag: string; enabled: boolean }[] = [];
  let enabled = true;
  for (const flag of flags) {
    if (flag === "+" || flag === "-") enabled = flag === "+";
    else modes.push({ flag, enabled });
  }
  if (!modes.length) throw new Error("Supply a channel mode");
  const member = modes.find(mode => "ovbq".includes(mode.flag));
  if (member) {
    if (modes.length !== 1) throw new Error("Apply one member mode at a time, separately from channel settings");
    const name = args.next();
    if (member.flag === "b" && member.enabled && name === undefined) return { command: "bans", ...selected };
    if (member.flag === "q" && !member.enabled) throw new Error("Ownership can only be transferred with +q");
    const operator = operatorName(name);
    args.end("/mode [#channel] +/-ovb operator, or +q operator");
    return { command: "member", ...selected, operatorName: operator, reason: "",
      ...(member.flag === "b" ? { action: member.enabled ? "ban" as const : "unban" as const } : {
        action: "role", role: member.flag === "q" ? 3 : !member.enabled ? 0 : member.flag === "o" ? 2 : 1,
      }),
    };
  }
  const changes: ChatChannelChanges = {};
  for (const { flag, enabled: value } of modes) {
    switch (flag) {
      case "i": changes.inviteOnly = value; break;
      case "m": changes.moderated = value; break;
      case "p": case "s": changes.private = value; break;
      case "t": changes.topicRestricted = value; break;
      case "l": {
        const limit = value ? args.next() : "0";
        if (limit === undefined || !/^(0|[1-9][0-9]*)$/u.test(limit) || (value && Number(limit) < 1) || Number(limit) > 1000) throw new Error("Use +l with a member limit of 1–1000, or -l to reset");
        changes.memberLimit = Number(limit);
        break;
      }
    }
  }
  args.end("/mode [#channel] +/-imptsl [limit]");
  return { command: "mode", ...selected, changes: parseChatChannelChanges(changes) };
}

export function parseSircCommand(input: string): SircCommand {
  if (!input.startsWith("/")) return message(input, 0);
  if (input.startsWith("//")) return message(input.slice(1), 0);
  const match = /^\/([^\s]+)(?:\s+([\s\S]*))?$/u.exec(input);
  if (!match) throw new Error("Type /help to see chat commands");
  const name = match[1]!.toLowerCase();
  const args = new Arguments(match[2] ?? "");
  switch (name) {
    case "help": case "clear": case "close": case "refresh": case "list": case "who": case "quit":
      args.end(`/${name}`); return { command: name };
    case "join": case "create": {
      const channel = channelName(args.next());
      const visibility = args.next();
      if (visibility !== undefined && (name !== "create" || visibility.toLowerCase() !== "private")) throw new Error(`Usage: /${name} #channel${name === "create" ? " [private]" : ""}`);
      args.end(`/${name} #channel${name === "create" ? " [private]" : ""}`);
      return { command: "join", name: channel, create: name === "create", private: visibility !== undefined };
    }
    case "part": return { command: "part", ...args.channel(), reason: boundedText(args.tail(), "Reason", 512, true) };
    case "topic": {
      const selected = args.channel();
      return args.remaining() ? { command: "topic", ...selected, topic: boundedText(args.tail(), "Topic", 512, true) } : { command: "topic", ...selected };
    }
    case "names": case "bans": {
      const selected = args.channel(); args.end(`/${name} [#channel]`); return { command: name, ...selected };
    }
    case "query": case "whois": {
      const operator = operatorName(args.next()); args.end(`/${name} operator`); return { command: name, operatorName: operator };
    }
    case "msg": case "notice": {
      const destination = args.next();
      return message(args.tail(), name === "notice" ? 1 : 0, destination?.startsWith("#") ? channelName(destination) : operatorName(destination));
    }
    case "say": return message(args.tail(), 0);
    case "me": case "action": return message(args.tail(), 2);
    case "away": return { command: "away", message: boundedText(args.tail(), "Away message", 512, true) };
    case "search": case "lastlog": return { command: "search", query: boundedText(args.tail(), "Search", 512, false, true), global: name === "search" };
    case "invite": case "op": case "deop": case "voice": case "devoice": case "owner": {
      const operator = operatorName(args.next()); const selected = args.channel(); args.end(`/${name} operator [#channel]`);
      return { command: "member", ...selected, operatorName: operator, reason: "", ...(name === "invite" ? { action: "invite" } : {
        action: "role", role: name === "owner" ? 3 : name === "op" ? 2 : name === "voice" ? 1 : 0,
      }) };
    }
    case "kick": case "ban": case "unban": {
      const selected = args.channel(); const operator = operatorName(args.next());
      if (name === "unban") args.end("/unban [#channel] operator");
      return { command: "member", ...selected, action: name, operatorName: operator, reason: boundedText(args.tail(), "Reason", 512, true) };
    }
    case "mode": return parseMode(args);
    default: throw new Error(`Unknown command /${name}. Type /help for supported commands.`);
  }
}
