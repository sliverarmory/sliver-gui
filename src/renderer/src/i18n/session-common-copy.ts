import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";

/** English, Spanish, French, Japanese, Ukrainian, Brazilian Portuguese, German. */
type LocalizedText = readonly [string, string, string, string, string, string, string];

const languageIndex = {
  en: 0, es: 1, fr: 2, ja: 3, uk: 4, "pt-BR": 5, de: 6,
} as const satisfies Record<ApplicationLanguage, number>;

const copy = {
  folders: ["Folders", "Carpetas", "Dossiers", "フォルダー", "Теки", "Pastas", "Ordner"],
  remoteFolders: ["Remote folders", "Carpetas remotas", "Dossiers distants", "リモートフォルダー", "Віддалені теки", "Pastas remotas", "Remote-Ordner"],
  computer: ["Computer", "Equipo", "Ordinateur", "コンピューター", "Комп’ютер", "Computador", "Computer"],
  registryKeys: ["Registry keys", "Claves del registro", "Clés du registre", "レジストリキー", "Ключі реєстру", "Chaves do Registro", "Registrierungsschlüssel"],
  modifyValue: ["Modify value", "Modificar valor", "Modifier la valeur", "値を変更", "Змінити значення", "Modificar valor", "Wert ändern"],
  createKey: ["Create key", "Crear clave", "Créer une clé", "キーを作成", "Створити ключ", "Criar chave", "Schlüssel erstellen"],
  writeValue: ["Write value", "Escribir valor", "Écrire une valeur", "値を書き込む", "Записати значення", "Gravar valor", "Wert schreiben"],
  deleteKey: ["Delete key", "Eliminar clave", "Supprimer la clé", "キーを削除", "Видалити ключ", "Excluir chave", "Schlüssel löschen"],
  newExecution: ["New Execution", "Nueva ejecución", "Nouvelle exécution", "新しい実行", "Нове виконання", "Nova execução", "Neue Ausführung"],
  noExecutions: ["No executions yet.", "Aún no hay ejecuciones.", "Aucune exécution pour le moment.", "まだ実行履歴はありません。", "Виконань ще немає.", "Ainda não há execuções.", "Noch keine Ausführungen."],
  history: ["History", "Historial", "Historique", "履歴", "Історія", "Histórico", "Verlauf"],
  clearHistory: ["Clear history", "Borrar historial", "Effacer l’historique", "履歴を消去", "Очистити історію", "Limpar histórico", "Verlauf löschen"],
  items: ["items", "elementos", "éléments", "項目", "елементи", "itens", "Einträge"],
  interact: ["Interact", "Interactuar", "Interagir", "操作", "Взаємодія", "Interagir", "Interagieren"],
  interactNewWindow: ["Interact in new window", "Interactuar en una ventana nueva", "Interagir dans une nouvelle fenêtre", "新しいウィンドウで操作", "Взаємодіяти в новому вікні", "Interagir em nova janela", "In neuem Fenster interagieren"],
  rename: ["Rename", "Cambiar nombre", "Renommer", "名前を変更", "Перейменувати", "Renomear", "Umbenennen"],
  closeSession: ["Close Session", "Cerrar sesión", "Fermer la session", "セッションを閉じる", "Закрити сеанс", "Fechar sessão", "Sitzung schließen"],
  killSession: ["Kill Session", "Terminar sesión", "Terminer la session", "セッションを強制終了", "Примусово завершити сеанс", "Encerrar sessão", "Sitzung beenden"],
  refreshTargetsFailed: ["Could not refresh targets", "No se pudieron actualizar los objetivos", "Impossible d’actualiser les cibles", "ターゲットを更新できませんでした", "Не вдалося оновити цілі", "Não foi possível atualizar os alvos", "Ziele konnten nicht aktualisiert werden"],
  selectFailed: ["Could not select {mode}", "No se pudo seleccionar {mode}", "Impossible de sélectionner {mode}", "{mode}を選択できませんでした", "Не вдалося вибрати {mode}", "Não foi possível selecionar {mode}", "{mode} konnte nicht ausgewählt werden"],
  session: ["session", "sesión", "session", "セッション", "сеанс", "sessão", "Sitzung"],
  beacon: ["beacon", "beacon", "balise", "ビーコン", "маяк", "beacon", "Beacon"],
  targetChanged: ["Target changed", "El objetivo cambió", "La cible a changé", "ターゲットが変更されました", "Ціль змінилася", "O alvo mudou", "Ziel geändert"],
  targetUnconfirmed: ["The server did not confirm the selected target. Select it again from the live inventory.", "El servidor no confirmó el objetivo seleccionado. Vuelve a seleccionarlo en el inventario actual.", "Le serveur n’a pas confirmé la cible sélectionnée. Sélectionnez-la à nouveau dans l’inventaire actuel.", "サーバーは選択したターゲットを確認できませんでした。現在の一覧からもう一度選択してください。", "Сервер не підтвердив вибрану ціль. Виберіть її знову з поточного списку.", "O servidor não confirmou o alvo selecionado. Selecione-o novamente no inventário atual.", "Der Server hat das ausgewählte Ziel nicht bestätigt. Wählen Sie es erneut aus der aktuellen Liste aus."],
  popOutFailed: ["Could not pop out interaction", "No se pudo abrir la interacción en otra ventana", "Impossible d’ouvrir l’interaction dans une autre fenêtre", "操作を別ウィンドウで開けませんでした", "Не вдалося відкрити взаємодію в окремому вікні", "Não foi possível abrir a interação em outra janela", "Interaktion konnte nicht in einem neuen Fenster geöffnet werden"],
  sessionActionUnavailable: ["Session action unavailable", "Acción de sesión no disponible", "Action de session indisponible", "セッション操作を利用できません", "Дія сеансу недоступна", "Ação de sessão indisponível", "Sitzungsaktion nicht verfügbar"],
  reviewFailed: ["Could not review action", "No se pudo revisar la acción", "Impossible de vérifier l’action", "操作を確認できませんでした", "Не вдалося перевірити дію", "Não foi possível revisar a ação", "Aktion konnte nicht geprüft werden"],
  sessionChanged: ["Session changed", "La sesión cambió", "La session a changé", "セッションが変更されました", "Сеанс змінився", "A sessão mudou", "Sitzung geändert"],
  reviewMismatch: ["The review did not match the selected session. Select it again from the live inventory.", "La revisión no coincide con la sesión seleccionada. Vuelve a seleccionarla en el inventario actual.", "La vérification ne correspond pas à la session sélectionnée. Sélectionnez-la à nouveau dans l’inventaire actuel.", "確認内容が選択したセッションと一致しません。現在の一覧からもう一度選択してください。", "Перевірка не відповідає вибраному сеансу. Виберіть його знову з поточного списку.", "A revisão não corresponde à sessão selecionada. Selecione-a novamente no inventário atual.", "Die Prüfung stimmt nicht mit der ausgewählten Sitzung überein. Wählen Sie sie erneut aus der aktuellen Liste aus."],
  openInteractionFailed: ["Could not open interaction", "No se pudo abrir la interacción", "Impossible d’ouvrir l’interaction", "操作を開けませんでした", "Не вдалося відкрити взаємодію", "Não foi possível abrir a interação", "Interaktion konnte nicht geöffnet werden"],
  reviewSessionFailed: ["Could not review session action", "No se pudo revisar la acción de sesión", "Impossible de vérifier l’action de session", "セッション操作を確認できませんでした", "Не вдалося перевірити дію сеансу", "Não foi possível revisar a ação de sessão", "Sitzungsaktion konnte nicht geprüft werden"],
  reviewExpired: ["The review expired. Review the action again.", "La revisión caducó. Revisa la acción de nuevo.", "La vérification a expiré. Vérifiez de nouveau l’action.", "確認の有効期限が切れました。もう一度操作を確認してください。", "Термін перевірки минув. Перевірте дію ще раз.", "A revisão expirou. Revise a ação novamente.", "Die Prüfung ist abgelaufen. Prüfen Sie die Aktion erneut."],
  targetActionFailed: ["Target action failed", "Falló la acción sobre el objetivo", "Échec de l’action sur la cible", "ターゲット操作に失敗しました", "Не вдалося виконати дію з ціллю", "Falha na ação do alvo", "Zielaktion fehlgeschlagen"],
  targetActionNeedsReview: ["Target action needs review", "La acción sobre el objetivo requiere revisión", "L’action sur la cible doit être vérifiée", "ターゲット操作の確認が必要です", "Дію з ціллю потрібно перевірити", "A ação do alvo precisa de revisão", "Zielaktion muss geprüft werden"],
  outcomesUnconfirmed: ["{count} outcomes were not confirmed.", "No se confirmaron {count} resultados.", "{count} résultats n’ont pas été confirmés.", "{count} 件の結果を確認できませんでした。", "Не підтверджено {count} результатів.", "{count} resultados não foram confirmados.", "{count} Ergebnisse wurden nicht bestätigt."],
  outcomeUnconfirmed: ["{count} outcome was not confirmed.", "No se confirmó {count} resultado.", "{count} résultat n’a pas été confirmé.", "{count} 件の結果を確認できませんでした。", "Не підтверджено {count} результат.", "{count} resultado não foi confirmado.", "{count} Ergebnis wurde nicht bestätigt."],
  fewOutcomesUnconfirmed: ["{count} outcomes were not confirmed.", "No se confirmaron {count} resultados.", "{count} résultats n’ont pas été confirmés.", "{count} 件の結果を確認できませんでした。", "Не підтверджено {count} результати.", "{count} resultados não foram confirmados.", "{count} Ergebnisse wurden nicht bestätigt."],
  targetActionComplete: ["Target action complete", "Acción sobre el objetivo completada", "Action sur la cible terminée", "ターゲット操作が完了しました", "Дію з ціллю завершено", "Ação do alvo concluída", "Zielaktion abgeschlossen"],
  targetResultsRecorded: ["{count} target results recorded.", "Se registraron {count} resultados de objetivos.", "{count} résultats de cible enregistrés.", "{count} 件のターゲット結果を記録しました。", "Записано {count} результатів цілі.", "{count} resultados de alvos registrados.", "{count} Zielergebnisse erfasst."],
  oneTargetResultRecorded: ["{count} target result recorded.", "Se registró {count} resultado de objetivo.", "{count} résultat de cible enregistré.", "{count} 件のターゲット結果を記録しました。", "Записано {count} результат цілі.", "{count} resultado de alvo registrado.", "{count} Zielergebnis erfasst."],
  fewTargetResultsRecorded: ["{count} target results recorded.", "Se registraron {count} resultados de objetivos.", "{count} résultats de cible enregistrés.", "{count} 件のターゲット結果を記録しました。", "Записано {count} результати цілі.", "{count} resultados de alvos registrados.", "{count} Zielergebnisse erfasst."],
} as const satisfies Record<string, LocalizedText>;

export type SessionCommonCopyKey = keyof typeof copy;
export const sessionCommonCopyKeys = Object.keys(copy) as SessionCommonCopyKey[];

export function sessionCommonText(language: ApplicationLanguage, key: SessionCommonCopyKey, values?: Record<string, string | number>): string {
  const value: string = copy[key][languageIndex[language]];
  return values ? value.replace(/\{(\w+)\}/gu, (match, name: string) => String(values[name] ?? match)) : value;
}
