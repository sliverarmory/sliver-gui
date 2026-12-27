import type { chatpb } from "sliver-script";
import type { ChatChannel, ChatEvent, ChatPresence, ChatReadState } from "../shared/chat-contracts.js";

export function chatPresence(presence: chatpb.ChatPresence): ChatPresence {
  return { operatorName: presence.OperatorName, online: presence.Online, awayMessage: presence.AwayMessage };
}

export function chatReadState(state: chatpb.ChatReadState): ChatReadState {
  return { channelId: state.ChannelID, operatorName: state.OperatorName, lastReadId: state.LastReadID, unreadCount: state.UnreadCount, lastEventId: state.LastEventID };
}
export function chatChannel(channel: chatpb.ChatChannel): ChatChannel {
  return {
    id: channel.ID, name: channel.Name, topic: channel.Topic, private: channel.Private,
    inviteOnly: channel.InviteOnly, moderated: channel.Moderated, topicRestricted: channel.TopicRestricted,
    memberLimit: channel.MemberLimit, createdAt: channel.CreatedAt,
    members: channel.Members.map(member => ({ operatorName: member.OperatorName, role: member.Role, joinedAt: member.JoinedAt })),
    lastEventId: channel.LastEventID, ...(channel.ReadState ? { readState: chatReadState(channel.ReadState) } : {}),
  };
}
export function chatEvent(event: chatpb.ChatEvent): ChatEvent {
  return {
    id: event.ID, type: event.Type, channelId: event.ChannelID, actorName: event.ActorName, targetName: event.TargetName,
    body: event.Body, messageKind: event.MessageKind, createdAt: event.CreatedAt, role: event.Role,
    ...(event.ReadState ? { readState: chatReadState(event.ReadState) } : {}),
  };
}
