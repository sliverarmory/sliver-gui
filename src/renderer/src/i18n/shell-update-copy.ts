import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";

/** Values are ordered English, Spanish, French, Japanese, Ukrainian, Brazilian Portuguese, German. */
type LocalizedText = readonly [string, string, string, string, string, string, string];

const languageIndex = {
  en: 0,
  es: 1,
  fr: 2,
  ja: 3,
  uk: 4,
  "pt-BR": 5,
  de: 6,
} as const satisfies Record<ApplicationLanguage, number>;

const copy = {
  updatesUnavailable: ["Updates unavailable", "Actualizaciones no disponibles", "Mises à jour indisponibles", "アップデートは利用できません", "Оновлення недоступні", "Atualizações indisponíveis", "Updates nicht verfügbar"],
  checkFailed: ["Update check failed", "Error al buscar actualizaciones", "Échec de la recherche de mises à jour", "アップデートの確認に失敗しました", "Не вдалося перевірити оновлення", "Falha ao verificar atualizações", "Updateprüfung fehlgeschlagen"],
  checkFailedDescription: ["Sliver Desktop could not check for an update.", "Sliver Desktop no pudo buscar actualizaciones.", "Sliver Desktop n’a pas pu rechercher de mise à jour.", "Sliver Desktop はアップデートを確認できませんでした。", "Sliver Desktop не зміг перевірити оновлення.", "O Sliver Desktop não conseguiu verificar se há atualizações.", "Sliver Desktop konnte nicht nach Updates suchen."],
  restartFailed: ["Restart failed", "Error al reiniciar", "Échec du redémarrage", "再起動に失敗しました", "Не вдалося перезапустити", "Falha ao reiniciar", "Neustart fehlgeschlagen"],
  restartFailedDescription: ["Sliver Desktop could not restart to apply the update.", "Sliver Desktop no pudo reiniciarse para aplicar la actualización.", "Sliver Desktop n’a pas pu redémarrer pour appliquer la mise à jour.", "Sliver Desktop はアップデートを適用するために再起動できませんでした。", "Sliver Desktop не зміг перезапуститися для застосування оновлення.", "O Sliver Desktop não conseguiu reiniciar para aplicar a atualização.", "Sliver Desktop konnte zum Anwenden des Updates nicht neu gestartet werden."],
  restartQuestion: ["Restart to apply the update?", "¿Reiniciar para aplicar la actualización?", "Redémarrer pour appliquer la mise à jour ?", "アップデートを適用するために再起動しますか？", "Перезапустити для застосування оновлення?", "Reiniciar para aplicar a atualização?", "Zum Anwenden des Updates neu starten?"],
  restartWarning: ["Restarting closes every Sliver Desktop window and all managed shells. Save any terminal output and finish in-flight work before continuing.", "Al reiniciar se cerrarán todas las ventanas de Sliver Desktop y las terminales administradas. Guarda la salida de la terminal y termina el trabajo en curso antes de continuar.", "Le redémarrage ferme toutes les fenêtres Sliver Desktop et les shells gérés. Enregistrez la sortie du terminal et terminez les tâches en cours avant de continuer.", "再起動すると、すべての Sliver Desktop ウィンドウと管理対象シェルが閉じます。続行する前にターミナル出力を保存し、実行中の作業を終えてください。", "Перезапуск закриє всі вікна Sliver Desktop і керовані оболонки. Збережіть вивід термінала та завершіть поточну роботу.", "A reinicialização fechará todas as janelas do Sliver Desktop e todos os shells gerenciados. Salve a saída do terminal e conclua o trabalho em andamento antes de continuar.", "Beim Neustart werden alle Sliver-Desktop-Fenster und verwalteten Shells geschlossen. Speichern Sie die Terminalausgabe und schließen Sie laufende Arbeiten ab."],
  later: ["Later", "Más tarde", "Plus tard", "後で", "Пізніше", "Mais tarde", "Später"],
  restartAndUpdate: ["Restart and update", "Reiniciar y actualizar", "Redémarrer et mettre à jour", "再起動してアップデート", "Перезапустити й оновити", "Reiniciar e atualizar", "Neu starten und aktualisieren"],
  applicationUpdate: ["Application update", "Actualización de la aplicación", "Mise à jour de l’application", "アプリのアップデート", "Оновлення застосунку", "Atualização do aplicativo", "Anwendungsupdate"],
  restartSafe: ["Restart when your operator work is safe.", "Reinicia cuando hayas terminado el trabajo de operador en curso.", "Redémarrez lorsque votre travail d’opérateur peut être interrompu sans risque.", "オペレーター作業を安全に中断できるときに再起動してください。", "Перезапустіть, коли операторську роботу можна безпечно перервати.", "Reinicie quando for seguro interromper o trabalho de operador.", "Starten Sie neu, wenn Ihre Operatorarbeit sicher unterbrochen werden kann."],
  preparingUpdate: ["Preparing application update {version}", "Preparando la actualización de la aplicación {version}", "Préparation de la mise à jour de l’application {version}", "アプリのアップデート {version} を準備中", "Підготовка оновлення застосунку {version}", "Preparando a atualização do aplicativo {version}", "Anwendungsupdate {version} wird vorbereitet"],
  downloadingUpdate: ["Downloading application update {version}", "Descargando la actualización de la aplicación {version}", "Téléchargement de la mise à jour de l’application {version}", "アプリのアップデート {version} をダウンロード中", "Завантаження оновлення застосунку {version}", "Baixando a atualização do aplicativo {version}", "Anwendungsupdate {version} wird heruntergeladen"],
  checkForUpdates: ["Check for updates", "Buscar actualizaciones", "Rechercher des mises à jour", "アップデートを確認", "Перевірити оновлення", "Verificar atualizações", "Nach Updates suchen"],
  checkNow: ["Check now", "Comprobar ahora", "Vérifier maintenant", "今すぐ確認", "Перевірити зараз", "Verificar agora", "Jetzt prüfen"],
  upToDateCheckAgain: ["Up to date · {version}. Check again", "Actualizado · {version}. Comprobar de nuevo", "À jour · {version}. Vérifier à nouveau", "最新です · {version}。もう一度確認", "Актуальна версія · {version}. Перевірити знову", "Atualizado · {version}. Verificar novamente", "Aktuell · {version}. Erneut prüfen"],
  upToDate: ["Up to date", "Actualizado", "À jour", "最新です", "Актуальна версія", "Atualizado", "Aktuell"],
  checking: ["Checking…", "Comprobando…", "Vérification…", "確認中…", "Перевірка…", "Verificando…", "Prüfung läuft…"],
  preparing: ["Preparing…", "Preparando…", "Préparation…", "準備中…", "Підготовка…", "Preparando…", "Vorbereitung…"],
  setUpTrust: ["Set up trust", "Configurar confianza", "Configurer la confiance", "信頼を設定", "Налаштувати довіру", "Configurar confiança", "Vertrauen einrichten"],
  restart: ["Restart", "Reiniciar", "Redémarrer", "再起動", "Перезапустити", "Reiniciar", "Neu starten"],
  retry: ["Retry", "Reintentar", "Réessayer", "再試行", "Повторити", "Tentar novamente", "Erneut versuchen"],
  trustRequired: ["Trust setup required", "Se requiere configurar la confianza", "Configuration de la confiance requise", "信頼の設定が必要です", "Потрібне налаштування довіри", "É necessário configurar a confiança", "Vertrauenskonfiguration erforderlich"],
  updateFound: ["Update {version} found", "Se encontró la actualización {version}", "Mise à jour {version} trouvée", "アップデート {version} が見つかりました", "Знайдено оновлення {version}", "Atualização {version} encontrada", "Update {version} gefunden"],
  downloadingVersion: ["Downloading {version}", "Descargando {version}", "Téléchargement de {version}", "{version} をダウンロード中", "Завантаження {version}", "Baixando {version}", "{version} wird heruntergeladen"],
  updateReady: ["Update {version} ready", "Actualización {version} lista", "Mise à jour {version} prête", "アップデート {version} の準備ができました", "Оновлення {version} готове", "Atualização {version} pronta", "Update {version} bereit"],
  updateFailed: ["Update failed", "Error de actualización", "Échec de la mise à jour", "アップデートに失敗しました", "Не вдалося оновити", "Falha na atualização", "Update fehlgeschlagen"],
  version: ["Version {version}", "Versión {version}", "Version {version}", "バージョン {version}", "Версія {version}", "Versão {version}", "Version {version}"],
  announcementsUnavailable: ["Application updates unavailable. {reason}", "Actualizaciones de la aplicación no disponibles. {reason}", "Mises à jour de l’application indisponibles. {reason}", "アプリのアップデートは利用できません。{reason}", "Оновлення застосунку недоступні. {reason}", "Atualizações do aplicativo indisponíveis. {reason}", "Anwendungsupdates nicht verfügbar. {reason}"],
  announcementsReady: ["Application updater ready.", "El actualizador de la aplicación está listo.", "Le module de mise à jour est prêt.", "アプリのアップデート機能を利用できます。", "Система оновлення застосунку готова.", "O atualizador do aplicativo está pronto.", "Anwendungsupdater bereit."],
  announcementsChecking: ["Checking for application updates.", "Buscando actualizaciones de la aplicación.", "Recherche de mises à jour de l’application.", "アプリのアップデートを確認中です。", "Перевірка оновлень застосунку.", "Verificando atualizações do aplicativo.", "Anwendungsupdates werden gesucht."],
  announcementsTrust: ["Update trust setup required. {message}", "Se requiere configurar la confianza para actualizar. {message}", "Configuration de la confiance requise pour la mise à jour. {message}", "アップデートの信頼設定が必要です。{message}", "Для оновлення потрібно налаштувати довіру. {message}", "É necessário configurar a confiança para atualizar. {message}", "Vertrauenskonfiguration für das Update erforderlich. {message}"],
  announcementsFound: ["Application update {version} found.", "Se encontró la actualización {version} de la aplicación.", "Mise à jour {version} de l’application trouvée.", "アプリのアップデート {version} が見つかりました。", "Знайдено оновлення застосунку {version}.", "Atualização {version} do aplicativo encontrada.", "Anwendungsupdate {version} gefunden."],
  announcementsDownloading: ["Downloading application update {version}: {percent} percent.", "Descargando la actualización {version} de la aplicación: {percent} por ciento.", "Téléchargement de la mise à jour {version} de l’application : {percent} pour cent.", "アプリのアップデート {version} をダウンロード中: {percent} パーセント。", "Завантаження оновлення застосунку {version}: {percent} відсотків.", "Baixando a atualização {version} do aplicativo: {percent} por cento.", "Anwendungsupdate {version} wird heruntergeladen: {percent} Prozent."],
  announcementsInstall: ["Application update {version} is ready to install.", "La actualización {version} de la aplicación está lista para instalar.", "La mise à jour {version} de l’application est prête à être installée.", "アプリのアップデート {version} をインストールできます。", "Оновлення застосунку {version} готове до встановлення.", "A atualização {version} do aplicativo está pronta para instalar.", "Anwendungsupdate {version} kann installiert werden."],
  announcementsUpToDate: ["Sliver Desktop {version} is up to date.", "Sliver Desktop {version} está actualizado.", "Sliver Desktop {version} est à jour.", "Sliver Desktop {version} は最新です。", "Sliver Desktop {version} має актуальну версію.", "O Sliver Desktop {version} está atualizado.", "Sliver Desktop {version} ist auf dem neuesten Stand."],
  announcementsFailed: ["Application update failed. {error}", "Error al actualizar la aplicación. {error}", "Échec de la mise à jour de l’application. {error}", "アプリのアップデートに失敗しました。{error}", "Не вдалося оновити застосунок. {error}", "Falha na atualização do aplicativo. {error}", "Anwendungsupdate fehlgeschlagen. {error}"],
} as const satisfies Record<string, LocalizedText>;

export type UpdateCopyKey = keyof typeof copy;
export const updateCopyKeys = Object.keys(copy) as UpdateCopyKey[];

export function updateText(language: ApplicationLanguage, key: UpdateCopyKey): string {
  return copy[key][languageIndex[language]];
}
