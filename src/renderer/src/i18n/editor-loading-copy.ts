import { makeFeatureCatalog } from "./feature-catalog";

export const editorLoadingCopy = makeFeatureCatalog({
  loading: ["Loading editor…", "Editor wird geladen…", "Cargando editor…", "Chargement de l’éditeur…", "エディターを読み込み中…", "Carregando editor…", "Завантаження редактора…"],
  loadFailed: ["The code editor could not be loaded. Reopen this view to try again.", "Der Codeeditor konnte nicht geladen werden. Öffnen Sie diese Ansicht erneut.", "No se pudo cargar el editor de código. Vuelve a abrir esta vista para intentarlo de nuevo.", "Impossible de charger l’éditeur de code. Rouvrez cette vue pour réessayer.", "コードエディターを読み込めませんでした。この画面を開き直して再試行してください。", "Não foi possível carregar o editor de código. Abra esta visualização novamente para tentar outra vez.", "Не вдалося завантажити редактор коду. Відкрийте це подання знову й повторіть спробу."],
});
