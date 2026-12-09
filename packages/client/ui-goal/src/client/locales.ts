/** `goal` namespace dictionaries. */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'phase.active': '进行中的目标',
  'phase.active.disarmed': '待继续的目标',
  'phase.paused': '已暂停的目标',
  'phase.blocked': '受阻的目标',
  'objective.aria': '目标内容',
  'commandInput.aria': '指令输入',
  'action.save': '保存目标',
  'action.cancel': '取消编辑',
  'action.pause': '暂停目标',
  'action.resume': '重试任务',
  'action.resuming': '正在恢复…',
  'action.failed': '操作失败，请重试',
  'failure.supervisor': '监督模型不可用，自主任务未开始。普通聊天请新建标准会话',
  'action.edit': '编辑目标',
  'action.clear': '清除目标',
} satisfies Record<string, string>

/** The goal namespace key union. */
export type GoalKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'phase.active': 'Ongoing Goal',
  'phase.active.disarmed': 'Inactive Goal',
  'phase.paused': 'Paused Goal',
  'phase.blocked': 'Blocked Goal',
  'objective.aria': 'Goal objective',
  'commandInput.aria': 'Command input',
  'action.save': 'Save goal',
  'action.cancel': 'Cancel edit',
  'action.pause': 'Pause goal',
  'action.resume': 'Retry task',
  'action.resuming': 'Resuming…',
  'action.failed': 'The action failed. Try again.',
  'failure.supervisor': 'The supervisor model is unavailable. The autonomous task did not start. Open a new standard conversation to chat.',
  'action.edit': 'Edit goal',
  'action.clear': 'Clear goal',
} satisfies Record<GoalKey, string>

/** Japanese copy, checked against the English keys. */
export const ja = {
  'phase.active': '進行中の目標',
  'phase.active.disarmed': '非アクティブな目標',
  'phase.paused': '一時停止中の目標',
  'phase.blocked': 'ブロックされた目標',
  'objective.aria': '目標の目的',
  'commandInput.aria': 'コマンド入力',
  'action.save': '目標を保存',
  'action.cancel': '編集をキャンセル',
  'action.pause': '目標を一時停止',
  'action.resume': 'タスクを再試行',
  'action.resuming': '再開中…',
  'action.failed': '操作に失敗しました。再試行してください。',
  'failure.supervisor': '監督モデルを利用できないため、自律タスクは開始されませんでした。チャットするには新しい標準会話を開いてください。',
  'action.edit': '目標を編集',
  'action.clear': '目標をクリア',
} satisfies Record<keyof typeof en, string>

/** Spanish dictionary, checked against the English keys. */
export const es = {
  'phase.active': 'Meta en curso',
  'phase.active.disarmed': 'Meta inactiva',
  'phase.paused': 'Objetivo en pausa',
  'phase.blocked': 'Meta bloqueada',
  'objective.aria': 'Objetivo de meta',
  'commandInput.aria': 'Entrada de comando',
  'action.save': 'Guardar gol',
  'action.cancel': 'Cancelar edición',
  'action.pause': 'Pausar objetivo',
  'action.resume': 'Reintentar tarea',
  'action.resuming': 'Reanudando…',
  'action.failed': 'La acción falló. Vuelve a intentarlo.',
  'failure.supervisor': 'El modelo supervisor no está disponible. La tarea autónoma no se inició. Abre una conversación estándar para chatear.',
  'action.edit': 'Editar objetivo',
  'action.clear': 'Objetivo claro',
} satisfies Record<keyof typeof en, string>

/** French dictionary, checked against the English keys. */
export const fr = {
  'phase.active': 'Objectif continu',
  'phase.active.disarmed': 'Objectif inactif',
  'phase.paused': 'Objectif suspendu',
  'phase.blocked': 'Objectif bloqué',
  'objective.aria': 'Objectif du but',
  'commandInput.aria': 'Entrée de commande',
  'action.save': "Sauvegarder l'objectif",
  'action.cancel': 'Annuler la modification',
  'action.pause': "Suspendre l'objectif",
  'action.resume': 'Réessayer la tâche',
  'action.resuming': 'Reprise…',
  'action.failed': 'L’action a échoué. Réessayez.',
  'failure.supervisor': 'Le modèle de supervision est indisponible. La tâche autonome n’a pas démarré. Ouvrez une nouvelle conversation standard pour discuter.',
  'action.edit': "Modifier l'objectif",
  'action.clear': 'Objectif clair',
} satisfies Record<keyof typeof en, string>

/** German dictionary, checked against the English keys. */
export const de = {
  'phase.active': 'Fortlaufendes Ziel',
  'phase.active.disarmed': 'Inaktives Ziel',
  'phase.paused': 'Pausiertes Ziel',
  'phase.blocked': 'Blockiertes Ziel',
  'objective.aria': 'Zielziel',
  'commandInput.aria': 'Befehlseingabe',
  'action.save': 'Ziel speichern',
  'action.cancel': 'Bearbeitung abbrechen',
  'action.pause': 'Ziel pausieren',
  'action.resume': 'Aufgabe wiederholen',
  'action.resuming': 'Wird fortgesetzt…',
  'action.failed': 'Die Aktion ist fehlgeschlagen. Erneut versuchen.',
  'failure.supervisor': 'Das Aufsichtsmodell ist nicht verfügbar. Die autonome Aufgabe wurde nicht gestartet. Öffnen Sie zum Chatten eine neue Standardsitzung.',
  'action.edit': 'Ziel bearbeiten',
  'action.clear': 'Klares Ziel',
} satisfies Record<keyof typeof en, string>

/** Russian dictionary, checked against the English keys. */
export const ru = {
  'phase.active': 'Текущая цель',
  'phase.active.disarmed': 'Неактивная цель',
  'phase.paused': 'Приостановленная цель',
  'phase.blocked': 'Заблокированная цель',
  'objective.aria': 'Цель Цель',
  'commandInput.aria': 'Ввод команды',
  'action.save': 'Сохранить цель',
  'action.cancel': 'Отменить редактирование',
  'action.pause': 'Приостановить цель',
  'action.resume': 'Повторить задачу',
  'action.resuming': 'Возобновление…',
  'action.failed': 'Действие не удалось. Повторите попытку.',
  'failure.supervisor': 'Модель контроля недоступна. Автономная задача не запущена. Для чата откройте новый стандартный диалог.',
  'action.edit': 'Изменить цель',
  'action.clear': 'Четкая цель',
} satisfies Record<keyof typeof en, string>

/** Portuguese dictionary, checked against the English keys. */
export const pt = {
  'phase.active': 'Meta contínua',
  'phase.active.disarmed': 'Meta inativa',
  'phase.paused': 'Meta pausada',
  'phase.blocked': 'Meta bloqueada',
  'objective.aria': 'Objetivo da meta',
  'commandInput.aria': 'Entrada de comando',
  'action.save': 'Salvar meta',
  'action.cancel': 'Cancelar edição',
  'action.pause': 'Pausar meta',
  'action.resume': 'Tentar tarefa novamente',
  'action.resuming': 'Retomando…',
  'action.failed': 'A ação falhou. Tente novamente.',
  'failure.supervisor': 'O modelo supervisor está indisponível. A tarefa autônoma não foi iniciada. Abra uma nova conversa padrão para conversar.',
  'action.edit': 'Editar meta',
  'action.clear': 'Objetivo claro',
} satisfies Record<keyof typeof en, string>
