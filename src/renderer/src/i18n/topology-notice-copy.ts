import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";
import type { TopologyNotice } from "../../../shared/topology-contracts";
import { makeFeatureCatalog, type FeatureTranslationRow } from "./feature-catalog";
import { formatMessage } from "./messages";

const rows = {
  sessions: ["sessions", "Sitzungen", "sesiones", "sessions", "セッション", "sessões", "сеансів"],
  beacons: ["beacons", "Beacons", "beacons", "balises", "ビーコン", "beacons", "маячків"],
  listeners: ["listeners", "Listener", "listeners", "écouteurs", "リスナー", "listeners", "слухачів"],
  operators: ["operators", "Operatoren", "operadores", "opérateurs", "オペレーター", "operadores", "операторів"],
  builders: ["external builders", "externe Builder", "constructores externos", "générateurs externes", "外部ビルダー", "compiladores externos", "зовнішніх збирачів"],
  crackstations: ["crackstations", "Crackstations", "estaciones de cracking", "stations de craquage", "クラッキングステーション", "estações de cracking", "станцій зламу"],
  partial: ["Showing {shown} of {total} {inventory}; this inventory is partial.", "{shown} von {total} {inventory} werden angezeigt; dieser Bestand ist unvollständig.", "Se muestran {shown} de {total} {inventory}; este inventario está incompleto.", "{shown} {inventory} sur {total} affichés ; cet inventaire est partiel.", "{inventory}を{total}件中{shown}件表示しています。一覧は一部のみです。", "Exibindo {shown} de {total} {inventory}; este inventário está parcial.", "Показано {shown} із {total} {inventory}; перелік неповний."],
  inventoryError: ["{inventory} could not be refreshed; any displayed records are last known.", "{inventory} konnten nicht aktualisiert werden; angezeigte Einträge sind zuletzt bekannte Daten.", "No se pudieron actualizar {inventory}; los registros mostrados son los últimos conocidos.", "Impossible d’actualiser les {inventory} ; les enregistrements affichés sont les derniers connus.", "{inventory}を更新できませんでした。表示されているのは最後に確認された情報です。", "Não foi possível atualizar {inventory}; os registros exibidos são os últimos conhecidos.", "Не вдалося оновити {inventory}; показано останні відомі записи."],
  inventoryUnavailable: ["{inventory} are unavailable from this server.", "{inventory} sind auf diesem Server nicht verfügbar.", "{inventory} no están disponibles en este servidor.", "Les {inventory} sont indisponibles sur ce serveur.", "このサーバーでは{inventory}を利用できません。", "{inventory} não estão disponíveis neste servidor.", "{inventory} недоступні на цьому сервері."],
  inventoryLoading: ["{inventory} inventory is loading{suffix}.", "Der Bestand an {inventory} wird geladen{suffix}.", "Cargando el inventario de {inventory}{suffix}.", "Chargement de l’inventaire des {inventory}{suffix}.", "{inventory}の一覧を読み込み中{suffix}。", "Carregando inventário de {inventory}{suffix}.", "Завантаження переліку {inventory}{suffix}."],
  lastKnownSuffix: ["; displayed records are last known", "; angezeigte Einträge sind zuletzt bekannte Daten", "; los registros mostrados son los últimos conocidos", " ; les enregistrements affichés sont les derniers connus", "。表示されているのは最後に確認された情報です", "; os registros exibidos são os últimos conhecidos", "; показано останні відомі записи"],
  presenceError: ["Operators could not be refreshed; any displayed presence is last known.", "Operatoren konnten nicht aktualisiert werden; die angezeigte Präsenz ist zuletzt bekannt.", "No se pudieron actualizar los operadores; la presencia mostrada es la última conocida.", "Impossible d’actualiser les opérateurs ; la présence affichée est la dernière connue.", "オペレーターを更新できませんでした。表示されている在席状態は最後に確認されたものです。", "Não foi possível atualizar os operadores; a presença exibida é a última conhecida.", "Не вдалося оновити операторів; показано останню відому присутність."],
  presenceUnavailable: ["Operator presence is unavailable from this server.", "Operatorpräsenz ist auf diesem Server nicht verfügbar.", "La presencia de operadores no está disponible en este servidor.", "La présence des opérateurs est indisponible sur ce serveur.", "このサーバーではオペレーターの在席状態を利用できません。", "A presença dos operadores não está disponível neste servidor.", "Присутність операторів недоступна на цьому сервері."],
  presenceLoading: ["Operator inventory is loading{suffix}.", "Der Operatorbestand wird geladen{suffix}.", "Cargando el inventario de operadores{suffix}.", "Chargement de l’inventaire des opérateurs{suffix}.", "オペレーターの一覧を読み込み中{suffix}。", "Carregando inventário de operadores{suffix}.", "Завантаження переліку операторів{suffix}."],
  presenceLastKnown: ["; displayed presence is last known", "; die angezeigte Präsenz ist zuletzt bekannt", "; la presencia mostrada es la última conocida", " ; la présence affichée est la dernière connue", "。表示されている在席状態は最後に確認されたものです", "; a presença exibida é a última conhecida", "; показано останню відому присутність"],
  connectionEmpty: ["Connect to a server to view its infrastructure.", "Verbinden Sie sich mit einem Server, um dessen Infrastruktur anzuzeigen.", "Conéctese a un servidor para ver su infraestructura.", "Connectez-vous à un serveur pour afficher son infrastructure.", "サーバーに接続するとインフラストラクチャが表示されます。", "Conecte-se a um servidor para ver sua infraestrutura.", "Підключіться до сервера, щоб переглянути його інфраструктуру."],
  connectionStale: ["Server connection is unavailable. Displayed infrastructure is last known; remote state is not confirmed.", "Die Serververbindung ist nicht verfügbar. Angezeigte Infrastruktur ist zuletzt bekannt; der Remote-Status ist nicht bestätigt.", "La conexión con el servidor no está disponible. La infraestructura mostrada es la última conocida; no se confirmó el estado remoto.", "La connexion au serveur est indisponible. L’infrastructure affichée est la dernière connue ; son état distant n’est pas confirmé.", "サーバー接続を利用できません。表示されているインフラストラクチャは最後に確認されたもので、リモート状態は未確認です。", "A conexão com o servidor não está disponível. A infraestrutura exibida é a última conhecida; o estado remoto não foi confirmado.", "Підключення до сервера недоступне. Показано останню відому інфраструктуру; віддалений стан не підтверджено."],
  eventsPending: ["Waiting for the first live event. Inventory continues to refresh periodically.", "Warten auf das erste Live-Ereignis. Der Bestand wird weiterhin regelmäßig aktualisiert.", "Esperando el primer evento en vivo. El inventario continúa actualizándose periódicamente.", "En attente du premier événement en direct. L’inventaire continue à s’actualiser régulièrement.", "最初のライブイベントを待機中です。一覧は定期的に更新されます。", "Aguardando o primeiro evento ao vivo. O inventário continua sendo atualizado periodicamente.", "Очікується перша подія в реальному часі. Перелік і далі оновлюється періодично."],
  eventsStale: ["Live updates are unavailable. Target relationships are last known until the event stream reconnects.", "Live-Aktualisierungen sind nicht verfügbar. Zielbeziehungen bleiben zuletzt bekannt, bis der Ereignisstrom wieder verbunden ist.", "Las actualizaciones en vivo no están disponibles. Las relaciones entre destinos son las últimas conocidas hasta que se reconecte el flujo de eventos.", "Les mises à jour en direct sont indisponibles. Les relations entre cibles restent les dernières connues jusqu’à la reconnexion du flux d’événements.", "ライブ更新を利用できません。イベントストリームが再接続するまで、対象間の関係は最後に確認されたものです。", "Atualizações em tempo real não estão disponíveis. As relações entre destinos são as últimas conhecidas até a reconexão do fluxo de eventos.", "Оновлення в реальному часі недоступні. Зв’язки цілей залишаються останніми відомими до повторного підключення потоку подій."],
  routesError: ["Reported routes could not be refreshed; any displayed hops are last known.", "Gemeldete Routen konnten nicht aktualisiert werden; angezeigte Hops sind zuletzt bekannte Daten.", "No se pudieron actualizar las rutas informadas; los saltos mostrados son los últimos conocidos.", "Impossible d’actualiser les routes signalées ; les relais affichés sont les derniers connus.", "報告された経路を更新できませんでした。表示中のホップは最後に確認されたものです。", "Não foi possível atualizar as rotas informadas; os saltos exibidos são os últimos conhecidos.", "Не вдалося оновити повідомлені маршрути; показано останні відомі переходи."],
  routesUnavailable: ["Reported routes are unavailable from this server; connections show logical server relationships.", "Gemeldete Routen sind auf diesem Server nicht verfügbar; Verbindungen zeigen logische Serverbeziehungen.", "Las rutas informadas no están disponibles en este servidor; las conexiones muestran relaciones lógicas.", "Les routes signalées sont indisponibles sur ce serveur ; les connexions montrent des relations logiques.", "このサーバーでは報告された経路を利用できません。接続は論理的なサーバー関係を示します。", "As rotas informadas não estão disponíveis neste servidor; as conexões mostram relações lógicas.", "Повідомлені маршрути недоступні на цьому сервері; з’єднання показують логічні зв’язки."],
  routesLoading: ["Reported routes are loading{suffix}.", "Gemeldete Routen werden geladen{suffix}.", "Cargando rutas informadas{suffix}.", "Chargement des routes signalées{suffix}.", "報告された経路を読み込み中{suffix}。", "Carregando rotas informadas{suffix}.", "Завантаження повідомлених маршрутів{suffix}."],
  routesLastKnown: ["; displayed hops are last known", "; angezeigte Hops sind zuletzt bekannte Daten", "; los saltos mostrados son los últimos conocidos", " ; les relais affichés sont les derniers connus", "。表示中のホップは最後に確認されたものです", "; os saltos exibidos são os últimos conhecidos", "; показано останні відомі переходи"],
  routesPartial: ["Reported routes are partial; additional hops may be missing from this view.", "Gemeldete Routen sind unvollständig; weitere Hops können in dieser Ansicht fehlen.", "Las rutas informadas están incompletas; puede que falten saltos adicionales.", "Les routes signalées sont partielles ; d’autres relais peuvent manquer.", "報告された経路は一部のみで、この表示に追加のホップがない場合があります。", "As rotas informadas são parciais; saltos adicionais podem estar ausentes.", "Повідомлені маршрути неповні; додаткові переходи можуть бути відсутні."],
  routesInvalid: ["Reported routes contain ambiguous or missing links; connections show logical server relationships.", "Gemeldete Routen enthalten mehrdeutige oder fehlende Verbindungen; die Anzeige zeigt logische Serverbeziehungen.", "Las rutas informadas contienen enlaces ambiguos o ausentes; las conexiones muestran relaciones lógicas.", "Les routes signalées contiennent des liens ambigus ou absents ; les connexions montrent des relations logiques.", "報告された経路には曖昧または欠落したリンクがあります。接続は論理的なサーバー関係を示します。", "As rotas informadas contêm vínculos ambíguos ou ausentes; as conexões mostram relações lógicas.", "Повідомлені маршрути містять неоднозначні або відсутні зв’язки; з’єднання показують логічні зв’язки."],
} satisfies Record<string, FeatureTranslationRow>;

export const TOPOLOGY_NOTICE_COPY = makeFeatureCatalog(rows);

export function translateTopologyNotice(notice: TopologyNotice, language: ApplicationLanguage): TopologyNotice {
  if (language === "en") return notice;
  const copy = TOPOLOGY_NOTICE_COPY[language];
  const [domain, status] = notice.id.split(":");
  let message: string | undefined;
  if (domain === "connection") message = status === "empty" ? copy.connectionEmpty : status === "stale" ? copy.connectionStale : undefined;
  else if (domain === "events") message = status === "pending" ? copy.eventsPending : status === "stale" ? copy.eventsStale : undefined;
  else if (domain === "pivot-topology") {
    if (status === "error") message = copy.routesError;
    else if (status === "unsupported") message = copy.routesUnavailable;
    else if (status === "truncated") message = copy.routesPartial;
    else if (status === "invalid") message = copy.routesInvalid;
    else if (status === "loading") message = formatMessage(copy.routesLoading, { suffix: notice.message.includes(";") ? copy.routesLastKnown : "" });
  } else if (domain === "operators" && status !== "partial") {
    if (status === "error") message = copy.presenceError;
    else if (status === "unsupported") message = copy.presenceUnavailable;
    else if (status === "loading") message = formatMessage(copy.presenceLoading, { suffix: notice.message.includes(";") ? copy.presenceLastKnown : "" });
  } else if (domain && Object.hasOwn(copy, domain)) {
    const inventory = copy[domain as keyof typeof copy];
    if (status === "partial") {
      const [, shown, total] = /Showing (\d+) of (\d+)/u.exec(notice.message) ?? [];
      if (shown && total) {
        const number = new Intl.NumberFormat(language);
        message = formatMessage(copy.partial, { shown: number.format(Number(shown)), total: number.format(Number(total)), inventory });
      }
    } else if (status === "error") message = formatMessage(copy.inventoryError, { inventory });
    else if (status === "unsupported") message = formatMessage(copy.inventoryUnavailable, { inventory });
    else if (status === "loading") message = formatMessage(copy.inventoryLoading, { inventory, suffix: notice.message.includes(";") ? copy.lastKnownSuffix : "" });
  }
  return message ? { ...notice, message } : notice;
}
