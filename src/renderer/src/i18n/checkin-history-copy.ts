import { makeFeatureCatalog } from "./feature-catalog";

export const CHECKIN_HISTORY_COPY = makeFeatureCatalog({
  title: ["Check-in history", "Rückmeldeverlauf", "Historial de contactos", "Historique des contacts", "チェックイン履歴", "Histórico de contatos", "Історія зв’язку"],
  empty: ["No check-ins to display.", "Keine Rückmeldungen anzuzeigen.", "No hay contactos para mostrar.", "Aucun contact à afficher.", "表示するチェックインはありません。", "Nenhum contato para exibir.", "Немає даних про зв’язок."],
  window: ["Last 60 s", "Letzte 60 s", "Últimos 60 s", "60 dernières s", "直近60秒", "Últimos 60 s", "Останні 60 с"],
  now: ["Now", "Jetzt", "Ahora", "Maintenant", "現在", "Agora", "Зараз"],
  timeRemaining: ["Time to next check-in", "Zeit bis zur nächsten Rückmeldung", "Tiempo hasta el próximo contacto", "Temps avant le prochain contact", "次のチェックインまで", "Tempo até o próximo contato", "Час до наступного зв’язку"],
  previous: ["Previous channels", "Vorherige Kanäle", "Canales anteriores", "Canaux précédents", "前のチャンネル", "Canais anteriores", "Попередні канали"],
  next: ["Next channels", "Nächste Kanäle", "Canales siguientes", "Canaux suivants", "次のチャンネル", "Próximos canais", "Наступні канали"],
  lock: ["Lock", "Synchron", "En fase", "En phase", "同期", "Em fase", "У фазі"],
  out: ["Out of phase", "Außer Phase", "Fuera de fase", "Hors phase", "位相逸脱", "Fora de fase", "Поза фазою"],
  live: ["Live", "Live", "En vivo", "En direct", "ライブ", "Ao vivo", "Наживо"],
  inactive: ["Inactive", "Inaktiv", "Inactivo", "Inactif", "非アクティブ", "Inativo", "Неактивний"],
  stale: ["Last known", "Letzter Stand", "Último estado", "Dernier état", "最終確認", "Último estado", "Останній стан"],
  unknown: ["Unknown", "Unbekannt", "Desconocido", "Inconnu", "不明", "Desconhecido", "Невідомо"],
  skew: ["Clock skew", "Zeitversatz", "Desfase horario", "Écart d’horloge", "時計のずれ", "Desvio de relógio", "Зсув годинника"],
});
