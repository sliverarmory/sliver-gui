import { makeFeatureCatalog, type FeatureTranslationRow } from "./feature-catalog";

// Display text for the topology graph and the renderer-owned projection.
// IDs, provider values, network addresses, and server names remain data.
const rows = {
  infrastructureTopology: ["Infrastructure topology", "Infrastrukturtopologie", "Topología de infraestructura", "Topologie de l’infrastructure", "インフラストラクチャのトポロジー", "Topologia da infraestrutura", "Топологія інфраструктури"],
  zoomOut: ["Zoom out", "Verkleinern", "Alejar", "Dézoomer", "縮小", "Reduzir zoom", "Зменшити масштаб"],
  zoomIn: ["Zoom in", "Vergrößern", "Acercar", "Zoomer", "拡大", "Ampliar zoom", "Збільшити масштаб"],
  fitView: ["Fit view", "Ansicht einpassen", "Ajustar vista", "Ajuster la vue", "表示を合わせる", "Ajustar visualização", "Вмістити у вікні"],
  resetLayout: ["Reset layout", "Layout zurücksetzen", "Restablecer diseño", "Réinitialiser la disposition", "配置をリセット", "Redefinir layout", "Скинути розташування"],
  arranging: ["Arranging infrastructure…", "Infrastruktur wird angeordnet…", "Organizando infraestructura…", "Organisation de l’infrastructure…", "インフラストラクチャを配置中…", "Organizando infraestrutura…", "Розташування інфраструктури…"],
  noMatch: ["No matching infrastructure.", "Keine passende Infrastruktur.", "No hay infraestructura coincidente.", "Aucune infrastructure correspondante.", "一致するインフラストラクチャがありません。", "Nenhuma infraestrutura correspondente.", "Немає відповідної інфраструктури."],
  layoutTimeout: ["Layout took too long. Filter the graph or use the List view.", "Das Layout dauerte zu lange. Filtern Sie den Graphen oder verwenden Sie die Listenansicht.", "El diseño tardó demasiado. Filtre el gráfico o use la vista de lista.", "La disposition a pris trop de temps. Filtrez le graphe ou utilisez la liste.", "配置に時間がかかりすぎました。グラフを絞り込むか、リスト表示を使用してください。", "O layout demorou demais. Filtre o gráfico ou use a visualização em lista.", "Розташування зайняло забагато часу. Відфільтруйте граф або скористайтеся списком."],
  layoutUnavailable: ["Automatic layout is unavailable. The List view remains available.", "Automatisches Layout ist nicht verfügbar. Die Listenansicht bleibt verfügbar.", "El diseño automático no está disponible. La vista de lista sigue disponible.", "La disposition automatique est indisponible. La liste reste accessible.", "自動配置を利用できません。リスト表示は引き続き使用できます。", "O layout automático não está disponível. A visualização em lista continua disponível.", "Автоматичне розташування недоступне. Список залишається доступним."],
  nodeInstructions: ["Press Enter to inspect. Use arrow keys to adjust its display position. Press Escape to deselect.", "Drücken Sie die Eingabetaste für Details. Mit den Pfeiltasten verschieben Sie die Anzeige. Escape hebt die Auswahl auf.", "Pulse Intro para inspeccionar. Use las flechas para ajustar la posición. Pulse Escape para anular la selección.", "Appuyez sur Entrée pour examiner. Utilisez les flèches pour déplacer l’affichage. Échap annule la sélection.", "Enter キーで詳細を表示します。矢印キーで表示位置を調整し、Escape キーで選択を解除します。", "Pressione Enter para inspecionar. Use as setas para ajustar a posição. Pressione Escape para desfazer a seleção.", "Натисніть Enter для перегляду. Стрілками змініть положення. Escape знімає вибір."],
  edgeInstructions: ["Press Enter to inspect this relationship. Press Escape to deselect.", "Drücken Sie die Eingabetaste für Details zu dieser Beziehung. Escape hebt die Auswahl auf.", "Pulse Intro para inspeccionar esta relación. Pulse Escape para anular la selección.", "Appuyez sur Entrée pour examiner cette relation. Échap annule la sélection.", "Enter キーでこの関係の詳細を表示します。Escape キーで選択を解除します。", "Pressione Enter para inspecionar esta relação. Pressione Escape para desfazer a seleção.", "Натисніть Enter для перегляду зв’язку. Escape знімає вибір."],
  current: ["Current", "Aktuell", "Actual", "Actuel", "現在", "Atual", "Поточні"],
  stale: ["Stale", "Veraltet", "Desactualizado", "Périmé", "古い", "Desatualizado", "Застарілі"],
  unknown: ["Unknown", "Unbekannt", "Desconocido", "Inconnu", "不明", "Desconhecido", "Невідомо"],
  live: ["Live", "Live", "En vivo", "En direct", "ライブ", "Ao vivo", "Наживо"],
  periodic: ["Periodic", "Periodisch", "Periódico", "Périodique", "定期的", "Periódico", "Періодично"],
  inactive: ["Inactive", "Inaktiv", "Inactivo", "Inactif", "非アクティブ", "Inativo", "Неактивно"],
  yes: ["Yes", "Ja", "Sí", "Oui", "はい", "Sim", "Так"],
  no: ["No", "Nein", "No", "Non", "いいえ", "Não", "Ні"],
  client: ["Client", "Client", "Cliente", "Client", "クライアント", "Cliente", "Клієнт"],
  server: ["Server", "Server", "Servidor", "Serveur", "サーバー", "Servidor", "Сервер"],
  cloud: ["Cloud", "Cloud", "Nube", "Cloud", "クラウド", "Nuvem", "Хмара"],
  session: ["Session", "Sitzung", "Sesión", "Session", "セッション", "Sessão", "Сеанс"],
  beacon: ["Beacon", "Beacon", "Beacon", "Balise", "ビーコン", "Beacon", "Маячок"],
  operator: ["Operator", "Operator", "Operador", "Opérateur", "オペレーター", "Operador", "Оператор"],
  egress: ["Egress", "Ausgang", "Salida", "Sortie", "送信元", "Saída", "Вихід"],
  crackstation: ["Crackstation", "Crackstation", "Estación de cracking", "Station de craquage", "クラッキングステーション", "Estação de cracking", "Станція зламу"],
  externalBuilder: ["External builder", "Externer Builder", "Constructor externo", "Générateur externe", "外部ビルダー", "Compilador externo", "Зовнішній збирач"],
  httpRedirector: ["HTTP redirector", "HTTP-Redirector", "Redireccionador HTTP", "Redirecteur HTTP", "HTTP リダイレクター", "Redirecionador HTTP", "HTTP-перенаправлювач"],
  gpu: ["GPU", "GPU", "GPU", "GPU", "GPU", "GPU", "GPU"],
  loadBalancer: ["Load balancer", "Lastverteiler", "Balanceador de carga", "Répartiteur de charge", "ロードバランサー", "Balanceador de carga", "Балансувальник навантаження"],
  pivotRelay: ["Pivot relay", "Pivot-Relay", "Relé de pivote", "Relais pivot", "ピボットリレー", "Relay de pivot", "Проміжний вузол pivot"],
} satisfies Record<string, FeatureTranslationRow>;

export const TOPOLOGY_COPY = makeFeatureCatalog(rows);
export type TopologyCopy = typeof TOPOLOGY_COPY.en;
