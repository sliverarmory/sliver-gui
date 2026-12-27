/** Chat identities and cursors preserve the server's case and 64-bit decimal values. */
export type ChatTarget = { channelId: string; operatorName?: never } | { operatorName: string; channelId?: never };
export interface ChatConnectionInput { connectionEpoch: number; connectionIncarnation: number }
export interface ChatPageInput extends ChatConnectionInput { afterName?: string; limit?: number }
export interface ChatChannelInput extends ChatConnectionInput { channelId: string }
export interface ChatHistoryInput extends ChatConnectionInput { target: ChatTarget; afterId?: string; beforeId?: string; limit?: number }
export type ChatMessageKind = 0 | 1 | 2;
export type ChatRole = 0 | 1 | 2 | 3;
export interface ChatSendInput extends ChatConnectionInput { target: ChatTarget; body: string; kind?: ChatMessageKind }
export interface ChatMarkReadInput extends ChatConnectionInput { target: ChatTarget; throughId: string }
export interface ChatCreateChannelInput extends ChatConnectionInput { name: string; topic?: string; private?: boolean; inviteOnly?: boolean }
export interface ChatChannelChanges { topic?: string; private?: boolean; inviteOnly?: boolean; moderated?: boolean; topicRestricted?: boolean; memberLimit?: number }
export interface ChatUpdateChannelInput extends ChatChannelInput { changes: ChatChannelChanges }
export interface ChatPartChannelInput extends ChatChannelInput { reason?: string }
export type ChatMemberAction = "invite" | "kick" | "ban" | "unban" | "role";
export interface ChatMemberInput extends ChatChannelInput { action: ChatMemberAction; operatorName: string; reason?: string; role?: ChatRole }
export interface ChatPresenceInput extends ChatConnectionInput { operatorName?: string }
export interface ChatAwayInput extends ChatConnectionInput { message: string }
export interface ChatSearchInput extends ChatConnectionInput { query: string; target?: ChatTarget; actorName?: string; afterTime?: string; beforeTime?: string; beforeId?: string; limit?: number }
export interface ChatPresence { operatorName: string; online: boolean; awayMessage: string }
export interface ChatBan { operatorName: string; actorName: string; reason: string; createdAt: string }
export interface ChatBans { bans: ChatBan[] }
export interface ChatSearchResults { events: ChatEvent[]; hasMore: boolean; nextBeforeId: string }
export interface ChatReadState { channelId: string; operatorName: string; lastReadId: string; unreadCount: string; lastEventId: string }
export interface ChatMember { operatorName: string; role: number; joinedAt: string }
export interface ChatChannel {
  id: string; name: string; topic: string; private: boolean; inviteOnly: boolean; moderated: boolean;
  topicRestricted: boolean; memberLimit: number; createdAt: string; members: ChatMember[];
  lastEventId: string; readState?: ChatReadState;
}
export interface ChatEvent {
  id: string; type: number; channelId: string; actorName: string; targetName: string; body: string;
  messageKind: number; createdAt: string; role: number; readState?: ChatReadState;
}
export interface ChatDM { operatorName: string; lastEventId: string; readState?: ChatReadState }
export interface ChatChannelsPage { channels: ChatChannel[]; nextName: string }
export interface ChatDMsPage { conversations: ChatDM[]; nextName: string }
export interface ChatHistory { events: ChatEvent[]; hasMore: boolean; readState?: ChatReadState }
export interface ChatOpenState { operatorName: string; defaultChannel?: ChatChannel; notice: string }
export const CHAT_MESSAGE_MAX_BYTES = 4096;

function record(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))) {
    throw new TypeError("Invalid chat input");
  }
  return input as Record<string, unknown>;
}
function text(value: unknown, label: string, maxBytes: number, multiline = false, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || new TextEncoder().encode(value).byteLength > maxBytes ||
      (new TextDecoder("utf-8", { ignoreBOM: true }).decode(new TextEncoder().encode(value)) !== value) || (multiline ? /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u : /[\u0000-\u001f\u007f-\u009f]/u).test(value)) {
    throw new TypeError(`Invalid ${label}`);
  }
  return value;
}
function cursor(value: unknown): string {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,18})$/u.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new TypeError("Chat cursor must be a decimal string from 0 through 9223372036854775807");
  }
  return value;
}
function channelId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value) || value === "00000000-0000-0000-0000-000000000000") {
    throw new TypeError("Invalid chat channel ID");
  }
  return value;
}
function channelName(value: unknown, lowercase = false): string {
  if (typeof value !== "string" || !(lowercase ? /^#[a-z0-9_-]{1,63}$/u : /^#[a-z0-9_-]{1,63}$/iu).test(value)) {
    throw new TypeError("Channel name must start with # and contain 1–63 letters, numbers, underscores or hyphens");
  }
  return value;
}
function connection(input: Record<string, unknown>): ChatConnectionInput {
  const { connectionEpoch, connectionIncarnation } = input;
  if (typeof connectionEpoch !== "number" || !Number.isSafeInteger(connectionEpoch) || connectionEpoch < 1 ||
      typeof connectionIncarnation !== "number" || !Number.isSafeInteger(connectionIncarnation) || connectionIncarnation < 1) {
    throw new TypeError("Invalid chat connection identity");
  }
  return { connectionEpoch, connectionIncarnation };
}
function limit(value: unknown): number {
  if (value === undefined) return 50;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 200) throw new TypeError("Chat page limit must be 1–200");
  return value;
}
const connectionKeys = ["connectionEpoch", "connectionIncarnation"];
export function parseChatConnectionInput(input: unknown): ChatConnectionInput {
  return connection(record(input, connectionKeys));
}
export function parseChatTarget(input: unknown): ChatTarget {
  const value = record(input, ["channelId", "operatorName"]);
  if ((value["channelId"] !== undefined) === (value["operatorName"] !== undefined)) throw new TypeError("Select exactly one chat conversation");
  return value["channelId"] !== undefined ? { channelId: channelId(value["channelId"]) } : { operatorName: text(value["operatorName"], "operator name", 128) };
}
export function parseChatPageInput(input: unknown, channels = false): ChatPageInput {
  const value = record(input, [...connectionKeys, "afterName", "limit"]);
  return { ...connection(value), ...(value["afterName"] === undefined ? {} : { afterName: value["afterName"] === "" ? "" : channels ? channelName(value["afterName"], true) : text(value["afterName"], "operator name", 128) }), ...(value["limit"] === undefined ? {} : { limit: limit(value["limit"]) }) };
}
export function parseChatChannelInput(input: unknown): ChatChannelInput {
  const value = record(input, [...connectionKeys, "channelId"]);
  return { ...connection(value), channelId: channelId(value["channelId"]) };
}
export function parseChatHistoryInput(input: unknown): ChatHistoryInput {
  const value = record(input, [...connectionKeys, "target", "afterId", "beforeId", "limit"]);
  const afterId = value["afterId"] === undefined ? undefined : cursor(value["afterId"]);
  const beforeId = value["beforeId"] === undefined ? undefined : cursor(value["beforeId"]);
  if (afterId && afterId !== "0" && beforeId && beforeId !== "0") throw new TypeError("Chat history cursors are mutually exclusive");
  return { ...connection(value), target: parseChatTarget(value["target"]), ...(afterId === undefined ? {} : { afterId }), ...(beforeId === undefined ? {} : { beforeId }), limit: limit(value["limit"]) };
}
export function parseChatSendInput(input: unknown): ChatSendInput {
  const value = record(input, [...connectionKeys, "target", "body", "kind"]);
  if (value["kind"] !== undefined && ![0, 1, 2].includes(value["kind"] as number)) throw new TypeError("Invalid chat message kind");
  return { ...connection(value), target: parseChatTarget(value["target"]), body: text(value["body"], "chat message", CHAT_MESSAGE_MAX_BYTES, true), ...(value["kind"] === undefined ? {} : { kind: value["kind"] as ChatMessageKind }) };
}

export function parseChatPartChannelInput(input: unknown): ChatPartChannelInput {
  const value = record(input, [...connectionKeys, "channelId", "reason"]);
  return { ...connection(value), channelId: channelId(value["channelId"]), ...(value["reason"] === undefined ? {} : { reason: text(value["reason"], "chat reason", 512, false, true) }) };
}

export function parseChatChannelChanges(input: unknown): ChatChannelChanges {
  const value = record(input, ["topic", "private", "inviteOnly", "moderated", "topicRestricted", "memberLimit"]);
  const changes: ChatChannelChanges = {};
  if (value["topic"] !== undefined) changes.topic = text(value["topic"], "channel topic", 512, false, true);
  for (const key of ["private", "inviteOnly", "moderated", "topicRestricted"] as const) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== "boolean") throw new TypeError("Invalid channel setting");
    changes[key] = value[key];
  }
  if (value["memberLimit"] !== undefined) {
    if (typeof value["memberLimit"] !== "number" || !Number.isInteger(value["memberLimit"]) || value["memberLimit"] < 0 || value["memberLimit"] > 1000) {
      throw new TypeError("Member limit must be 0–1000");
    }
    changes.memberLimit = value["memberLimit"];
  }
  if (!Object.keys(changes).length) throw new TypeError("Select at least one channel setting");
  return changes;
}

export function parseChatUpdateChannelInput(input: unknown): ChatUpdateChannelInput {
  const value = record(input, [...connectionKeys, "channelId", "changes"]);
  return { ...connection(value), channelId: channelId(value["channelId"]), changes: parseChatChannelChanges(value["changes"]) };
}

export function parseChatMemberInput(input: unknown): ChatMemberInput {
  const value = record(input, [...connectionKeys, "channelId", "action", "operatorName", "reason", "role"]);
  if (!["invite", "kick", "ban", "unban", "role"].includes(value["action"] as string)) throw new TypeError("Invalid chat member action");
  if (value["action"] === "role" ? ![0, 1, 2, 3].includes(value["role"] as number) : value["role"] !== undefined) throw new TypeError("Invalid member role");
  return {
    ...connection(value), channelId: channelId(value["channelId"]), action: value["action"] as ChatMemberAction,
    operatorName: text(value["operatorName"], "operator name", 128),
    ...(value["reason"] === undefined ? {} : { reason: text(value["reason"], "chat reason", 512, false, true) }),
    ...(value["role"] === undefined ? {} : { role: value["role"] as ChatRole }),
  };
}

export function parseChatPresenceInput(input: unknown): ChatPresenceInput {
  const value = record(input, [...connectionKeys, "operatorName"]);
  return { ...connection(value), ...(value["operatorName"] === undefined ? {} : { operatorName: text(value["operatorName"], "operator name", 128, false, true) }) };
}

export function parseChatAwayInput(input: unknown): ChatAwayInput {
  const value = record(input, [...connectionKeys, "message"]);
  return { ...connection(value), message: text(value["message"], "away message", 512, false, true) };
}

export function parseChatSearchInput(input: unknown): ChatSearchInput {
  const value = record(input, [...connectionKeys, "query", "target", "actorName", "afterTime", "beforeTime", "beforeId", "limit"]);
  function timestamp(input: unknown): string {
    const result = cursor(input);
    if (BigInt(result) > 253402300799999n) throw new TypeError("Invalid chat search time");
    return result;
  }
  const afterTime = value["afterTime"] === undefined ? undefined : timestamp(value["afterTime"]);
  const beforeTime = value["beforeTime"] === undefined ? undefined : timestamp(value["beforeTime"]);
  if (beforeTime && beforeTime !== "0" && BigInt(afterTime ?? "0") >= BigInt(beforeTime)) throw new TypeError("Chat search start must precede its end");
  return {
    ...connection(value), query: text(value["query"], "search query", 512, true),
    ...(value["target"] === undefined ? {} : { target: parseChatTarget(value["target"]) }),
    ...(value["actorName"] === undefined ? {} : { actorName: text(value["actorName"], "operator name", 128, false, true) }),
    ...(afterTime === undefined ? {} : { afterTime }), ...(beforeTime === undefined ? {} : { beforeTime }),
    ...(value["beforeId"] === undefined ? {} : { beforeId: cursor(value["beforeId"]) }), limit: limit(value["limit"]),
  };
}
export function parseChatMarkReadInput(input: unknown): ChatMarkReadInput {
  const value = record(input, [...connectionKeys, "target", "throughId"]);
  return { ...connection(value), target: parseChatTarget(value["target"]), throughId: cursor(value["throughId"]) };
}
export function parseChatCreateChannelInput(input: unknown): ChatCreateChannelInput {
  const value = record(input, [...connectionKeys, "name", "topic", "private", "inviteOnly"]);
  for (const key of ["private", "inviteOnly"]) if (value[key] !== undefined && typeof value[key] !== "boolean") throw new TypeError("Invalid channel setting");
  return {
    ...connection(value), name: channelName(value["name"]),
    ...(value["topic"] === undefined ? {} : { topic: text(value["topic"], "channel topic", 512, false, true) }),
    ...(value["private"] === undefined ? {} : { private: value["private"] as boolean }),
    ...(value["inviteOnly"] === undefined ? {} : { inviteOnly: value["inviteOnly"] as boolean }),
  };
}
