import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";

const en = {
  interactiveTerminal: "Interactive session terminal",
  pasteNul: "Terminal paste cannot contain NUL bytes",
  pasteMax: "Terminal paste exceeds {max} bytes",
  outputTooFast: "Terminal output arrived faster than the runtime could initialize",
  selectionManagerUnsupported: "Unsupported Ghostty selection manager; automatic copy was not disabled",
  copy: "Copy",
  paste: "Paste",
  copyFailed: "Could not copy terminal selection",
  copyFailedDescription: "Clipboard access failed. Select the text and try Copy again.",
  pasteFailed: "Could not paste into terminal",
  pasteFailedDescription: "Use clipboard text of at most 64 KiB without NUL bytes and try Paste again.",
  runtimeUnavailable: "Terminal runtime unavailable",
  displayLimit: "Terminal display is limited to the first 2 MiB of output.",
  executionOutputTerminal: "Execution output terminal",
  loadingOutputTerminal: "Loading output terminal…",
  executionOutputTranscript: "Execution output transcript",
  accessibleTranscriptLimit: "Accessible transcript limited to the first 64 KiB.",
  supportedPlatforms: "Supported platforms",
  unknownPlatform: "OS/Arch unknown",
  time: "Time",
  clear: "Clear",
  calendar: "{label} calendar",
};

export const terminalCommonCopy = {
  en,
  es: {
    interactiveTerminal: "Terminal interactiva de sesión", pasteNul: "El texto pegado en la terminal no puede contener bytes NUL", pasteMax: "El texto pegado en la terminal supera {max} bytes", outputTooFast: "La salida de la terminal llegó antes de que el entorno pudiera inicializarse", selectionManagerUnsupported: "Gestor de selección Ghostty no compatible; no se desactivó la copia automática", copy: "Copiar", paste: "Pegar", copyFailed: "No se pudo copiar la selección de la terminal", copyFailedDescription: "Falló el acceso al portapapeles. Selecciona el texto y vuelve a intentar copiarlo.", pasteFailed: "No se pudo pegar en la terminal", pasteFailedDescription: "Usa texto del portapapeles de hasta 64 KiB, sin bytes NUL, y vuelve a intentar pegarlo.", runtimeUnavailable: "El entorno de la terminal no está disponible", displayLimit: "La pantalla de la terminal se limita a los primeros 2 MiB de salida.", executionOutputTerminal: "Terminal de salida de ejecución", loadingOutputTerminal: "Cargando la terminal de salida…", executionOutputTranscript: "Transcripción de la salida de ejecución", accessibleTranscriptLimit: "La transcripción accesible se limita a los primeros 64 KiB.", supportedPlatforms: "Plataformas compatibles", unknownPlatform: "SO/arquitectura desconocidos", time: "Hora", clear: "Borrar", calendar: "Calendario de {label}",
  },
  fr: {
    interactiveTerminal: "Terminal de session interactif", pasteNul: "Le texte collé dans le terminal ne peut pas contenir d’octets NUL", pasteMax: "Le texte collé dans le terminal dépasse {max} octets", outputTooFast: "La sortie du terminal est arrivée avant l’initialisation de l’environnement", selectionManagerUnsupported: "Gestionnaire de sélection Ghostty non pris en charge ; la copie automatique n’a pas été désactivée", copy: "Copier", paste: "Coller", copyFailed: "Impossible de copier la sélection du terminal", copyFailedDescription: "L’accès au presse-papiers a échoué. Sélectionnez le texte et réessayez de le copier.", pasteFailed: "Impossible de coller dans le terminal", pasteFailedDescription: "Utilisez un texte de presse-papiers de 64 Kio maximum sans octet NUL, puis réessayez.", runtimeUnavailable: "Environnement du terminal indisponible", displayLimit: "L’affichage du terminal est limité aux 2 premiers Mio de sortie.", executionOutputTerminal: "Terminal de sortie d’exécution", loadingOutputTerminal: "Chargement du terminal de sortie…", executionOutputTranscript: "Transcription de la sortie d’exécution", accessibleTranscriptLimit: "La transcription accessible est limitée aux 64 premiers Kio.", supportedPlatforms: "Plateformes prises en charge", unknownPlatform: "OS/architecture inconnus", time: "Heure", clear: "Effacer", calendar: "Calendrier de {label}",
  },
  ja: {
    interactiveTerminal: "対話型セッションターミナル", pasteNul: "ターミナルに貼り付けるテキストに NUL バイトを含めることはできません", pasteMax: "ターミナルに貼り付けるテキストが {max} バイトを超えています", outputTooFast: "ランタイムの初期化より速くターミナル出力が届きました", selectionManagerUnsupported: "Ghostty の選択マネージャーは非対応のため、自動コピーを無効にできませんでした", copy: "コピー", paste: "貼り付け", copyFailed: "ターミナルの選択範囲をコピーできませんでした", copyFailedDescription: "クリップボードにアクセスできませんでした。テキストを選択して再度コピーしてください。", pasteFailed: "ターミナルに貼り付けられませんでした", pasteFailedDescription: "NUL バイトを含まない 64 KiB 以下のクリップボードテキストを使用して、再度貼り付けてください。", runtimeUnavailable: "ターミナルランタイムを利用できません", displayLimit: "ターミナル表示は出力の先頭 2 MiB に制限されます。", executionOutputTerminal: "実行出力ターミナル", loadingOutputTerminal: "出力ターミナルを読み込み中…", executionOutputTranscript: "実行出力の文字起こし", accessibleTranscriptLimit: "アクセシブルな文字起こしは先頭 64 KiB に制限されます。", supportedPlatforms: "対応プラットフォーム", unknownPlatform: "OS/アーキテクチャ不明", time: "時刻", clear: "クリア", calendar: "{label}のカレンダー",
  },
  uk: {
    interactiveTerminal: "Інтерактивний термінал сеансу", pasteNul: "Текст для вставлення в термінал не може містити байтів NUL", pasteMax: "Текст для вставлення в термінал перевищує {max} байтів", outputTooFast: "Вивід термінала надійшов швидше, ніж ініціалізувалося середовище виконання", selectionManagerUnsupported: "Менеджер виділення Ghostty не підтримується; автоматичне копіювання не вимкнено", copy: "Копіювати", paste: "Вставити", copyFailed: "Не вдалося скопіювати виділений текст термінала", copyFailedDescription: "Не вдалося отримати доступ до буфера обміну. Виділіть текст і спробуйте скопіювати ще раз.", pasteFailed: "Не вдалося вставити текст у термінал", pasteFailedDescription: "Використайте текст із буфера обміну розміром до 64 КіБ без байтів NUL і спробуйте ще раз.", runtimeUnavailable: "Середовище виконання термінала недоступне", displayLimit: "Відображення термінала обмежене першими 2 МіБ виводу.", executionOutputTerminal: "Термінал виводу виконання", loadingOutputTerminal: "Завантаження термінала виводу…", executionOutputTranscript: "Текстовий вивід виконання", accessibleTranscriptLimit: "Доступний текстовий вивід обмежено першими 64 КіБ.", supportedPlatforms: "Підтримувані платформи", unknownPlatform: "Невідома ОС/архітектура", time: "Час", clear: "Очистити", calendar: "Календар для {label}",
  },
  "pt-BR": {
    interactiveTerminal: "Terminal interativo da sessão", pasteNul: "O texto colado no terminal não pode conter bytes NUL", pasteMax: "O texto colado no terminal excede {max} bytes", outputTooFast: "A saída do terminal chegou antes da inicialização do ambiente de execução", selectionManagerUnsupported: "Gerenciador de seleção Ghostty não compatível; a cópia automática não foi desativada", copy: "Copiar", paste: "Colar", copyFailed: "Não foi possível copiar a seleção do terminal", copyFailedDescription: "Falha ao acessar a área de transferência. Selecione o texto e tente copiar novamente.", pasteFailed: "Não foi possível colar no terminal", pasteFailedDescription: "Use texto da área de transferência de até 64 KiB, sem bytes NUL, e tente colar novamente.", runtimeUnavailable: "Ambiente de execução do terminal indisponível", displayLimit: "A exibição do terminal está limitada aos primeiros 2 MiB da saída.", executionOutputTerminal: "Terminal da saída de execução", loadingOutputTerminal: "Carregando terminal de saída…", executionOutputTranscript: "Transcrição da saída de execução", accessibleTranscriptLimit: "A transcrição acessível está limitada aos primeiros 64 KiB.", supportedPlatforms: "Plataformas compatíveis", unknownPlatform: "SO/arquitetura desconhecidos", time: "Hora", clear: "Limpar", calendar: "Calendário de {label}",
  },
  de: {
    interactiveTerminal: "Interaktives Sitzungsterminal", pasteNul: "In das Terminal eingefügter Text darf keine NUL-Bytes enthalten", pasteMax: "Der einzufügende Terminaltext überschreitet {max} Bytes", outputTooFast: "Die Terminalausgabe traf ein, bevor die Laufzeit initialisiert werden konnte", selectionManagerUnsupported: "Nicht unterstützter Ghostty-Auswahlmanager; automatisches Kopieren wurde nicht deaktiviert", copy: "Kopieren", paste: "Einfügen", copyFailed: "Terminalauswahl konnte nicht kopiert werden", copyFailedDescription: "Der Zugriff auf die Zwischenablage ist fehlgeschlagen. Wählen Sie den Text aus und versuchen Sie es erneut.", pasteFailed: "Einfügen in das Terminal fehlgeschlagen", pasteFailedDescription: "Verwenden Sie Zwischenablagetext mit höchstens 64 KiB ohne NUL-Bytes und versuchen Sie es erneut.", runtimeUnavailable: "Terminallaufzeit nicht verfügbar", displayLimit: "Die Terminalanzeige ist auf die ersten 2 MiB der Ausgabe begrenzt.", executionOutputTerminal: "Terminal für Ausführungsausgabe", loadingOutputTerminal: "Ausgabeterminal wird geladen…", executionOutputTranscript: "Transkript der Ausführungsausgabe", accessibleTranscriptLimit: "Das barrierefreie Transkript ist auf die ersten 64 KiB begrenzt.", supportedPlatforms: "Unterstützte Plattformen", unknownPlatform: "Betriebssystem/Architektur unbekannt", time: "Uhrzeit", clear: "Löschen", calendar: "Kalender für {label}",
  },
} satisfies Record<ApplicationLanguage, typeof en>;
