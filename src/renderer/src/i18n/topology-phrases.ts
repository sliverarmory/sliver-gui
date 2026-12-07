import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";
import { makeFeatureCatalog, type FeatureTranslationRow } from "./feature-catalog";

const rows = {
  "This client": ["This client", "Dieser Client", "Este cliente", "Ce client", "このクライアント", "Este cliente", "Цей клієнт"],
  "Operator console": ["Operator console", "Operatorkonsole", "Consola del operador", "Console de l’opérateur", "オペレーターコンソール", "Console do operador", "Консоль оператора"],
  "Connected": ["Connected", "Verbunden", "Conectado", "Connecté", "接続済み", "Conectado", "Підключено"],
  "Connecting": ["Connecting", "Verbindung wird hergestellt", "Conectando", "Connexion en cours", "接続中", "Conectando", "Підключення"],
  "Disconnected": ["Disconnected", "Getrennt", "Desconectado", "Déconnecté", "切断済み", "Desconectado", "Відключено"],
  "Degraded": ["Degraded", "Beeinträchtigt", "Degradado", "Dégradé", "低下", "Degradado", "Погіршено"],
  "Reconnecting": ["Reconnecting", "Erneute Verbindung", "Reconectando", "Reconnexion en cours", "再接続中", "Reconectando", "Повторне підключення"],
  "Error": ["Error", "Fehler", "Error", "Erreur", "エラー", "Erro", "Помилка"],
  "Unknown": ["Unknown", "Unbekannt", "Desconocido", "Inconnu", "不明", "Desconhecido", "Невідомо"],
  "Offline": ["Offline", "Offline", "Sin conexión", "Hors ligne", "オフライン", "Offline", "Не в мережі"],
  "Online": ["Online", "Online", "En línea", "En ligne", "オンライン", "Online", "У мережі"],
  "Active": ["Active", "Aktiv", "Activo", "Actif", "アクティブ", "Ativo", "Активний"],
  "Dead": ["Dead", "Inaktiv", "Inactivo", "Inactif", "停止", "Inativo", "Неактивний"],
  "On time": ["On time", "Pünktlich", "A tiempo", "À l’heure", "予定どおり", "No prazo", "Вчасно"],
  "Overdue": ["Overdue", "Überfällig", "Atrasado", "En retard", "期限超過", "Atrasado", "Прострочено"],
  "Registered": ["Registered", "Registriert", "Registrado", "Enregistré", "登録済み", "Registrado", "Зареєстровано"],
  "Managed server": ["Managed server", "Verwalteter Server", "Servidor administrado", "Serveur géré", "管理対象サーバー", "Servidor gerenciado", "Керований сервер"],
  "Hosting unknown": ["Hosting unknown", "Hosting unbekannt", "Alojamiento desconocido", "Hébergement inconnu", "ホスティング不明", "Hospedagem desconhecida", "Хостинг невідомий"],
  "Sliver server": ["Sliver server", "Sliver-Server", "Servidor Sliver", "Serveur Sliver", "Sliver サーバー", "Servidor Sliver", "Сервер Sliver"],
  "No server connected": ["No server connected", "Kein Server verbunden", "Ningún servidor conectado", "Aucun serveur connecté", "接続中のサーバーはありません", "Nenhum servidor conectado", "Немає підключеного сервера"],
  "Resource group": ["Resource group", "Ressourcengruppe", "Grupo de recursos", "Groupe de ressources", "リソースグループ", "Grupo de recursos", "Група ресурсів"],
  "Reported relay": ["Reported relay", "Gemeldeter Relay", "Relé informado", "Relais signalé", "報告されたリレー", "Relay informado", "Повідомлений ретранслятор"],
  "Last known relay": ["Last known relay", "Zuletzt bekannter Relay", "Último relé conocido", "Dernier relais connu", "最後に確認されたリレー", "Último relay conhecido", "Останній відомий ретранслятор"],
  "Server-reported operator": ["Server-reported operator", "Vom Server gemeldeter Operator", "Operador informado por el servidor", "Opérateur signalé par le serveur", "サーバーが報告したオペレーター", "Operador informado pelo servidor", "Оператор за даними сервера"],
  "Server-reported external builder": ["Server-reported external builder", "Vom Server gemeldeter externer Builder", "Constructor externo informado por el servidor", "Générateur externe signalé par le serveur", "サーバーが報告した外部ビルダー", "Compilador externo informado pelo servidor", "Зовнішній збирач за даними сервера"],
  "Server-reported crackstation": ["Server-reported crackstation", "Vom Server gemeldete Crackstation", "Estación de cracking informada por el servidor", "Station de craquage signalée par le serveur", "サーバーが報告したクラッキングステーション", "Estação de cracking informada pelo servidor", "Станція зламу за даними сервера"],
  "Reported address": ["Reported address", "Gemeldete Adresse", "Dirección informada", "Adresse signalée", "報告されたアドレス", "Endereço informado", "Повідомлена адреса"],
  "Last known address": ["Last known address", "Zuletzt bekannte Adresse", "Última dirección conocida", "Dernière adresse connue", "最後に確認されたアドレス", "Último endereço conhecido", "Остання відома адреса"],
  "Failed (cached)": ["Failed (cached)", "Fehlgeschlagen (gespeichert)", "Falló (en caché)", "Échec (en cache)", "失敗（キャッシュ）", "Falhou (em cache)", "Помилка (з кешу)"],
  "Stopped (cached)": ["Stopped (cached)", "Gestoppt (gespeichert)", "Detenido (en caché)", "Arrêté (en cache)", "停止（キャッシュ）", "Parado (em cache)", "Зупинено (з кешу)"],
  "Running (cached)": ["Running (cached)", "Läuft (gespeichert)", "En ejecución (en caché)", "En cours (en cache)", "実行中（キャッシュ）", "Em execução (em cache)", "Виконується (з кешу)"],
  "Provisioning (cached)": ["Provisioning (cached)", "Bereitstellung (gespeichert)", "Aprovisionando (en caché)", "Provisionnement (en cache)", "プロビジョニング中（キャッシュ）", "Provisionando (em cache)", "Розгортання (з кешу)"],
  "Removing (cached)": ["Removing (cached)", "Wird entfernt (gespeichert)", "Eliminando (en caché)", "Suppression (en cache)", "削除中（キャッシュ）", "Removendo (em cache)", "Видалення (з кешу)"],
  "Status unknown": ["Status unknown", "Status unbekannt", "Estado desconocido", "État inconnu", "状態不明", "Status desconhecido", "Стан невідомий"],
  "Targets unhealthy (cached)": ["Targets unhealthy (cached)", "Ziele fehlerhaft (gespeichert)", "Destinos no saludables (en caché)", "Cibles défaillantes (en cache)", "対象に異常（キャッシュ）", "Destinos não saudáveis (em cache)", "Цілі несправні (з кешу)"],
  "Targets healthy (cached)": ["Targets healthy (cached)", "Ziele fehlerfrei (gespeichert)", "Destinos saludables (en caché)", "Cibles saines (en cache)", "対象は正常（キャッシュ）", "Destinos saudáveis (em cache)", "Цілі справні (з кешу)"],
  "Installed (cached)": ["Installed (cached)", "Installiert (gespeichert)", "Instalado (en caché)", "Installé (en cache)", "インストール済み（キャッシュ）", "Instalado (em cache)", "Встановлено (з кешу)"],
  "Degraded (cached)": ["Degraded (cached)", "Beeinträchtigt (gespeichert)", "Degradado (en caché)", "Dégradé (en cache)", "低下（キャッシュ）", "Degradado (em cache)", "Погіршено (з кешу)"],
  "Outcome unknown": ["Outcome unknown", "Ergebnis unbekannt", "Resultado desconocido", "Résultat inconnu", "結果不明", "Resultado desconhecido", "Результат невідомий"],
  "Installing (cached)": ["Installing (cached)", "Installation (gespeichert)", "Instalando (en caché)", "Installation (en cache)", "インストール中（キャッシュ）", "Instalando (em cache)", "Встановлення (з кешу)"],
  "Job ID unconfirmed": ["Job ID unconfirmed", "Job-ID nicht bestätigt", "ID de tarea sin confirmar", "ID de tâche non confirmé", "ジョブ ID 未確認", "ID do job não confirmado", "ID завдання не підтверджено"],
  "Job reported": ["Job reported", "Job gemeldet", "Tarea informada", "Tâche signalée", "ジョブが報告されました", "Job informado", "Завдання повідомлено"],
  "Job details changed": ["Job details changed", "Jobdetails geändert", "Cambios en la tarea", "Détails de la tâche modifiés", "ジョブの詳細が変更されました", "Detalhes do job alterados", "Дані завдання змінилися"],
  "Job not in inventory": ["Job not in inventory", "Job nicht im Bestand", "Tarea no incluida en el inventario", "Tâche absente de l’inventaire", "ジョブが一覧にありません", "Job ausente do inventário", "Завдання немає в переліку"],
  "Saved listener association": ["Saved listener association", "Gespeicherte Listener-Zuordnung", "Asociación de listener guardada", "Association d’écouteur enregistrée", "保存されたリスナーの関連付け", "Associação de listener salva", "Збережений зв’язок слухача"],
} satisfies Record<string, FeatureTranslationRow>;

export const TOPOLOGY_PHRASES = makeFeatureCatalog(rows);

export function translateTopologyPhrase(value: string, language: ApplicationLanguage): string {
  return TOPOLOGY_PHRASES[language][value as keyof typeof rows] ?? value;
}
