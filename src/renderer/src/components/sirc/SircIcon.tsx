import type { ReactElement, ReactNode } from "react";
import "./sirc-icons.css";

export type SircIconName =
  | "connection" | "options" | "channels" | "join" | "query" | "search"
  | "away" | "tree" | "users" | "refresh" | "help" | "server"
  | "channel" | "user" | "favorite" | "close" | "latest" | "send";

/** Original, small-format desktop artwork. Shared colors keep every tool related. */
const artwork: Record<SircIconName, ReactNode> = {
  connection: <>
    <path className="sirc-icon-connector" d="M7 4v5m5-5v5M9.5 16.5v4h-5" />
    <path className="sirc-icon-green" d="M4.5 8.5h10v3a5 5 0 0 1-10 0z" />
    <path className="sirc-icon-shine" d="M6 10h7" />
    <path className="sirc-icon-gold" d="m18 3-4 9h4l-2 9 7-12h-5l3-6z" />
  </>,
  options: <>
    <rect className="sirc-icon-metal" x="3.5" y="3.5" width="17" height="17" rx="1" />
    <path className="sirc-icon-shine" d="M5 19V5h14" />
    <path className="sirc-icon-line" d="M7 6v12m5-12v12m5-12v12" />
    <rect className="sirc-icon-blue" x="5" y="8" width="4" height="4" rx=".5" />
    <rect className="sirc-icon-green" x="10" y="13" width="4" height="4" rx=".5" />
    <rect className="sirc-icon-gold" x="15" y="7" width="4" height="4" rx=".5" />
  </>,
  channels: <>
    <rect className="sirc-icon-paper" x="4.5" y="3.5" width="15" height="17" rx="1" />
    <path className="sirc-icon-blue" d="M4.5 7.5v-4h15v4z" />
    <path className="sirc-icon-shine" d="M6 5h12" />
    <path className="sirc-icon-green" d="M7 10h2v2H7zm0 5h2v2H7z" />
    <path className="sirc-icon-line" d="M12 10.5h5m-5 5h5" />
    <path className="sirc-icon-muted-line" d="M12 12.5h3m-3 5h3" />
  </>,
  join: <>
    <path className="sirc-icon-metal" d="M3.5 21V3.5h12V21" />
    <path className="sirc-icon-paper" d="M6.5 20.5v-14h6v14z" />
    <path className="sirc-icon-gold" d="m6.5 6.5 5 2v13l-5-1z" />
    <circle className="sirc-icon-ink" cx="9.5" cy="14" r=".75" />
    <path className="sirc-icon-green" d="M13 10h4V7l5 5-5 5v-3h-4z" />
    <path className="sirc-icon-shine" d="M14 11.5h4" />
  </>,
  query: <>
    <path className="sirc-icon-paper" d="M3.5 4.5h17v12h-8l-5 4v-4h-4z" />
    <path className="sirc-icon-blue" d="M6.5 14v-1a4 4 0 0 1 8 0v1z" />
    <circle className="sirc-icon-skin" cx="10.5" cy="8" r="2.5" />
    <path className="sirc-icon-muted-line" d="M16 8h2m-2 3h2" />
  </>,
  search: <>
    <path className="sirc-icon-gold" d="m14 16 2-2 6 6-2 2z" />
    <circle className="sirc-icon-blue" cx="10" cy="10" r="7" />
    <circle className="sirc-icon-glass" cx="10" cy="10" r="4.5" />
    <path className="sirc-icon-shine" d="M7 10a3 3 0 0 1 3-3" />
  </>,
  away: <>
    <path className="sirc-icon-gold" d="M14 3a9 9 0 1 0 7 12A8 8 0 0 1 14 3z" />
    <path className="sirc-icon-shine" d="M9 6a7 7 0 0 0-4 7" />
    <path className="sirc-icon-blue" d="m19 3 .8 2.2L22 6l-2.2.8L19 9l-.8-2.2L16 6l2.2-.8z" />
  </>,
  tree: <>
    <path className="sirc-icon-connector" d="M6.5 7v11h8m-8-6h8" />
    <rect className="sirc-icon-gold" x="3.5" y="3.5" width="6" height="5" rx=".5" />
    <rect className="sirc-icon-blue" x="13.5" y="9.5" width="7" height="5" rx=".5" />
    <rect className="sirc-icon-green" x="13.5" y="16.5" width="7" height="5" rx=".5" />
    <path className="sirc-icon-shine" d="M5 5h3m7 6h4m-4 7h4" />
  </>,
  users: <>
    <path className="sirc-icon-green" d="M12 19v-4a4.5 4.5 0 0 1 9 0v4z" />
    <circle className="sirc-icon-skin" cx="16.5" cy="7" r="3" />
    <path className="sirc-icon-blue" d="M2.5 21v-5a5 5 0 0 1 10 0v5z" />
    <circle className="sirc-icon-skin" cx="7.5" cy="8.5" r="3.5" />
    <path className="sirc-icon-shine" d="M4.5 18v-2a3 3 0 0 1 1-2" />
  </>,
  refresh: <>
    <path className="sirc-icon-green" d="M4 10a8 8 0 0 1 13-5l3-3v8h-8l3-3a5 5 0 0 0-8 3z" />
    <path className="sirc-icon-blue" d="M20 14a8 8 0 0 1-13 5l-3 3v-8h8l-3 3a5 5 0 0 0 8-3z" />
    <path className="sirc-icon-shine" d="M7 7a6 6 0 0 1 6-2m-6 11H6v4" />
  </>,
  help: <>
    <path className="sirc-icon-blue" d="M5.5 3.5h14v17h-14a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z" />
    <path className="sirc-icon-paper" d="M6.5 17.5h13v3h-13a1.5 1.5 0 0 1 0-3z" />
    <path className="sirc-icon-shine" d="M6 5v10" />
    <path className="sirc-icon-question" d="M10 8a2.5 2.5 0 1 1 4 2c-1 .5-1.5 1-1.5 2" />
    <circle className="sirc-icon-highlight" cx="12.5" cy="14.5" r="1" />
  </>,
  server: <>
    <rect className="sirc-icon-metal" x="4.5" y="2.5" width="15" height="19" rx="1" />
    <path className="sirc-icon-shine" d="M6 19V4h12" />
    <path className="sirc-icon-blue" d="M7 6h10v4H7zm0 7h10v4H7z" />
    <path className="sirc-icon-muted-line" d="M7 19h5" />
    <circle className="sirc-icon-green" cx="16" cy="19" r="1" />
    <path className="sirc-icon-shine" d="M9 7.5h5m-5 7h5" />
  </>,
  channel: <>
    <path className="sirc-icon-blue" d="m8 3-1 5H3v3h3.5l-.5 3H2v3h3.5L5 21h3l.5-4h5L13 21h3l.5-4H21v-3h-4l.5-3H22V8h-4l1-5h-3l-1 5h-5l1-5zm1.5 8h5l-.5 3H9z" fillRule="evenodd" />
    <path className="sirc-icon-shine" d="M4.5 9.5H8l1-5m2 5h5.5l1-5" />
  </>,
  user: <>
    <path className="sirc-icon-blue" d="M4.5 21v-4a7.5 7.5 0 0 1 15 0v4z" />
    <path className="sirc-icon-paper" d="m9 13 3 4 3-4" />
    <circle className="sirc-icon-skin" cx="12" cy="7.5" r="4.5" />
    <path className="sirc-icon-shine" d="M7 18v-1a5 5 0 0 1 1-3" />
  </>,
  favorite: <>
    <path className="sirc-icon-gold" d="m12 2.5 3 6.1 6.7 1-4.9 4.8 1.2 6.7-6-3.2-6 3.2 1.2-6.7-4.9-4.8 6.7-1z" />
    <path className="sirc-icon-shine" d="m5.5 10.5 4.5-.7 2-4" />
    <path className="sirc-icon-gold-shade" d="m12 12 5 7-5-2.6L7 19z" />
  </>,
  close: <>
    <path className="sirc-icon-red" d="m5 3 7 7 7-7 2 2-7 7 7 7-2 2-7-7-7 7-2-2 7-7-7-7z" />
    <path className="sirc-icon-shine" d="m5 5 5 5m4 0 5-5" />
  </>,
  latest: <>
    <path className="sirc-icon-blue" d="M9 3.5h6v9h5l-8 8-8-8h5z" />
    <path className="sirc-icon-shine" d="M10.5 5v9H7" />
    <path className="sirc-icon-connector" d="M4 22h16" />
  </>,
  send: <>
    <path className="sirc-icon-paper" d="m2.5 10 19-7.5-6 19-4.5-8z" />
    <path className="sirc-icon-blue" d="m11 13.5 10.5-11-6 19z" />
    <path className="sirc-icon-metal" d="m11 13.5-.5 6 3-2z" />
    <path className="sirc-icon-shine" d="m5.5 10 12-4.5" />
  </>,
};

export function SircIcon({ name, className }: {
  readonly name: SircIconName;
  readonly className?: string;
}): ReactElement {
  return <svg className={className ? `sirc-icon ${className}` : "sirc-icon"}
    viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-sirc-icon={name}>
    {artwork[name]}
  </svg>;
}
