import type { ChatEvent, ChatTarget } from "../../../shared/chat-contracts";

export function conversationKey(target: ChatTarget): string {
  return target.channelId ? "channel:" + target.channelId : "dm:" + target.operatorName;
}

export function mergeChatEvents(previous: ChatEvent[], incoming: ChatEvent[]): ChatEvent[] {
  const events = new Map(previous.map(event => [event.id, event]));
  for (const event of incoming) if (event.id !== "0") events.set(event.id, event);
  return [...events.values()].sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
}
