import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { ServerCredentials } from "@grpc/grpc-js";
import { createServer, ServerError, Status } from "nice-grpc";
import { chatpb, clientpb, rpcpb, SliverClient, type ChatTarget } from "sliver-script";
import { filter, firstValueFrom, timeout } from "rxjs";
import { CHAT_GENERAL_ID, CHAT_LOUNGE_ID, createChatFixture } from "./chat-fixture.js";
import { shutdownMtlsFixture } from "./packaged-mtls-support.js";

const repositoryRoot = resolve(import.meta.dirname, "../../..");

test("published chat client round-trips messages, history cursors and read state over local mTLS", { timeout: 30_000 }, async () => {
  const certs = join(repositoryRoot, "src/e2e/fixtures");
  const [ca, certificate, key, serverCertificate, serverKey] = await Promise.all([
    "ca.crt.fixture", "client.crt.fixture", "client-key.fixture", "server.crt.fixture", "server-key.fixture",
  ].map(file => readFile(join(certs, file), "utf8")));
  assert.ok(ca && certificate && key && serverCertificate && serverKey);
  const pending: clientpb.Event[] = [];
  let wake: (() => void) | undefined;
  const calls: string[] = [];
  const fixture = createChatFixture("chat-fixture", event => {
    pending.push(clientpb.Event.create({ EventType: "operator-chat", Chat: event }));
    wake?.();
  }, method => calls.push(method));
  const target = (request: { ChannelID: string; OperatorName: string }): ChatTarget => request.ChannelID ? { channelId: request.ChannelID } : { operatorName: request.OperatorName };
  const implementation = {
    async getVersion() { return clientpb.Version.create({ Major: 1, Minor: 7, Patch: 0 }); },
    async chatOpen() { return fixture.client.chatOpen(); },
    async chatGetPresence(request: chatpb.ChatPresenceReq) { return fixture.client.chatGetPresence(request.OperatorName); },
    async chatListChannels(request: chatpb.ChatListChannelsReq) { return fixture.client.chatListChannels({ afterName: request.AfterName, limit: request.Limit }); },
    async chatListDMs(request: chatpb.ChatListDMsReq) { return fixture.client.chatListDMs({ afterName: request.AfterName, limit: request.Limit }); },
    async chatGetChannel(request: chatpb.ChatChannelReq) { return fixture.client.chatGetChannel(request.ChannelID); },
    async chatJoinChannel(request: chatpb.ChatJoinChannelReq) { return fixture.client.chatJoinChannel(request.ChannelID); },
    async chatCreateChannel(request: chatpb.ChatCreateChannelReq) { return fixture.client.chatCreateChannel(request.Name, { topic: request.Topic, private: request.Private, inviteOnly: request.InviteOnly }); },
    async chatPartChannel(request: chatpb.ChatPartChannelReq) { await fixture.client.chatPartChannel(request.ChannelID, request.Reason); return {}; },
    async chatUpdateChannel(request: chatpb.ChatUpdateChannelReq) { return fixture.client.chatUpdateChannel(request.ChannelID, {
      ...(request.Topic === undefined ? {} : { topic: request.Topic }), ...(request.Private === undefined ? {} : { private: request.Private }),
      ...(request.InviteOnly === undefined ? {} : { inviteOnly: request.InviteOnly }), ...(request.Moderated === undefined ? {} : { moderated: request.Moderated }),
      ...(request.TopicRestricted === undefined ? {} : { topicRestricted: request.TopicRestricted }), ...(request.MemberLimit === undefined ? {} : { memberLimit: request.MemberLimit }),
    }); },
    async chatSetMemberRole(request: chatpb.ChatMemberActionReq) { await fixture.client.chatSetMemberRole(request.ChannelID, request.OperatorName, request.Role, request.Reason); return {}; },
    async chatInvite(request: chatpb.ChatMemberActionReq) { await fixture.client.chatInvite(request.ChannelID, request.OperatorName, request.Reason); return {}; },
    async chatKick(request: chatpb.ChatMemberActionReq) { await fixture.client.chatKick(request.ChannelID, request.OperatorName, request.Reason); return {}; },
    async chatBan(request: chatpb.ChatMemberActionReq) { await fixture.client.chatBan(request.ChannelID, request.OperatorName, request.Reason); return {}; },
    async chatUnban(request: chatpb.ChatMemberActionReq) { await fixture.client.chatUnban(request.ChannelID, request.OperatorName, request.Reason); return {}; },
    async chatListBans(request: chatpb.ChatChannelReq) { return fixture.client.chatListBans(request.ChannelID); },
    async chatSetAway(request: chatpb.ChatSetAwayReq) { return fixture.client.chatSetAway(request.Message); },
    async chatSearch(request: chatpb.ChatSearchReq) { return fixture.client.chatSearch(request.Query, {
      ...(request.ChannelID || request.OperatorName ? { target: target(request) } : {}), actorName: request.ActorName,
      afterTime: request.AfterTime, beforeTime: request.BeforeTime, beforeId: request.BeforeID, limit: request.Limit,
    }); },
    async chatGetHistory(request: chatpb.ChatHistoryReq) { return fixture.client.chatGetHistory(target(request), { beforeId: request.BeforeID === "0" ? "" : request.BeforeID, afterId: request.AfterID === "0" ? "" : request.AfterID, limit: request.Limit }); },
    async chatSendMessage(request: chatpb.ChatSendMessageReq) { return fixture.client.chatSendMessage(target(request), request.Body, request.Kind); },
    async chatMarkRead(request: chatpb.ChatMarkReadReq) { return fixture.client.chatMarkRead(target(request), request.ThroughID); },
    async *events(_request: unknown, context: { signal: AbortSignal }) {
      const abort = () => wake?.();
      context.signal.addEventListener("abort", abort);
      try {
        while (!context.signal.aborted) {
          const event = pending.shift();
          if (event) yield event;
          else await new Promise<void>(resolve => { wake = resolve; });
        }
      } finally { context.signal.removeEventListener("abort", abort); }
    },
    async *tunnelData(requests: AsyncIterable<unknown>) {
      for await (const _request of requests) { /* Keep the connection's transport open. */ }
    },
  };
  const service = new Proxy(implementation, {
    get(object, property, receiver) {
      const fn = Reflect.get(object, property, receiver) as unknown;
      if (typeof fn !== "function") return () => { throw new ServerError(Status.UNIMPLEMENTED, "Unsupported fixture RPC"); };
      return (request: unknown, context: { metadata: { get(key: string): unknown } }) => {
        if (context.metadata.get("authorization") !== "Bearer LOCAL_CHAT_TEST_TOKEN") throw new ServerError(Status.UNAUTHENTICATED, "Invalid fixture token");
        return fn(request, context);
      };
    },
  }) as unknown as rpcpb.SliverRPCServiceImplementation;
  const server = createServer();
  server.add(rpcpb.SliverRPCDefinition, service);
  const port = await server.listen("127.0.0.1:0", ServerCredentials.createSsl(Buffer.from(ca), [{ private_key: Buffer.from(serverKey), cert_chain: Buffer.from(serverCertificate) }], true));
  const client = new SliverClient({ operator: "chat-fixture", lhost: "127.0.0.1", lport: port, token: "LOCAL_CHAT_TEST_TOKEN", ca_certificate: ca, certificate, private_key: key });
  try {
    await client.connect();
    const opened = await client.chatOpen();
    assert.equal((await client.chatGetPresence()).OperatorName, "chat-fixture");
    assert.equal(opened.DefaultChannel?.ID, CHAT_GENERAL_ID);
    const channels = await client.chatListChannels({ limit: 1 });
    assert.equal(channels.Channels[0]?.Name, "#general");
    assert.equal(channels.Channels[0]?.ReadState, undefined);
    assert.deepEqual(channels.Channels[0]?.Members, []);
    assert.equal((await client.chatGetChannel(CHAT_GENERAL_ID)).Members.length, 2);
    assert.equal(channels.NextName, "#general");
    assert.equal((await client.chatListChannels({ afterName: channels.NextName })).Channels[0]?.Name, "#lounge");
    const conversation = { channelId: CHAT_GENERAL_ID };
    const newest = await client.chatGetHistory(conversation, { limit: 50 });
    assert.equal(newest.Events.length, 50);
    assert.equal(newest.HasMore, true);
    const oldestCursor = newest.Events[0]!.ID;
    assert.ok(BigInt(oldestCursor) > BigInt(Number.MAX_SAFE_INTEGER));
    const older = await client.chatGetHistory(conversation, { beforeId: oldestCursor });
    assert.equal(older.Events.length, 10);
    assert.equal(older.Events[0]?.Body, "Earlier channel message");
    const nextChat = firstValueFrom(client.chat$.pipe(filter(event => event.Body === "mTLS chat message"), timeout(5000)));
    const sent = await client.chatSendMessage(conversation, "mTLS chat message");
    assert.equal((await nextChat).ID, sent.ID);
    assert.equal(sent.Body, "mTLS chat message");
    const read = await client.chatMarkRead(conversation, sent.ID);
    assert.equal(read.LastReadID, sent.ID);
    assert.equal(read.UnreadCount, "0");
    await client.chatSendMessage({ operatorName: "alice" }, "Private mTLS reply");
    const direct = await client.chatGetHistory({ operatorName: "alice" });
    assert.equal(direct.Events.at(-1)?.Body, "Private mTLS reply");
    assert.equal(direct.Events.some(event => event.Body === "mTLS chat message"), false);
    const dms = await client.chatListDMs();
    assert.equal(dms.Conversations[0]?.OperatorName, "alice");
    const joined = await client.chatJoinChannel(CHAT_LOUNGE_ID);
    assert.ok(joined.Members.some(member => member.OperatorName === "chat-fixture"));
    assert.equal((await client.chatCreateChannel("#new-channel", { topic: "API verification", private: true })).Private, true);
    await client.chatPartChannel(CHAT_LOUNGE_ID, "Leaving the fixture channel");
    assert.deepEqual((await client.chatGetChannel(CHAT_LOUNGE_ID)).Members, []);
    const updated = await client.chatUpdateChannel(CHAT_GENERAL_ID, { topic: "Updated over mTLS", moderated: true, memberLimit: 12 });
    assert.equal(updated.Topic, "Updated over mTLS");
    assert.equal(updated.Moderated, true);
    assert.equal(updated.MemberLimit, 12);
    const action = await client.chatSendMessage(conversation, "waves from mTLS", chatpb.ChatMessageKind.CHAT_MESSAGE_KIND_ACTION);
    assert.equal(action.MessageKind, chatpb.ChatMessageKind.CHAT_MESSAGE_KIND_ACTION);
    const notice = await client.chatSendMessage({ operatorName: "alice" }, "mTLS notice", chatpb.ChatMessageKind.CHAT_MESSAGE_KIND_NOTICE);
    assert.equal(notice.MessageKind, chatpb.ChatMessageKind.CHAT_MESSAGE_KIND_NOTICE);
    assert.equal((await client.chatSetAway("API verification")).AwayMessage, "API verification");
    assert.equal((await client.chatGetPresence()).AwayMessage, "API verification");
    await client.chatSetAway("");
    assert.equal((await client.chatGetPresence()).AwayMessage, "");
    await client.chatSetMemberRole(CHAT_GENERAL_ID, "alice", chatpb.ChatRole.CHAT_ROLE_VOICE);
    assert.equal((await client.chatGetChannel(CHAT_GENERAL_ID)).Members.find(member => member.OperatorName === "alice")?.Role, chatpb.ChatRole.CHAT_ROLE_VOICE);
    await client.chatKick(CHAT_GENERAL_ID, "alice", "Fixture kick");
    assert.equal((await client.chatGetChannel(CHAT_GENERAL_ID)).Members.some(member => member.OperatorName === "alice"), false);
    await client.chatInvite(CHAT_GENERAL_ID, "alice", "Fixture invite");
    await client.chatBan(CHAT_GENERAL_ID, "alice", "Fixture ban");
    assert.equal((await client.chatListBans(CHAT_GENERAL_ID)).Bans[0]?.Reason, "Fixture ban");
    await client.chatUnban(CHAT_GENERAL_ID, "alice", "Fixture unban");
    assert.deepEqual((await client.chatListBans(CHAT_GENERAL_ID)).Bans, []);
    const search = await client.chatSearch("channel history", { target: conversation, actorName: "alice", limit: 4 });
    assert.equal(search.Events.length, 4);
    assert.equal(search.HasMore, true);
    assert.ok(BigInt(search.NextBeforeID) > BigInt(Number.MAX_SAFE_INTEGER));
    const earlierSearch = await client.chatSearch("channel history", { target: conversation, beforeId: search.NextBeforeID, limit: 4 });
    assert.equal(earlierSearch.Events.length, 4);
    assert.ok(earlierSearch.Events.every(event => BigInt(event.ID) < BigInt(search.NextBeforeID)));
    assert.ok((await client.chatSearch("mTLS notice", { target: { operatorName: "alice" } })).Events.some(event => event.ID === notice.ID));
    assert.ok(calls.includes("chatMarkRead"));
    await assert.rejects(client.chatSendMessage(conversation, " "), /empty/iu);
  } finally {
    await client.disconnect();
    await shutdownMtlsFixture(server);
  }
});
