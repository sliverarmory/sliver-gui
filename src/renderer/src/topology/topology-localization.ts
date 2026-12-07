import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";
import type { TopologyDocument, TopologyEdge, TopologyNode, TopologyProperty } from "../../../shared/topology-contracts";
import { makeFeatureCatalog, type FeatureTranslationRow } from "../i18n/feature-catalog";
import { formatMessage } from "../i18n/messages";
import { TOPOLOGY_COPY } from "../i18n/topology-copy";
import { translateTopologyDescription } from "../i18n/topology-description-copy";
import { translateTopologyNotice } from "../i18n/topology-notice-copy";
import { translateTopologyPhrase } from "../i18n/topology-phrases";
import { translateTopologyPropertyLabel } from "../i18n/topology-property-copy";

const rows = {
  lastKnown: ["Last known: {status}", "Zuletzt bekannt: {status}", "Último conocido: {status}", "Dernier état connu : {status}", "最後に確認された状態: {status}", "Último estado conhecido: {status}", "Останній відомий стан: {status}"],
  relay: ["Relay {id}", "Relay {id}", "Relé {id}", "Relais {id}", "リレー {id}", "Relay {id}", "Ретранслятор {id}"],
  nodeCount: ["Egress IP · {count} {nodes}", "Ausgangs-IP · {count} {nodes}", "IP de salida · {count} {nodes}", "IP de sortie · {count} {nodes}", "送信元 IP · {count} {nodes}", "IP de saída · {count} {nodes}", "Вихідна IP-адреса · {count} {nodes}"],
  nodeSingular: ["node", "Knoten", "nodo", "nœud", "ノード", "nó", "вузол"],
  nodePlural: ["nodes", "Knoten", "nodos", "nœuds", "ノード", "nós", "вузлів"],
  aggregate: ["{count} {kind}", "{count} {kind}", "{count} {kind}", "{count} {kind}", "{kind} {count} 件", "{count} {kind}", "{count} {kind}"],
  beacons: ["beacons", "Beacons", "beacons", "balises", "ビーコン", "beacons", "маячків"],
  sessions: ["sessions", "Sitzungen", "sesiones", "sessions", "セッション", "sessões", "сеансів"],
  resources: ["resources", "Ressourcen", "recursos", "ressources", "リソース", "recursos", "ресурсів"],
  attention: ["{count} need attention", "{count} benötigen Aufmerksamkeit", "{count} requieren atención", "{count} nécessitent une attention", "要確認 {count} 件", "{count} precisam de atenção", "{count} потребують уваги"],
  groupedResources: ["Grouped resources", "Gruppierte Ressourcen", "Recursos agrupados", "Ressources regroupées", "グループ化されたリソース", "Recursos agrupados", "Згруповані ресурси"],
  expandCollection: ["Select to expand this collection", "Auswählen, um diese Sammlung aufzuklappen", "Seleccione para expandir esta colección", "Sélectionner pour développer cette collection", "選択してこのグループを展開", "Selecione para expandir esta coleção", "Виберіть, щоб розгорнути цю групу"],
  groupedCommunication: ["Grouped reported communication links. Expand the collection to inspect each link.", "Gruppierte gemeldete Kommunikationsverbindungen. Klappen Sie die Sammlung auf, um jede Verbindung zu prüfen.", "Enlaces de comunicación informados y agrupados. Expanda la colección para inspeccionar cada enlace.", "Liens de communication signalés et regroupés. Développez la collection pour examiner chaque lien.", "報告された通信リンクをグループ化しました。グループを展開して各リンクを確認できます。", "Vínculos de comunicação informados e agrupados. Expanda a coleção para inspecionar cada vínculo.", "Згруповані повідомлені зв’язки. Розгорніть групу, щоб переглянути кожен зв’язок."],
  groupedAssociation: ["Grouped resource relationships. Expand the collection to inspect each link.", "Gruppierte Ressourcenbeziehungen. Klappen Sie die Sammlung auf, um jede Verbindung zu prüfen.", "Relaciones de recursos agrupadas. Expanda la colección para inspeccionar cada enlace.", "Relations entre ressources regroupées. Développez la collection pour examiner chaque lien.", "リソース間の関係をグループ化しました。グループを展開して各リンクを確認できます。", "Relações de recursos agrupadas. Expanda a coleção para inspecionar cada vínculo.", "Згруповані зв’язки ресурсів. Розгорніть групу, щоб переглянути кожен зв’язок."],
  groupedCommunicationValue: ["Grouped communication", "Gruppierte Kommunikation", "Comunicación agrupada", "Communication regroupée", "グループ化された通信", "Comunicação agrupada", "Згрупований зв’язок"],
  groupedAssociationValue: ["Grouped association", "Gruppierte Zuordnung", "Asociación agrupada", "Association regroupée", "グループ化された関連付け", "Associação agrupada", "Згрупований зв’язок"],
  reportedByServer: ["Reported by server", "Vom Server gemeldet", "Informado por el servidor", "Signalé par le serveur", "サーバーが報告", "Informado pelo servidor", "Повідомлено сервером"],
  unavailable: ["Unavailable", "Nicht verfügbar", "No disponible", "Indisponible", "利用不可", "Indisponível", "Недоступно"],
  serverConnection: ["Server-reported connection", "Vom Server gemeldete Verbindung", "Conexión informada por el servidor", "Connexion signalée par le serveur", "サーバーが報告した接続", "Conexão informada pelo servidor", "З’єднання за даними сервера"],
  savedAssociation: ["Saved deployment association", "Gespeicherte Bereitstellungszuordnung", "Asociación de despliegue guardada", "Association de déploiement enregistrée", "保存されたデプロイの関連付け", "Associação de implantação salva", "Збережений зв’язок розгортання"],
  crackstationConnected: ["Crackstation connected", "Crackstation verbunden", "Estación de cracking conectada", "Station de craquage connectée", "クラッキングステーション接続済み", "Estação de cracking conectada", "Станцію зламу підключено"],
  configuredServer: ["Configured server", "Konfigurierter Server", "Servidor configurado", "Serveur configuré", "構成済みサーバー", "Servidor configurado", "Налаштований сервер"],
  operatorPresence: ["Operator presence", "Operatorpräsenz", "Presencia de operadores", "Présence des opérateurs", "オペレーターの在席状態", "Presença dos operadores", "Присутність операторів"],
  builderRegistration: ["Builder registration", "Builder-Registrierung", "Registro de constructor", "Enregistrement du générateur", "ビルダーの登録", "Registro do compilador", "Реєстрація збирача"],
  crackstationConnection: ["Crackstation connection", "Crackstation-Verbindung", "Conexión de estación de cracking", "Connexion de station de craquage", "クラッキングステーション接続", "Conexão da estação de cracking", "Підключення станції зламу"],
  reportedHop: ["Reported hop", "Gemeldeter Hop", "Salto informado", "Relais signalé", "報告されたホップ", "Salto informado", "Повідомлений перехід"],
  namedPipe: ["Named pipe", "Named Pipe", "Canalización con nombre", "Tube nommé", "名前付きパイプ", "Pipe nomeado", "Іменований канал"],
  tcpPivot: ["TCP pivot", "TCP-Pivot", "Pivote TCP", "Pivot TCP", "TCP ピボット", "Pivot TCP", "TCP-перехід"],
  unknownTransport: ["Unknown transport", "Transport unbekannt", "Transporte desconocido", "Transport inconnu", "通信方式不明", "Transporte desconhecido", "Транспорт невідомий"],
  unknownProtocol: ["Unknown protocol", "Protokoll unbekannt", "Protocolo desconocido", "Protocole inconnu", "プロトコル不明", "Protocolo desconhecido", "Протокол невідомий"],
  port: ["port {number}", "Port {number}", "puerto {number}", "port {number}", "ポート {number}", "porta {number}", "порт {number}"],
  httpRedirectorsLocal: ["HTTP Redirectors · local", "HTTP-Redirectoren · lokal", "Redireccionadores HTTP · local", "Redirecteurs HTTP · local", "HTTP リダイレクター · ローカル", "Redirecionadores HTTP · local", "HTTP-перенаправлювачі · локальні"],
  httpRedirectors: ["HTTP Redirectors", "HTTP-Redirectoren", "Redireccionadores HTTP", "Redirecteurs HTTP", "HTTP リダイレクター", "Redirecionadores HTTP", "HTTP-перенаправлювачі"],
  local: ["local", "lokal", "local", "local", "ローカル", "local", "локальний"],
  lastKnownShort: ["last known", "zuletzt bekannt", "último conocido", "dernier état connu", "最後に確認", "último conhecido", "останнє відоме"],
  listenerCount: ["{count} of {total}{suffix}", "{count} von {total}{suffix}", "{count} de {total}{suffix}", "{count} sur {total}{suffix}", "{total} 件中 {count} 件{suffix}", "{count} de {total}{suffix}", "{count} із {total}{suffix}"],
} satisfies Record<string, FeatureTranslationRow>;

export const TOPOLOGY_EXPRESSION_COPY = makeFeatureCatalog(rows);

export function topologyKindLabel(kind: string, language: ApplicationLanguage): string {
  if (language === "en") return kind.replace(/(^|[-_\s])\S/gu, (text) => text.replace(/[-_]/gu, " ").toUpperCase());
  const copy = TOPOLOGY_COPY[language];
  const labels: Record<string, string> = {
    client: copy.client, server: copy.server, cloud: copy.cloud,
    session: copy.session, beacon: copy.beacon, operator: copy.operator,
    egress: copy.egress, relay: copy.pivotRelay,
    crackstation: copy.crackstation, "external-builder": copy.externalBuilder,
    "http-redirector": copy.httpRedirector, "alb-redirector": copy.loadBalancer,
  };
  return labels[kind] ?? kind.replace(/[-_]/gu, " ").replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase(language));
}

export function topologyFreshnessLabel(freshness: TopologyNode["freshness"], language: ApplicationLanguage): string {
  if (language === "en") return freshness;
  const copy = TOPOLOGY_COPY[language];
  return freshness === "current" ? copy.current : freshness === "stale" ? copy.stale : copy.unknown;
}

export function topologyEdgeStateLabel(state: TopologyEdge["state"], language: ApplicationLanguage): string {
  if (language === "en") return state;
  const copy = TOPOLOGY_COPY[language];
  return state === "live" ? copy.live : state === "periodic" ? copy.periodic : state === "inactive" ? copy.inactive : copy.unknown;
}

function localizeStatus(value: string, language: ApplicationLanguage): string {
  const lower = value.toLocaleLowerCase("en");
  const normalized = lower.replaceAll("-", " ").replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase("en"));
  return translateTopologyPhrase(normalized, language);
}

function localizeGeneratedText(value: string, language: ApplicationLanguage): string {
  const copy = TOPOLOGY_EXPRESSION_COPY[language];
  if (value.startsWith("Last known: ")) return formatMessage(copy.lastKnown, { status: localizeStatus(value.slice(12), language).toLocaleLowerCase(language) });
  if (value.startsWith("Relay ")) return formatMessage(copy.relay, { id: value.slice(6) });
  const egress = /^Egress IP · (\d+) (node|nodes)$/u.exec(value);
  if (egress) return formatMessage(copy.nodeCount, { count: new Intl.NumberFormat(language).format(Number(egress[1])), nodes: egress[2] === "node" ? copy.nodeSingular : copy.nodePlural });
  const aggregate = /^(\d+) (beacons|sessions|resources)$/u.exec(value);
  if (aggregate) return formatMessage(copy.aggregate, { count: new Intl.NumberFormat(language).format(Number(aggregate[1])), kind: copy[aggregate[2] as "beacons" | "sessions" | "resources"] });
  const attention = /^(\d+) need attention$/u.exec(value);
  if (attention) return formatMessage(copy.attention, { count: new Intl.NumberFormat(language).format(Number(attention[1])) });
  const listenerCount = /^(\d+) of (\d+)( · last known)?$/u.exec(value);
  if (listenerCount) return formatMessage(copy.listenerCount, { count: new Intl.NumberFormat(language).format(Number(listenerCount[1])), total: new Intl.NumberFormat(language).format(Number(listenerCount[2])), suffix: listenerCount[3] ? ` · ${copy.lastKnownShort}` : "" });
  const prefix = /^(Session|Beacon|Public IP|Egress IP|Resource group) · (.+)$/u.exec(value);
  if (prefix) {
    const localized = prefix[1] === "Session" ? TOPOLOGY_COPY[language].session
      : prefix[1] === "Beacon" ? TOPOLOGY_COPY[language].beacon
        : translateTopologyPropertyLabel(prefix[1]!, language);
    return `${localized} · ${prefix[2]}`;
  }
  if (/^Listener \d+$/u.test(value)) return `${translateTopologyPropertyLabel("Listener", language)} ${value.slice(9)}`;
  if (value.endsWith(" · Managed server")) return `${value.slice(0, -"Managed server".length)}${translateTopologyPhrase("Managed server", language)}`;
  if (value.endsWith(" · Resource group")) return `${value.slice(0, -"Resource group".length)}${translateTopologyPropertyLabel("Resource group", language)}`;
  if (value === "Grouped reported communication links. Expand the collection to inspect each link.") return copy.groupedCommunication;
  if (value === "Grouped resource relationships. Expand the collection to inspect each link.") return copy.groupedAssociation;
  const exact: Record<string, string> = {
    Session: TOPOLOGY_COPY[language].session,
    Beacon: TOPOLOGY_COPY[language].beacon,
    Client: TOPOLOGY_COPY[language].client,
    Server: TOPOLOGY_COPY[language].server,
    Cloud: TOPOLOGY_COPY[language].cloud,
    Operator: TOPOLOGY_COPY[language].operator,
    "External builder": TOPOLOGY_COPY[language].externalBuilder,
    Crackstation: TOPOLOGY_COPY[language].crackstation,
    "Grouped resources": copy.groupedResources,
    "Select to expand this collection": copy.expandCollection,
    "Grouped communication": copy.groupedCommunicationValue,
    "Grouped association": copy.groupedAssociationValue,
    "Reported by server": copy.reportedByServer,
    "Unavailable": copy.unavailable,
    "Server-reported connection": copy.serverConnection,
    "Saved deployment association": copy.savedAssociation,
    "Crackstation connected": copy.crackstationConnected,
    "Configured server": copy.configuredServer,
    "Operator presence": copy.operatorPresence,
    "Builder registration": copy.builderRegistration,
    "Crackstation connection": copy.crackstationConnection,
    "Reported hop": copy.reportedHop,
    "Named pipe": copy.namedPipe,
    "TCP pivot": copy.tcpPivot,
    "Unknown transport": copy.unknownTransport,
    "Unknown protocol": copy.unknownProtocol,
    "HTTP Redirectors · local": copy.httpRedirectorsLocal,
    "HTTP Redirectors": copy.httpRedirectors,
    local: copy.local,
  };
  return exact[value] ?? translateTopologyPropertyLabel(translateTopologyPhrase(value, language), language);
}

function localizeProperty(property: TopologyProperty, language: ApplicationLanguage): TopologyProperty {
  const value = property.value;
  const listenerValue = /^Listener \d+$/u.test(property.label) && typeof value === "string"
    ? value.split(" · ").map((segment) => {
      const port = /^port (\d+)$/u.exec(segment);
      return port ? formatMessage(TOPOLOGY_EXPRESSION_COPY[language].port, { number: new Intl.NumberFormat(language).format(Number(port[1])) })
        : segment === "Unknown protocol" ? TOPOLOGY_EXPRESSION_COPY[language].unknownProtocol : segment;
    }).join(" · ")
    : undefined;
  const generatedValue = typeof value === "string" && [
    "Connection", "Connectivity", "Hosting", "Type", "Kind", "Presence", "Relationship", "Traffic measurements",
    "Job inventory", "Category", "Subcategory", "Grouping", "Registration",
  ].includes(property.label);
  const translatedValue = property.label === "Kind" && typeof value === "string" ? topologyKindLabel(value, language)
    : listenerValue ?? (generatedValue && typeof value === "string"
    ? translateTopologyDescription(value, language) === value ? localizeGeneratedText(value, language) : translateTopologyDescription(value, language)
    : value);
  return {
    ...property,
    label: localizeGeneratedText(property.label, language),
    value: translatedValue,
  };
}

function localizeNode(node: TopologyNode, language: ApplicationLanguage): TopologyNode {
  const localLabel = node.kind === "client" || node.kind === "server" || node.kind === "relay"
    || node.id.startsWith("collection:") ? localizeGeneratedText(node.label, language) : node.label;
  const generatedSubtitle = node.kind === "client" && node.subtitle === "Operator console"
      && !node.properties.some((property) => property.label === "Operator" && property.value === node.subtitle)
    || node.kind === "server"
    || node.kind === "cloud"
    || node.kind === "session"
    || node.kind === "beacon"
    || node.kind === "relay"
    || node.kind === "operator"
    || node.kind === "egress"
    || node.kind === "http-redirector"
    || node.id.startsWith("collection:")
    || (node.kind === "external-builder" || node.kind === "crackstation")
      && Boolean(node.subtitle?.startsWith("Server-reported "));
  return {
    ...node,
    label: localLabel,
    ...(node.subtitle && generatedSubtitle ? { subtitle: localizeGeneratedText(node.subtitle, language) } : {}),
    statusLabel: localizeGeneratedText(node.statusLabel, language),
    properties: node.properties.map((property) => localizeProperty(property, language)),
  };
}

function localizeEdge(edge: TopologyEdge, language: ApplicationLanguage): TopologyEdge {
  return {
    ...edge,
    label: localizeGeneratedText(edge.label, language),
    description: translateTopologyDescription(edge.description, language) === edge.description
      ? localizeGeneratedText(edge.description, language)
      : translateTopologyDescription(edge.description, language),
    properties: edge.properties.map((property) => localizeProperty(property, language)),
  };
}

/** Translate renderer-owned display fields without changing topology identity or server data. */
export function localizeTopologyDocument(document: TopologyDocument, language: ApplicationLanguage): TopologyDocument {
  if (language === "en") return document;
  return {
    ...document,
    scope: { ...document.scope, label: document.scope.label === "No server connected" ? translateTopologyPhrase(document.scope.label, language) : document.scope.label },
    nodes: document.nodes.map((node) => localizeNode(node, language)),
    edges: document.edges.map((edge) => localizeEdge(edge, language)),
    notices: document.notices.map((notice) => translateTopologyNotice(notice, language)),
  };
}
