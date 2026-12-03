import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";
import { makeFeatureCatalog } from "./feature-catalog";
import { formatMessage } from "./messages";

/** Presentation labels applied to decoded beacon responses; backend values remain untouched. */
const responseLabels = makeFeatureCatalog({
  "Target error": ["Target error", "Zielfehler", "Error del objetivo", "Erreur de la cible", "ターゲットのエラー", "Erro do alvo", "Помилка цілі"],
  "Files": ["Files", "Dateien", "Archivos", "Fichiers", "ファイル", "Arquivos", "Файли"],
  "Memory files": ["Memory files", "Speicherdateien", "Archivos de memoria", "Fichiers mémoire", "メモリファイル", "Arquivos de memória", "Файли пам’яті"],
  "Processes": ["Processes", "Prozesse", "Procesos", "Processus", "プロセス", "Processos", "Процеси"],
  "Interfaces": ["Interfaces", "Schnittstellen", "Interfaces", "Interfaces", "インターフェース", "Interfaces", "Інтерфейси"],
  "Environment variables": ["Environment variables", "Umgebungsvariablen", "Variables de entorno", "Variables d’environnement", "環境変数", "Variáveis de ambiente", "Змінні середовища"],
  "Connections": ["Connections", "Verbindungen", "Conexiones", "Connexions", "接続", "Conexões", "З’єднання"],
  "Mounts": ["Mounts", "Einhängepunkte", "Montajes", "Montages", "マウント", "Montagens", "Монтування"],
  "File contents": ["File contents", "Dateiinhalt", "Contenido del archivo", "Contenu du fichier", "ファイルの内容", "Conteúdo do arquivo", "Вміст файлу"],
  "Matches": ["Matches", "Treffer", "Coincidencias", "Correspondances", "一致項目", "Correspondências", "Збіги"],
  "Files without matches": ["Files without matches", "Dateien ohne Treffer", "Archivos sin coincidencias", "Fichiers sans correspondance", "一致しないファイル", "Arquivos sem correspondências", "Файли без збігів"],
  "Registry value": ["Registry value", "Registrierungswert", "Valor del registro", "Valeur du registre", "レジストリ値", "Valor do registro", "Значення реєстру"],
  "Binary value": ["Binary value", "Binärwert", "Valor binario", "Valeur binaire", "バイナリ値", "Valor binário", "Двійкове значення"],
  "Registry value details": ["Registry value details", "Details des Registrierungswerts", "Detalles del valor del registro", "Détails de la valeur du registre", "レジストリ値の詳細", "Detalhes do valor do registro", "Відомості про значення реєстру"],
  "Subkeys": ["Subkeys", "Unterschlüssel", "Subclaves", "Sous-clés", "サブキー", "Subchaves", "Підключі"],
  "Value names": ["Value names", "Wertnamen", "Nombres de valores", "Noms des valeurs", "値の名前", "Nomes dos valores", "Назви значень"],
  "Services": ["Services", "Dienste", "Servicios", "Services", "サービス", "Serviços", "Служби"],
  "Service details": ["Service details", "Dienstdetails", "Detalles del servicio", "Détails du service", "サービスの詳細", "Detalhes do serviço", "Відомості про службу"],
  "Additional service details": ["Additional service details", "Weitere Dienstdetails", "Detalles adicionales del servicio", "Détails supplémentaires du service", "サービスの追加詳細", "Detalhes adicionais do serviço", "Додаткові відомості про службу"],
  "Process": ["Process", "Prozess", "Proceso", "Processus", "プロセス", "Processo", "Процес"],
  "Standard output": ["Standard output", "Standardausgabe", "Salida estándar", "Sortie standard", "標準出力", "Saída padrão", "Стандартний вивід"],
  "Standard error": ["Standard error", "Standardfehler", "Error estándar", "Erreur standard", "標準エラー", "Erro padrão", "Стандартний потік помилок"],
  "Output": ["Output", "Ausgabe", "Salida", "Sortie", "出力", "Saída", "Вивід"],
  "Identity": ["Identity", "Identität", "Identidad", "Identité", "ID", "Identidade", "Ідентичність"],
  "Privileges": ["Privileges", "Berechtigungen", "Privilegios", "Privilèges", "権限", "Privilégios", "Привілеї"],
  "Background processes": ["Background processes", "Hintergrundprozesse", "Procesos en segundo plano", "Processus en arrière-plan", "バックグラウンドプロセス", "Processos em segundo plano", "Фонові процеси"],
  "Response details": ["Response details", "Antwortdetails", "Detalles de la respuesta", "Détails de la réponse", "応答の詳細", "Detalhes da resposta", "Відомості про відповідь"],
  "Result": ["Result", "Ergebnis", "Resultado", "Résultat", "結果", "Resultado", "Результат"],
  "Name": ["Name", "Name", "Nombre", "Nom", "名前", "Nome", "Назва"],
  "Type": ["Type", "Typ", "Tipo", "Type", "種類", "Tipo", "Тип"],
  "Directory": ["Directory", "Verzeichnis", "Directorio", "Dossier", "ディレクトリ", "Diretório", "Каталог"],
  "File": ["File", "Datei", "Archivo", "Fichier", "ファイル", "Arquivo", "Файл"],
  "Size": ["Size", "Größe", "Tamaño", "Taille", "サイズ", "Tamanho", "Розмір"],
  "Modified": ["Modified", "Geändert", "Modificado", "Modifié", "更新日時", "Modificado", "Змінено"],
  "Mode": ["Mode", "Modus", "Modo", "Mode", "モード", "Modo", "Режим"],
  "Link": ["Link", "Verknüpfung", "Enlace", "Lien", "リンク", "Link", "Посилання"],
  "Display name": ["Display name", "Anzeigename", "Nombre para mostrar", "Nom affiché", "表示名", "Nome de exibição", "Відображувана назва"],
  "Status": ["Status", "Status", "Estado", "État", "状態", "Status", "Стан"],
  "Startup": ["Startup", "Starttyp", "Inicio", "Démarrage", "起動方法", "Inicialização", "Тип запуску"],
  "Binary path": ["Binary path", "Binärpfad", "Ruta binaria", "Chemin binaire", "バイナリのパス", "Caminho do binário", "Шлях до двійкового файлу"],
  "Account": ["Account", "Konto", "Cuenta", "Compte", "アカウント", "Conta", "Обліковий запис"],
  "Description": ["Description", "Beschreibung", "Descripción", "Description", "説明", "Descrição", "Опис"],
  "Executable": ["Executable", "Ausführbare Datei", "Ejecutable", "Exécutable", "実行ファイル", "Executável", "Виконуваний файл"],
  "Owner": ["Owner", "Besitzer", "Propietario", "Propriétaire", "所有者", "Proprietário", "Власник"],
  "Architecture": ["Architecture", "Architektur", "Arquitectura", "Architecture", "アーキテクチャ", "Arquitetura", "Архітектура"],
  "Session": ["Session", "Sitzung", "Sesión", "Session", "セッション", "Sessão", "Сеанс"],
  "Command line": ["Command line", "Befehlszeile", "Línea de comandos", "Ligne de commande", "コマンドライン", "Linha de comando", "Командний рядок"],
  "Index": ["Index", "Index", "Índice", "Index", "インデックス", "Índice", "Індекс"],
  "Addresses": ["Addresses", "Adressen", "Direcciones", "Adresses", "アドレス", "Endereços", "Адреси"],
  "Value": ["Value", "Wert", "Valor", "Valeur", "値", "Valor", "Значення"],
  "Protocol": ["Protocol", "Protokoll", "Protocolo", "Protocole", "プロトコル", "Protocolo", "Протокол"],
  "Local IP": ["Local IP", "Lokale IP", "IP local", "IP locale", "ローカル IP", "IP local", "Локальна IP"],
  "Local port": ["Local port", "Lokaler Port", "Puerto local", "Port local", "ローカルポート", "Porta local", "Локальний порт"],
  "Remote IP": ["Remote IP", "Entfernte IP", "IP remota", "IP distante", "リモート IP", "IP remoto", "Віддалена IP"],
  "Remote port": ["Remote port", "Entfernter Port", "Puerto remoto", "Port distant", "リモートポート", "Porta remota", "Віддалений порт"],
  "State": ["State", "Zustand", "Estado", "État", "状態", "Estado", "Стан"],
  "Volume": ["Volume", "Volume", "Volumen", "Volume", "ボリューム", "Volume", "Том"],
  "Mount point": ["Mount point", "Einhängepunkt", "Punto de montaje", "Point de montage", "マウントポイント", "Ponto de montagem", "Точка монтування"],
  "Filesystem": ["Filesystem", "Dateisystem", "Sistema de archivos", "Système de fichiers", "ファイルシステム", "Sistema de arquivos", "Файлова система"],
  "Label": ["Label", "Bezeichnung", "Etiqueta", "Étiquette", "ラベル", "Rótulo", "Мітка"],
  "Used": ["Used", "Belegt", "Usado", "Utilisé", "使用済み", "Usado", "Використано"],
  "Free": ["Free", "Frei", "Libre", "Libre", "空き", "Livre", "Вільно"],
  "Total": ["Total", "Gesamt", "Total", "Total", "合計", "Total", "Усього"],
  "Options": ["Options", "Optionen", "Opciones", "Options", "オプション", "Opções", "Параметри"],
  "Path": ["Path", "Pfad", "Ruta", "Chemin", "パス", "Caminho", "Шлях"],
  "Line": ["Line", "Zeile", "Línea", "Ligne", "行", "Linha", "Рядок"],
  "Match": ["Match", "Treffer", "Coincidencia", "Correspondance", "一致", "Correspondência", "Збіг"],
  "Before": ["Before", "Davor", "Antes", "Avant", "前", "Antes", "До"],
  "After": ["After", "Danach", "Después", "Après", "後", "Depois", "Після"],
  "Binary": ["Binary", "Binär", "Binario", "Binaire", "バイナリ", "Binário", "Двійковий"],
  "Subkey": ["Subkey", "Unterschlüssel", "Subclave", "Sous-clé", "サブキー", "Subchave", "Підключ"],
  "Exit code": ["Exit code", "Exitcode", "Código de salida", "Code de sortie", "終了コード", "Código de saída", "Код виходу"],
  "Enabled": ["Enabled", "Aktiviert", "Habilitado", "Activé", "有効", "Habilitado", "Увімкнено"],
  "Enabled by default": ["Enabled by default", "Standardmäßig aktiviert", "Habilitado de forma predeterminada", "Activé par défaut", "既定で有効", "Habilitado por padrão", "Увімкнено за замовчуванням"],
  "Process integrity": ["Process integrity", "Prozessintegrität", "Integridad del proceso", "Intégrité du processus", "プロセスの整合性", "Integridade do processo", "Цілісність процесу"],
  "Process name": ["Process name", "Prozessname", "Nombre del proceso", "Nom du processus", "プロセス名", "Nome do processo", "Назва процесу"],
  "Search path": ["Search path", "Suchpfad", "Ruta de búsqueda", "Chemin de recherche", "検索パス", "Caminho de busca", "Шлях пошуку"],
  "Error": ["Error", "Fehler", "Error", "Erreur", "エラー", "Erro", "Помилка"],
  "Reason": ["Reason", "Grund", "Motivo", "Raison", "理由", "Motivo", "Причина"],
  "Message": ["Message", "Meldung", "Mensaje", "Message", "メッセージ", "Mensagem", "Повідомлення"],
  "Scan details": ["Scan details", "Scandetails", "Detalles del análisis", "Détails de l’analyse", "スキャンの詳細", "Detalhes da análise", "Відомості про сканування"],
  "Timezone": ["Timezone", "Zeitzone", "Zona horaria", "Fuseau horaire", "タイムゾーン", "Fuso horário", "Часовий пояс"],
  "Timezone offset": ["Timezone offset", "Zeitzonenversatz", "Desfase horario", "Décalage horaire", "タイムゾーンのオフセット", "Deslocamento do fuso horário", "Зсув часового поясу"],
  "Unknown": ["Unknown", "Unbekannt", "Desconocido", "Inconnu", "不明", "Desconhecido", "Невідомо"],
  "Stopped": ["Stopped", "Gestoppt", "Detenido", "Arrêté", "停止", "Parado", "Зупинено"],
  "Start pending": ["Start pending", "Start ausstehend", "Inicio pendiente", "Démarrage en attente", "起動待機中", "Inicialização pendente", "Очікує запуску"],
  "Stop pending": ["Stop pending", "Stopp ausstehend", "Detención pendiente", "Arrêt en attente", "停止待機中", "Parada pendente", "Очікує зупинки"],
  "Running": ["Running", "Läuft", "En ejecución", "En cours", "実行中", "Em execução", "Працює"],
  "Continue pending": ["Continue pending", "Fortsetzung ausstehend", "Reanudación pendiente", "Reprise en attente", "再開待機中", "Continuação pendente", "Очікує продовження"],
  "Pause pending": ["Pause pending", "Pause ausstehend", "Pausa pendiente", "Pause en attente", "一時停止待機中", "Pausa pendente", "Очікує призупинення"],
  "Paused": ["Paused", "Pausiert", "En pausa", "En pause", "一時停止", "Pausado", "Призупинено"],
  "Boot": ["Boot", "Boot", "Arranque", "Démarrage", "ブート", "Inicialização", "Завантаження"],
  "System": ["System", "System", "Sistema", "Système", "システム", "Sistema", "Система"],
  "Automatic": ["Automatic", "Automatisch", "Automático", "Automatique", "自動", "Automático", "Автоматично"],
  "Manual": ["Manual", "Manuell", "Manual", "Manuel", "手動", "Manual", "Вручну"],
  "Disabled": ["Disabled", "Deaktiviert", "Deshabilitado", "Désactivé", "無効", "Desativado", "Вимкнено"],
  "Not reported by target": ["Not reported by target", "Vom Ziel nicht gemeldet", "No informado por el objetivo", "Non signalé par la cible", "ターゲットから報告なし", "Não informado pelo alvo", "Не повідомлено ціллю"],
  "String": ["String", "Zeichenfolge", "Cadena", "Chaîne", "文字列", "Texto", "Рядок"],
  "Binary output": ["Binary output", "Binärausgabe", "Salida binaria", "Sortie binaire", "バイナリ出力", "Saída binária", "Двійковий вивід"],
  "Yes": ["Yes", "Ja", "Sí", "Oui", "はい", "Sim", "Так"],
  "No": ["No", "Nein", "No", "Non", "いいえ", "Não", "Ні"],
});

const dynamicCopy = makeFeatureCatalog({
  noAdditionalOutput: ["The target returned a completed response without additional output.", "Das Ziel lieferte eine abgeschlossene Antwort ohne weitere Ausgabe.", "El objetivo devolvió una respuesta completada sin salida adicional.", "La cible a renvoyé une réponse terminée sans autre sortie.", "ターゲットは追加の出力なしで完了応答を返しました。", "O alvo retornou uma resposta concluída sem saída adicional.", "Ціль повернула завершену відповідь без додаткового виводу."],
  outputNumber: ["Output {number}", "Ausgabe {number}", "Salida {number}", "Sortie {number}", "出力 {number}", "Saída {number}", "Вивід {number}"],
  channelNumber: ["Channel {number}", "Kanal {number}", "Canal {number}", "Canal {number}", "チャネル {number}", "Canal {number}", "Канал {number}"],
  detailsFor: ["{name} details", "Details zu {name}", "Detalles de {name}", "Détails de {name}", "{name} の詳細", "Detalhes de {name}", "Відомості про {name}"],
  entryCount: ["{count} entries", "{count} Einträge", "{count} entradas", "{count} entrées", "{count} 件", "{count} entradas", "{count} записів"],
});

export function localizeBeaconResponseLabel(label: string, language: ApplicationLanguage): string {
  const labels = responseLabels[language] as Readonly<Record<string, string>>;
  if (labels[label]) return labels[label];
  const copy = dynamicCopy[language];
  const output = /^Output (\d+)$/u.exec(label);
  if (output) return formatMessage(copy.outputNumber, { number: output[1]! });
  const channel = /^Channel (\S+)$/u.exec(label);
  if (channel) return formatMessage(copy.channelNumber, { number: channel[1]! });
  if (label.endsWith(" details")) return formatMessage(copy.detailsFor, { name: localizeBeaconResponseLabel(label.slice(0, -8), language) });
  if (label.includes(" · ")) return label.split(" · ").map((part) => localizeBeaconResponseLabel(part, language)).join(" · ");
  return label;
}

export function beaconResponseMessage(language: ApplicationLanguage, key: "noAdditionalOutput" | "entryCount", values: Readonly<Record<string, string>> = {}): string {
  return formatMessage(dynamicCopy[language][key], values);
}
