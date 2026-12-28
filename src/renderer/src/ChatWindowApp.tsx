import { useEffect, useState } from "react";
import type { SliverSnapshot } from "../../shared/contracts";
import { AuxiliaryWindowFrame } from "./components/AuxiliaryWindowFrame";
import { ConnectionProvider } from "./components/ConnectionProvider";
import { SircLogo } from "./components/sirc/SircLogo";
import { SircClient } from "./pages/SircClient";
import { Button } from "@heroui/react";
import { useLocalizedCopy } from "./i18n/ApplicationLocaleProvider";
import { sircCopy } from "./i18n/sirc-copy";
import "./pages/sirc.css";

export function ChatWindowApp(): React.JSX.Element {
  const copy = useLocalizedCopy(sircCopy);
  const [snapshot, setSnapshot] = useState<SliverSnapshot>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    let received = false;
    const unsubscribe = window.sliver.onSnapshotChanged(next => {
      received = true;
      if (current) setSnapshot(next);
    });
    void window.sliver.getSnapshot().then(next => {
      if (current && !received) setSnapshot(next);
    }).catch(failure => { if (current) setError(String(failure)); });
    return () => { current = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    document.title = `sIRC — ${snapshot?.connection.server ?? "Sliver Chat"}`;
  }, [snapshot?.connection.server]);
  const active = snapshot && ["connected", "degraded", "reconnecting"].includes(snapshot.connection.status)
    && snapshot.connection.epoch && snapshot.connection.incarnation;
  return <ConnectionProvider connection={snapshot?.connection}>
    <AuxiliaryWindowFrame ariaLabel="sIRC chat window" className="sirc-window">
      {active ? <SircClient key={`${snapshot.connection.epoch}:${snapshot.connection.incarnation}`} snapshot={snapshot} /> :
        <div className="sirc-disconnected"><SircLogo /><h1>sIRC · Sliver Chat</h1>
          <p role="status">{error || (snapshot ? copy.windowUnavailable : copy.opening)}</p>
          <Button onPress={() => window.close()}>{copy.closeWindow}</Button>
        </div>}
    </AuxiliaryWindowFrame>
  </ConnectionProvider>;
}
