/**
 * 判斷鍵盤事件是否處於輸入法（IME，如注音／倉頡／拼音）組字過程中。
 * 在組字期間按下 Enter 或 Esc 應交由輸入法處理，不應提前觸發表單送出、失焦或關閉視窗。
 */
export function isImeComposingEvent(
  e: {
    isComposing?: boolean;
    key?: string;
    keyCode?: number;
    nativeEvent?: {
      isComposing?: boolean;
      keyCode?: number;
    };
  },
  composingFlag = false
): boolean {
  if (composingFlag) return true;
  if (e.isComposing || e.nativeEvent?.isComposing) return true;
  if (e.key === 'Process') return true;
  if (e.keyCode === 229 || e.nativeEvent?.keyCode === 229) return true;
  return false;
}

export interface ExternalDraftSyncParams {
  /** 是否切換到不同的編輯目標（例如切換到另一個圖塊或圖塊群） */
  targetChanged: boolean;
  /** 該輸入框目前是否處於聚焦輸入中 */
  isFocused: boolean;
  /** 該輸入框目前是否正處於 IME 組字中 */
  isComposing?: boolean;
  /** 該輸入框目前是否顯示格式錯誤提示（避免背景重繪靜默清除草稿與錯誤訊息） */
  hasValidationError?: boolean;
  /** 外部 store 最新已儲存值 */
  externalValue: string;
  /** 上一次從外部同步或送出的基準值 */
  lastSyncedValue: string;
}

/**
 * 判斷表單草稿狀態是否應該被外部 store 值覆寫同步：
 * - 切換編輯目標（targetChanged）時一律重新載入
 * - 使用者聚焦輸入或 IME 組字中一律不覆寫
 * - 顯示驗證錯誤且外部值未異動時保留草稿與錯誤提示
 * - 其餘情況僅在外部值確實變更時同步
 */
export function shouldSyncDraftFromExternal({
  targetChanged,
  isFocused,
  isComposing = false,
  hasValidationError = false,
  externalValue,
  lastSyncedValue,
}: ExternalDraftSyncParams): boolean {
  if (targetChanged) return true;
  if (isFocused || isComposing) return false;
  if (hasValidationError && externalValue === lastSyncedValue) return false;
  return externalValue !== lastSyncedValue;
}
