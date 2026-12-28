import { useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowDown, faArrowLeft, faComments, faHashtag, faLock, faPaperPlane, faPenToSquare, faPlus, faRotate } from "@fortawesome/free-solid-svg-icons";
import { Avatar, Button, Input, Label, Modal, Popover, ScrollShadow, SearchField, Switch, TextArea, TextField, Tooltip } from "../eva/controls";
import { ChatConversation, ChatListView, ChatMessage, Segment, useChatConversation } from "@heroui-pro/react";
import { EmptyState } from "../eva/empty-state";
import { useEvaInterface } from "../eva/use-eva-interface";
import { SircLogo } from "../components/sirc/SircLogo";
import { useApplicationLanguage, useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { chatCopy } from "../i18n/chat-copy";
import type { SliverSnapshot } from "../../../shared/contracts";
import { CHAT_MESSAGE_MAX_BYTES, type ChatEvent, type ChatTarget } from "../../../shared/chat-contracts";
import { conversationKey } from "./chat-state";
import { chatValue, useChat } from "./use-chat";
import "./chat.css";

function Identity({ name, channel = false }: { name: string; channel?: boolean }) {
  return <Avatar className="chat-identity" aria-hidden="true"><Avatar.Fallback>
    {channel ? <FontAwesomeIcon icon={faHashtag} /> : Array.from(name).slice(0, 2).join("").toLocaleUpperCase()}
  </Avatar.Fallback></Avatar>;
}

function Latest() {
  const copy = useLocalizedCopy(chatCopy);
  const { hasOverflow, isAtBottom, scrollToBottom } = useChatConversation();
  return hasOverflow && !isAtBottom ? <div className="chat-jump"><Tooltip>
    <Button isIconOnly variant="secondary" aria-label={copy.latest} onPress={() => scrollToBottom("instant")}>
      <FontAwesomeIcon icon={faArrowDown} />
    </Button><Tooltip.Content>{copy.latest}</Tooltip.Content>
  </Tooltip></div> : null;
}

function Message({ event, self }: { event: ChatEvent; self: string }) {
  const copy = useLocalizedCopy(chatCopy);
  const language = useApplicationLanguage();
  const timestamp = Number(event.createdAt);
  const date = new Date(timestamp);
  const validDate = Number.isFinite(date.getTime());
  if (event.type !== 0) return <div className="chat-system-event">
    {copy.event} · {event.actorName}{event.targetName ? " · " + event.targetName : ""}{event.body ? " · " + event.body : ""}
  </div>;
  const own = event.actorName === self;
  const Row = own ? ChatMessage.User : ChatMessage.Assistant;
  return <Row className={own ? "chat-outgoing" : "chat-incoming"} data-event-id={event.id}>
    {!own && <Identity name={event.actorName} />}
    <ChatMessage.Body>
      <div className="chat-byline">
        <strong>{own ? copy.you : event.actorName}</strong>
        <time dateTime={validDate ? date.toISOString() : undefined} title={validDate ? date.toLocaleString(language) : ""}>
          {validDate ? date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" }) : ""}
        </time>
      </div>
      <ChatMessage.Bubble>
        <ChatMessage.Content dir="auto">{event.messageKind === 2 ? "* " + event.actorName + " " : ""}{event.body}</ChatMessage.Content>
      </ChatMessage.Bubble>
    </ChatMessage.Body>
  </Row>;
}

export function ChatPage({ snapshot }: { snapshot: SliverSnapshot }) {
  const chat = useChat(snapshot);
  const eva = useEvaInterface();
  const copy = useLocalizedCopy(chatCopy);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [dialog, setDialog] = useState<"channel" | "dm">();
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [inbox, setInbox] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const self = chat.self;
  const activeName = chat.channel?.name ?? chat.target?.operatorName ?? "";
  const tooLong = new TextEncoder().encode(chat.draft).byteLength > CHAT_MESSAGE_MAX_BYTES;
  const conversations = [
    ...chat.channels.map(channel => ({
      target: { channelId: channel.id } as ChatTarget, name: channel.name,
      subtitle: channel.topic, unread: channel.readState?.unreadCount ?? "0", joined: !!channel.readState,
    })),
    ...chat.dms.map(dm => ({
      target: { operatorName: dm.operatorName } as ChatTarget, name: dm.operatorName,
      subtitle: copy.direct, unread: dm.readState?.unreadCount ?? "0", joined: true,
    })),
  ].filter(item => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (filter !== "channels" || item.target.channelId) && (filter !== "unread" || BigInt(item.unread) > 0n));

  function choose(target: ChatTarget) {
    chat.setTarget(target);
    setInbox(false);
  }
  function openDialog(kind: "channel" | "dm") {
    setDialog(kind);
    setName(kind === "channel" ? "#" : "");
    setTopic("");
    setPrivate(false);
    chat.setError("");
  }
  async function submitDialog() {
    if (dialog === "dm") {
      if (!name.trim()) return;
      choose({ operatorName: name });
      setDialog(undefined);
      return;
    }
    await chat.run(async () => {
      const channel = chatValue(await window.sliver.chatCreateChannel({
        ...chat.connection, name, topic, private: isPrivate,
      }));
      await chat.refreshCatalog();
      choose({ channelId: channel.id });
      setDialog(undefined);
    });
  }
  async function send() {
    if (tooLong || chat.busy) return;
    await chat.send();
    input.current?.focus();
    requestAnimationFrame(() => log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "instant" }));
  }
  async function older() {
    chat.setAtBottom(false);
    const height = log.current?.scrollHeight ?? 0;
    const offset = log.current?.scrollTop ?? 0;
    await chat.run(() => chat.refreshHistory(true));
    requestAnimationFrame(() => {
      if (log.current) log.current.scrollTop = offset + log.current.scrollHeight - height;
    });
  }
  async function retry() {
    await chat.run(async () => {
      const state = chatValue(await window.sliver.chatOpen(chat.connection));
      chat.setSelf(state.operatorName);
      await chat.refreshCatalog();
      if (!chat.target && state.defaultChannel) choose({ channelId: state.defaultChannel.id });
      chat.setReady(true);
      await chat.refreshHistory();
    });
  }

  return <section className="chat-page" data-eva={eva} data-inbox={inbox || !chat.target}>
    <aside className="chat-inbox">
      <header className="chat-inbox-header">
        <div className="chat-title"><h1><FontAwesomeIcon icon={faComments} /> {copy.title}</h1><div>
          <Tooltip><Button variant="outline" size="sm" aria-label="sIRC" isDisabled={!chat.ready}
            onPress={() => void chat.run(async () => {
              const result = await window.sliver.openChatWindow(chat.connection);
              if (!result.ok) throw new Error(result.error);
            })}><SircLogo />sIRC</Button><Tooltip.Content>{copy.sirc}</Tooltip.Content></Tooltip>
          <Tooltip><Button isIconOnly variant="ghost" aria-label={copy.newMessage} onPress={() => openDialog("dm")} isDisabled={!chat.ready}>
            <FontAwesomeIcon icon={faPenToSquare} />
          </Button><Tooltip.Content>{copy.newMessage}</Tooltip.Content></Tooltip>
          <Tooltip><Button isIconOnly variant="ghost" aria-label={copy.newChannel} onPress={() => openDialog("channel")} isDisabled={!chat.ready}>
            <FontAwesomeIcon icon={faPlus} />
          </Button><Tooltip.Content>{copy.newChannel}</Tooltip.Content></Tooltip>
        </div></div>
        <SearchField aria-label={copy.search} value={query} onChange={setQuery}>
          <SearchField.Group><SearchField.SearchIcon /><SearchField.Input placeholder={copy.search} /><SearchField.ClearButton /></SearchField.Group>
        </SearchField>
        <Segment aria-label={copy.conversations} size="sm" selectedKey={filter} onSelectionChange={value => setFilter(String(value))}>
          <Segment.Item id="all">{copy.all}</Segment.Item>
          <Segment.Item id="unread">{copy.unread}</Segment.Item>
          <Segment.Item id="channels">{copy.channels}</Segment.Item>
        </Segment>
      </header>
      {!chat.target && chat.error && <div role="alert" className="chat-notice chat-error">{chat.error}
        <Button variant="outline" size="sm" isDisabled={chat.busy} onPress={() => void retry()}>{copy.retry}</Button>
      </div>}
      <ScrollShadow className="chat-conversations">
        {conversations.length ? <ChatListView aria-label={copy.conversations}>
          {conversations.map(item => <ChatListView.Item id={conversationKey(item.target)} key={conversationKey(item.target)}
            textValue={item.name} data-active={chat.key === conversationKey(item.target) || undefined} onAction={() => choose(item.target)}>
            <ChatListView.ItemContent>
              <Identity name={item.name} channel={!!item.target.channelId} />
              <ChatListView.Text>
                <ChatListView.Title>{item.name}</ChatListView.Title>
                <ChatListView.Preview>{item.joined ? item.subtitle : copy.join}</ChatListView.Preview>
              </ChatListView.Text>
              {BigInt(item.unread) > 0n && <ChatListView.Meta><span className="chat-unread" aria-label={item.unread + " " + copy.unread}>{item.unread}</span></ChatListView.Meta>}
            </ChatListView.ItemContent>
          </ChatListView.Item>)}
        </ChatListView> : <p className="chat-empty-label">{chat.ready ? copy.noMatches : copy.loading}</p>}
      </ScrollShadow>
      <footer><Identity name={self} /><span>{self}</span>
        <Tooltip><Button isIconOnly variant="ghost" aria-label={copy.refresh} isPending={chat.busy} onPress={() => void retry()}>
          <FontAwesomeIcon icon={faRotate} />
        </Button><Tooltip.Content>{copy.refresh}</Tooltip.Content></Tooltip>
      </footer>
    </aside>
    <div className="chat-conversation-pane">
      {chat.target && chat.error && <div role="alert" className="chat-notice chat-error">{chat.error}
        <Button variant="outline" size="sm" isDisabled={chat.busy} onPress={() => void retry()}>{copy.retry}</Button>
      </div>}
      {chat.notice && <p className="chat-notice">{chat.notice}</p>}
      {chat.target ? <>
        <header className="chat-conversation-header">
          <Tooltip><Button isIconOnly variant="ghost" className="chat-back" aria-label={copy.back} onPress={() => setInbox(true)}>
            <FontAwesomeIcon icon={faArrowLeft} />
          </Button><Tooltip.Content>{copy.back}</Tooltip.Content></Tooltip>
          <Identity name={activeName} channel={!!chat.channel} />
          <div className="chat-conversation-name"><h2>{activeName}</h2><p>{chat.channel?.topic || (chat.target.operatorName ? copy.direct : "")}</p></div>
          {chat.channel && <Popover>
            <Button variant="ghost">{chat.channel.private && <FontAwesomeIcon icon={faLock} />}{copy.members} ({chat.channel.members.length})</Button>
            <Popover.Content><Popover.Dialog><Popover.Heading>{copy.members}</Popover.Heading>
              <ScrollShadow className="max-h-64 overflow-y-auto"><ul className="chat-members">
                {chat.channel.members.map(member => <li key={member.operatorName}><Identity name={member.operatorName} />{member.operatorName}</li>)}
              </ul></ScrollShadow>
            </Popover.Dialog></Popover.Content>
          </Popover>}
        </header>
        {chat.joined ? <>
          <ChatConversation key={chat.key} ref={log} aria-label={activeName + " messages"} initial="instant" resize="instant" tabIndex={0}
            onScroll={event => {
              const element = event.currentTarget;
              chat.setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight <= 4);
            }}>
            <ChatConversation.Content>
              {chat.history.hasMore && <Button className="chat-older" variant="outline" isPending={chat.loading} isDisabled={chat.busy} onPress={() => void older()}>{copy.older}</Button>}
              {!chat.history.events.length && <EmptyState><EmptyState.Header>
                <EmptyState.Title>{chat.loading ? copy.loading : copy.empty}</EmptyState.Title>
              </EmptyState.Header></EmptyState>}
              {chat.history.events.map(event => <Message key={event.id} event={event} self={self} />)}
            </ChatConversation.Content>
            <Latest />
          </ChatConversation>
          <div className="chat-composer-area">
            <div className="chat-composer">
              <TextArea ref={input} aria-label={copy.message} placeholder={copy.message + "…"} rows={1}
                value={chat.draft} onChange={event => chat.setDraft(event.target.value)} aria-describedby="chat-send-hint"
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault(); void send();
                  }
                }} />
              <Tooltip><Button isIconOnly isPending={chat.busy} isDisabled={!chat.draft.trim() || tooLong} aria-label={copy.send} onPress={() => void send()}>
                <FontAwesomeIcon icon={faPaperPlane} />
              </Button><Tooltip.Content>{copy.send}</Tooltip.Content></Tooltip>
            </div>
            <p id="chat-send-hint" className={tooLong ? "chat-error" : ""}>{tooLong ? copy.tooLong : copy.hint}</p>
          </div>
        </> : <EmptyState className="chat-blank"><EmptyState.Header>
          <EmptyState.Description>{copy.joining}</EmptyState.Description>
        </EmptyState.Header><EmptyState.Content>
          <Button isPending={chat.busy} onPress={() => void chat.run(async () => {
            chatValue(await window.sliver.chatJoinChannel({ ...chat.connection, channelId: chat.target!.channelId! }));
            await chat.refreshCatalog();
          })}>{copy.join}</Button>
        </EmptyState.Content></EmptyState>}
      </> : <EmptyState className="chat-blank"><EmptyState.Header><EmptyState.Title>{chat.ready ? copy.choose : copy.loading}</EmptyState.Title></EmptyState.Header></EmptyState>}
    </div>
    <Modal isOpen={!!dialog} onOpenChange={open => { if (!open && !chat.busy) setDialog(undefined); }}>
      <Modal.Backdrop><Modal.Container><Modal.Dialog className="max-w-md">
        <Modal.Header><Modal.Heading>{dialog === "channel" ? copy.newChannel : copy.newMessage}</Modal.Heading></Modal.Header>
        <Modal.Body className="flex flex-col gap-4">
          {chat.error && <p role="alert" className="text-danger">{chat.error}</p>}
          <TextField autoFocus value={name} onChange={setName}>
            <Label>{dialog === "channel" ? copy.channelName : copy.operator}</Label><Input />
          </TextField>
          {dialog === "channel" && <>
            <TextField value={topic} onChange={setTopic}><Label>{copy.topic}</Label><Input /></TextField>
            <Switch isSelected={isPrivate} onChange={setPrivate}><Switch.Control><Switch.Thumb /></Switch.Control><Switch.Content><Label>{copy.privateChannel}</Label></Switch.Content></Switch>
          </>}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline" isDisabled={chat.busy} onPress={() => setDialog(undefined)}>{copy.cancel}</Button>
          <Button isDisabled={!name.trim() || name === "#"} isPending={chat.busy} onPress={() => void submitDialog()}>{dialog === "channel" ? copy.create : copy.open}</Button>
        </Modal.Footer>
      </Modal.Dialog></Modal.Container></Modal.Backdrop>
    </Modal>
  </section>;
}
