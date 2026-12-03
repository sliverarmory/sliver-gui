import { describe, expect, it } from "vitest";
import type { TopologyDocument } from "../../../shared/topology-contracts";
import { localizeTopologyDocument, topologyEdgeStateLabel, topologyFreshnessLabel, topologyKindLabel } from "./topology-localization";

const document: TopologyDocument = {
  schemaVersion: 1,
  scope: { id: "scope-1", label: "No server connected", connected: false },
  updatedAt: null,
  nodes: [
    {
      id: "client", kind: "client", role: "resource", icon: "client", label: "This client",
      subtitle: "Operator console", status: "inactive", statusLabel: "Disconnected", freshness: "current",
      properties: [{ label: "Connection", value: "Disconnected" }],
    },
    {
      id: "target", kind: "session", role: "resource", icon: "linux", label: "Connected",
      subtitle: "Session · linux · amd64", status: "unknown", statusLabel: "Last known: active", freshness: "stale",
      properties: [{ label: "Hostname", value: "Connected" }, { label: "Type", value: "Session" }],
      resource: { kind: "session", id: "server-session-1" },
    },
  ],
  edges: [{
    id: "edge-1", kind: "operator-presence", role: "relationship", source: "client", target: "target",
    label: "Operator presence", state: "unknown", freshness: "stale",
    description: "Server-reported operator presence. Endpoint address, traffic, and target ownership are not reported.",
    properties: [{ label: "Relationship", value: "Reported by server" }],
  }],
  notices: [{ id: "connection:stale", severity: "warning", message: "Server connection is unavailable. Displayed infrastructure is last known; remote state is not confirmed." }],
};

describe("topology display localization", () => {
  it("preserves English and JSON identities while translating generated German copy", () => {
    expect(localizeTopologyDocument(document, "en")).toBe(document);
    const german = localizeTopologyDocument(document, "de");
    expect(german.scope).toEqual({ id: "scope-1", label: "Kein Server verbunden", connected: false });
    expect(german.nodes[0]).toMatchObject({ id: "client", label: "Dieser Client", subtitle: "Operatorkonsole", statusLabel: "Getrennt" });
    expect(german.nodes[1]).toMatchObject({ id: "target", label: "Connected", subtitle: "Sitzung · linux · amd64", statusLabel: "Zuletzt bekannt: aktiv", resource: document.nodes[1]!.resource });
    expect(german.nodes[1]!.properties).toContainEqual({ label: "Hostname", value: "Connected" });
    expect(german.edges[0]).toMatchObject({ id: "edge-1", label: "Operatorpräsenz" });
    expect(german.notices[0]!.message).toContain("Serververbindung");
    expect(document.nodes[0]!.label).toBe("This client");
  });

  it("translates Brazilian Portuguese property and state labels", () => {
    const brazilian = localizeTopologyDocument(document, "pt-BR");
    expect(brazilian.nodes[1]!.properties).toContainEqual({ label: "Tipo", value: "Sessão" });
    expect(brazilian.edges[0]!.properties).toContainEqual({ label: "Relação", value: "Informado pelo servidor" });
    expect(topologyKindLabel("external-builder", "pt-BR")).toBe("Compilador externo");
    expect(topologyFreshnessLabel("stale", "pt-BR")).toBe("Desatualizado");
    expect(topologyEdgeStateLabel("periodic", "pt-BR")).toBe("Periódico");
  });

  it("translates projection aggregates and partial inventory notices", () => {
    const projected: TopologyDocument = {
      ...document,
      nodes: [{
        ...document.nodes[1]!, id: "collection:[beacons]", kind: "beacon", label: "13 beacons",
        subtitle: "Select to expand this collection", statusLabel: "2 need attention",
        properties: [{ label: "Kind", value: "beacon" }, { label: "Resources", value: 13 }],
      }],
      edges: [{
        ...document.edges[0]!, description: "Grouped resource relationships. Expand the collection to inspect each link.",
        properties: [{ label: "Relationship", value: "Grouped association" }],
      }],
      notices: [{ id: "beacons:partial", severity: "info", message: "Showing 13 of 20 beacons; this inventory is partial." }],
    };
    const german = localizeTopologyDocument(projected, "de");
    expect(german.nodes[0]).toMatchObject({ id: "collection:[beacons]", label: "13 Beacons", statusLabel: "2 benötigen Aufmerksamkeit" });
    expect(german.nodes[0]!.properties).toContainEqual({ label: "Art", value: "Beacon" });
    expect(german.edges[0]!.description).toContain("Gruppierte Ressourcenbeziehungen");
    expect(german.notices[0]!.message).toContain("13 von 20 Beacons");
  });
});
