import { useId, useState, type ReactNode } from "react";
import { SircIcon } from "../components/sirc/SircIcon";
import { useLocalizedCopy } from "../i18n/ApplicationLocaleProvider";
import { sircCopy } from "../i18n/sirc-copy";
import { conversationKey } from "./chat-state";
import type { useSircClient } from "./use-sirc-client";
import { WindowButton, type WindowCommands } from "./SircWindowControls";
import "./sirc-tree.css";

type Client = ReturnType<typeof useSircClient>;

function Folder({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  return <li>
    <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
      <span className="sirc-tree-box" aria-hidden="true" />
      <SircIcon name="folder" />
      <span className="sirc-tree-label" title={label}>{label}</span> ({count})
    </button>
    <ul id={id} hidden={!expanded}>{children}</ul>
  </li>;
}

export function SircTree({ client, serverName, activeKey, commands }: {
  client: Client;
  serverName: string;
  activeKey: string | undefined;
  commands: (key: string) => WindowCommands;
}) {
  const copy = useLocalizedCopy(sircCopy);
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  const channels = client.windows.filter(item => item.target.channelId);
  const queries = client.windows.filter(item => item.target.operatorName);

  function conversation(item: Client["windows"][number]) {
    const key = conversationKey(item.target);
    const active = activeKey === key;
    const unread = BigInt(item.unread) > 0n;
    const channelId = item.target.channelId;
    const icon = channelId ? client.favorites.includes(channelId) ? "favorite" : "channel" : "user";
    return <li key={key}>
      <WindowButton commands={commands(key)} data-active={active} aria-current={active} data-unread={unread}>
        <SircIcon name={icon} />
        <span className="sirc-tree-label" title={item.name}>{item.name}</span>
        {unread && <small>({item.unread})</small>}
      </WindowButton>
    </li>;
  }

  return <nav className="sirc-tree" aria-label={copy.tree}>
    <div className="sirc-tree-root">
      <button type="button" aria-label={copy.tree} aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(value => !value)}>
        <span className="sirc-tree-box" aria-hidden="true" />
      </button>
      <WindowButton commands={commands("status")} className="sirc-tree-server" data-active={activeKey === "status"}
        aria-current={activeKey === "status"}>
        <SircIcon name="server" />
        <strong className="sirc-tree-label" title={serverName}>{serverName}</strong>
      </WindowButton>
    </div>
    <ul id={id} hidden={!expanded}>
      <Folder label={copy.channels} count={channels.length}>{channels.map(conversation)}</Folder>
      <Folder label={copy.queries} count={queries.length}>{queries.map(conversation)}</Folder>
      <li>
        {client.utilities.includes("list") ? <WindowButton commands={commands("list")} className="sirc-tree-list"
          data-active={activeKey === "list"} aria-current={activeKey === "list"}>
          <SircIcon name="channels" />
          <span className="sirc-tree-label" title={copy.channelList}>{copy.channelList}</span>
        </WindowButton> : <button type="button" className="sirc-tree-list" onClick={() => void client.execute("/list")}>
          <SircIcon name="channels" />
          <span className="sirc-tree-label" title={copy.channelList}>{copy.channelList}</span>
        </button>}
      </li>
      {client.utilities.includes("search") && <li>
        <WindowButton commands={commands("search")} data-active={activeKey === "search"} aria-current={activeKey === "search"}>
          <SircIcon name="search" />
          <span className="sirc-tree-label" title={copy.results}>{copy.results}</span>
        </WindowButton>
      </li>}
    </ul>
  </nav>;
}
