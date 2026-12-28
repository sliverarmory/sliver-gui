import { randomUUID } from "node:crypto";
import { chatpb, type ChatChannelOptions, type ChatHistoryOptions, type ChatPageOptions, type ChatSearchOptions, type ChatTarget } from "sliver-script";

export const CHAT_GENERAL_ID = "a29fb0c4-02b9-4661-8eae-2e9d8cd97ccc";
export const CHAT_LOUNGE_ID = "2656d140-27ca-459c-8f1e-4675444221c6";

/** Stateful fixture for the real client's operator-chat contract. */
export function createChatFixture(operator: string, emit: (event: chatpb.ChatEvent) => void, record: (method: string) => void) {
  let nextId = 9_007_199_254_740_992n;
  let failedSend = false;
  const histories = new Map<string, chatpb.ChatEvent[]>();
  const reads = new Map<string, string>();
  const bans = new Map<string, chatpb.ChatBan[]>();
  let awayMessage = "";
  const channels = new Map<string, chatpb.ChatChannel>([
    [CHAT_GENERAL_ID, chatpb.ChatChannel.create({ ID: CHAT_GENERAL_ID, Name: "#general", Topic: "Team conversation", Members: [
      { OperatorName: operator, Role: chatpb.ChatRole.CHAT_ROLE_OWNER }, { OperatorName: "alice" },
    ] })],
    [CHAT_LOUNGE_ID, chatpb.ChatChannel.create({ ID: CHAT_LOUNGE_ID, Name: "#lounge", Topic: "Open discussion", Members: [{ OperatorName: "alice" }] })],
  ]);
  const key = (target: ChatTarget) => target.channelId ? "channel:" + target.channelId : "dm:" + target.operatorName;
  const events = (target: ChatTarget) => histories.get(key(target)) ?? [];
  const store = (target: ChatTarget, body: string, actor = operator, type = chatpb.ChatEventType.CHAT_EVENT_TYPE_MESSAGE) => {
    const event = chatpb.ChatEvent.create({
      ID: String(nextId++), Type: type, ChannelID: target.channelId ?? "", ActorName: actor,
      TargetName: target.operatorName ? (actor === operator ? target.operatorName : operator) : "",
      Body: body, CreatedAt: String(Date.now()),
    });
    histories.set(key(target), [...events(target), event]);
    return event;
  };
  for (let index = 0; index < 60; index++) store({ channelId: CHAT_GENERAL_ID }, index === 0 ? "Earlier channel message" : index === 59 ? "Latest channel message" : "Channel history " + index, "alice");
  store({ operatorName: "alice" }, "Private hello from alice", "alice");

  const readState = (target: ChatTarget) => chatpb.ChatReadState.create({
    ChannelID: target.channelId ?? "", OperatorName: target.operatorName ?? "",
    LastReadID: reads.get(key(target)) ?? "0", LastEventID: events(target).at(-1)?.ID ?? "0",
    UnreadCount: String(events(target).filter(event => event.ActorName !== operator && BigInt(event.ID) > BigInt(reads.get(key(target)) ?? "0") && event.Type === chatpb.ChatEventType.CHAT_EVENT_TYPE_MESSAGE).length),
  });
  const channel = (id: string) => {
    const value = channels.get(id);
    if (!value) throw new Error("Channel not found");
    const joined = value.Members.some(member => member.OperatorName === operator);
    return chatpb.ChatChannel.create({ ...value, Members: joined ? value.Members : [], LastEventID: events({ channelId: id }).at(-1)?.ID ?? "0", ReadState: joined ? readState({ channelId: id }) : undefined });
  };
  const requireMember = (target: ChatTarget) => {
    if (target.channelId && !channel(target.channelId).Members.some(member => member.OperatorName === operator)) throw new Error("Join the channel first");
  };
  const requireModerator = (id: string) => {
    const value = channels.get(id);
    if (!value) throw new Error("Channel not found");
    const self = value.Members.find(member => member.OperatorName === operator);
    if (!self || self.Role < chatpb.ChatRole.CHAT_ROLE_OPERATOR) throw new Error("Channel operator privileges required");
    return { value, self };
  };
  const memberEvent = (id: string, name: string, type: chatpb.ChatEventType, reason: string, role = chatpb.ChatRole.CHAT_ROLE_MEMBER) => {
    const event = store({ channelId: id }, reason, operator, type);
    event.TargetName = name;
    event.Role = role;
    emit(event);
  };
  const removeMember = (id: string, name: string, reason: string, ban: boolean) => {
    const { value, self } = requireModerator(id);
    const member = value.Members.find(item => item.OperatorName === name);
    if (member && member.Role >= self.Role) throw new Error("Cannot remove an equal or higher role");
    if (!ban && !member) throw new Error("Operator is not a channel member");
    if (ban) {
      const previous = bans.get(id) ?? [];
      if (previous.some(item => item.OperatorName === name)) return;
      bans.set(id, [...previous, chatpb.ChatBan.create({ OperatorName: name, ActorName: operator, Reason: reason, CreatedAt: String(Date.now()) })]);
    }
    value.Members = value.Members.filter(item => item.OperatorName !== name);
    memberEvent(id, name, ban ? chatpb.ChatEventType.CHAT_EVENT_TYPE_BAN : chatpb.ChatEventType.CHAT_EVENT_TYPE_KICK, reason);
  };
  return {
    control: {
      incoming(body: string, target: ChatTarget = { channelId: CHAT_GENERAL_ID }, duplicate = false) {
        const event = store(target, body, "alice");
        emit(event);
        if (duplicate) emit(event);
      },
      incomingHistory(target: ChatTarget, count: number) {
        // One notification for a backlog spanning more than a single history page.
        for (let index = 1; index <= count; index++) {
          const event = store(target, "Missed message " + index, "alice");
          if (index === count) emit(event);
        }
      },
      failNextSend() { failedSend = true; },
      history(target: ChatTarget) { return events(target).map(event => chatpb.ChatEvent.create(event)); },
    },
    client: {
      async chatOpen() { record("chatOpen"); return chatpb.ChatOpenState.create({ DefaultChannel: channel(CHAT_GENERAL_ID) }); },
      async chatListChannels(options: ChatPageOptions = {}) {
        record("chatListChannels");
        const items = [...channels.keys()].map(channel).sort((a, b) => a.Name.localeCompare(b.Name)).filter(item => item.Name > (options.afterName ?? ""));
        const page = items.slice(0, options.limit || 50);
        // The directory response deliberately omits membership and read state.
        return chatpb.ChatChannels.create({ Channels: page.map(item => ({ ...item, Members: [], ReadState: undefined })), NextName: page.length < items.length ? page.at(-1)!.Name : "" });
      },
      async chatListDMs(options: ChatPageOptions = {}) {
        record("chatListDMs");
        const items = [...histories.keys()].filter(item => item.startsWith("dm:")).map(item => item.slice(3)).sort().filter(item => item > (options.afterName ?? ""));
        const page = items.slice(0, options.limit || 50);
        return chatpb.ChatDMs.create({ Conversations: page.map(name => ({ OperatorName: name, LastEventID: events({ operatorName: name }).at(-1)!.ID, ReadState: readState({ operatorName: name }) })), NextName: page.length < items.length ? page.at(-1)! : "" });
      },
      async chatGetChannel(id: string) { record("chatGetChannel"); return channel(id); },
      async chatGetPresence(name = "") { record("chatGetPresence"); return chatpb.ChatPresence.create({ OperatorName: name || operator, Online: true, AwayMessage: !name || name === operator ? awayMessage : "" }); },
      async chatSetAway(message = "") {
        record("chatSetAway");
        awayMessage = message;
        emit(chatpb.ChatEvent.create({ Type: chatpb.ChatEventType.CHAT_EVENT_TYPE_AWAY, ActorName: operator, Body: message }));
        return chatpb.ChatPresence.create({ OperatorName: operator, AwayMessage: message });
      },
      async chatGetHistory(target: ChatTarget, options: ChatHistoryOptions = {}) {
        record("chatGetHistory"); requireMember(target);
        const filtered = events(target).filter(event => (!options.beforeId || BigInt(event.ID) < BigInt(options.beforeId)) && (!options.afterId || BigInt(event.ID) > BigInt(options.afterId)));
        const limit = options.limit || 50;
        const page = options.afterId ? filtered.slice(0, limit) : filtered.slice(-limit);
        return chatpb.ChatHistory.create({ Events: page, HasMore: filtered.length > page.length, ReadState: readState(target) });
      },
      async chatSendMessage(target: ChatTarget, body: string, kind = chatpb.ChatMessageKind.CHAT_MESSAGE_KIND_MESSAGE) {
        record("chatSendMessage"); requireMember(target);
        if (failedSend) { failedSend = false; throw new Error("Fixture send failed"); }
        if (!body.trim() || Buffer.byteLength(body) > 4096) throw new Error("Invalid message");
        const event = store(target, body);
        event.MessageKind = kind;
        // The echo arrives before the RPC result to exercise renderer deduplication.
        emit(event);
        return chatpb.ChatEvent.create(event);
      },
      async chatMarkRead(target: ChatTarget, throughId: string) {
        record("chatMarkRead"); requireMember(target);
        if (!events(target).some(event => event.ID === throughId)) throw new Error("Read cursor is not in the conversation");
        const changed = BigInt(throughId) > BigInt(reads.get(key(target)) ?? "0");
        if (changed) reads.set(key(target), throughId);
        const value = readState(target);
        if (changed) emit(chatpb.ChatEvent.create({ Type: chatpb.ChatEventType.CHAT_EVENT_TYPE_READ_STATE, ReadState: value }));
        return value;
      },
      async chatCreateChannel(name: string, options: ChatChannelOptions = {}) {
        record("chatCreateChannel");
        const id = randomUUID();
        const nameWithHash = name.startsWith("#") ? name : "#" + name;
        if ([...channels.values()].some(item => item.Name === nameWithHash)) throw new Error("Channel already exists");
        channels.set(id, chatpb.ChatChannel.create({ ID: id, Name: nameWithHash, Topic: options.topic ?? "", Private: options.private ?? false, InviteOnly: options.inviteOnly ?? false, Members: [{ OperatorName: operator, Role: chatpb.ChatRole.CHAT_ROLE_OWNER }] }));
        emit(store({ channelId: id }, "", operator, chatpb.ChatEventType.CHAT_EVENT_TYPE_CHANNEL_CREATED));
        return channel(id);
      },
      async chatJoinChannel(id: string) {
        record("chatJoinChannel");
        const value = channels.get(id);
        if (!value) throw new Error("Channel not found");
        if (!value.Members.some(item => item.OperatorName === operator)) value.Members.push(chatpb.ChatMember.create({ OperatorName: operator }));
        memberEvent(id, operator, chatpb.ChatEventType.CHAT_EVENT_TYPE_JOIN, "");
        return channel(id);
      },
      async chatPartChannel(id: string, reason = "") {
        record("chatPartChannel"); requireMember({ channelId: id });
        const value = channels.get(id)!;
        if (value.Members.find(item => item.OperatorName === operator)?.Role === chatpb.ChatRole.CHAT_ROLE_OWNER) throw new Error("Transfer channel ownership before leaving");
        value.Members = value.Members.filter(item => item.OperatorName !== operator);
        memberEvent(id, operator, chatpb.ChatEventType.CHAT_EVENT_TYPE_PART, reason);
      },
      async chatUpdateChannel(id: string, changes: ChatChannelOptions) {
        record("chatUpdateChannel");
        const { value } = requireModerator(id);
        let topicChanged = false;
        let modesChanged = false;
        for (const [input, field] of [["topic", "Topic"], ["private", "Private"], ["inviteOnly", "InviteOnly"], ["moderated", "Moderated"], ["topicRestricted", "TopicRestricted"], ["memberLimit", "MemberLimit"]] as const) {
          if (changes[input] !== undefined && changes[input] !== value[field]) {
            if (input === "topic") topicChanged = true;
            else modesChanged = true;
            Object.assign(value, { [field]: changes[input] });
          }
        }
        if (topicChanged) emit(store({ channelId: id }, value.Topic, operator, chatpb.ChatEventType.CHAT_EVENT_TYPE_TOPIC));
        if (modesChanged) emit(store({ channelId: id }, "", operator, chatpb.ChatEventType.CHAT_EVENT_TYPE_MODE));
        return channel(id);
      },
      async chatSetMemberRole(id: string, name: string, role: chatpb.ChatRole, reason = "") {
        record("chatSetMemberRole");
        const { value, self } = requireModerator(id);
        const member = value.Members.find(item => item.OperatorName === name);
        if (!member) throw new Error("Operator is not a channel member");
        if (self.Role !== chatpb.ChatRole.CHAT_ROLE_OWNER && (role >= self.Role || member.Role >= self.Role)) throw new Error("Insufficient channel role");
        if (role === chatpb.ChatRole.CHAT_ROLE_OWNER) self.Role = chatpb.ChatRole.CHAT_ROLE_OPERATOR;
        member.Role = role;
        memberEvent(id, name, chatpb.ChatEventType.CHAT_EVENT_TYPE_ROLE, reason, role);
      },
      async chatInvite(id: string, name: string, reason = "") {
        record("chatInvite");
        const { value } = requireModerator(id);
        if (value.Members.some(item => item.OperatorName === name)) throw new Error("Operator is already a channel member");
        if ((bans.get(id) ?? []).some(item => item.OperatorName === name)) throw new Error("Operator is banned");
        memberEvent(id, name, chatpb.ChatEventType.CHAT_EVENT_TYPE_INVITE, reason);
      },
      async chatKick(id: string, name: string, reason = "") { record("chatKick"); removeMember(id, name, reason, false); },
      async chatBan(id: string, name: string, reason = "") { record("chatBan"); removeMember(id, name, reason, true); },
      async chatUnban(id: string, name: string, reason = "") {
        record("chatUnban"); requireModerator(id);
        const previous = bans.get(id) ?? [];
        if (!previous.some(item => item.OperatorName === name)) throw new Error("Channel ban not found");
        bans.set(id, previous.filter(item => item.OperatorName !== name));
        memberEvent(id, name, chatpb.ChatEventType.CHAT_EVENT_TYPE_UNBAN, reason);
      },
      async chatListBans(id: string) {
        record("chatListBans"); requireModerator(id);
        return chatpb.ChatBans.create({ Bans: [...bans.get(id) ?? []].sort((a, b) => a.OperatorName.localeCompare(b.OperatorName)) });
      },
      async chatSearch(query: string, options: ChatSearchOptions = {}) {
        record("chatSearch");
        if (options.target) requireMember(options.target);
        const source = options.target ? events(options.target) : [...histories.values()].flat().filter(event => !event.ChannelID || channels.get(event.ChannelID)?.Members.some(member => member.OperatorName === operator));
        const matches = source.filter(event => event.Type === chatpb.ChatEventType.CHAT_EVENT_TYPE_MESSAGE && event.Body.toLowerCase().includes(query.toLowerCase()) &&
          (!options.actorName || event.ActorName === options.actorName) && (!options.afterTime || BigInt(event.CreatedAt) >= BigInt(options.afterTime)) &&
          (!options.beforeTime || options.beforeTime === "0" || BigInt(event.CreatedAt) < BigInt(options.beforeTime)) &&
          (!options.beforeId || options.beforeId === "0" || BigInt(event.ID) < BigInt(options.beforeId)))
          .sort((a, b) => BigInt(a.ID) < BigInt(b.ID) ? -1 : 1);
        const page = matches.slice(-(options.limit || 50));
        const hasMore = matches.length > page.length;
        return chatpb.ChatSearchResults.create({ Events: page, HasMore: hasMore, NextBeforeID: hasMore ? page[0]!.ID : "0" });
      },
    },
  };
}

export type ChatFixtureControl = ReturnType<typeof createChatFixture>["control"];
