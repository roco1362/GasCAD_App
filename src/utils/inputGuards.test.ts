import { describe, expect, it } from 'vitest';
import { isImeComposingEvent, shouldSyncDraftFromExternal } from './inputGuards';

describe('輸入框焦點同步保護與中文 IME 組字判斷（inputGuards）', () => {
  it('isImeComposingEvent 正確辨識各瀏覽器 IME 組字期間的鍵盤事件', () => {
    expect(isImeComposingEvent({ key: 'Enter', isComposing: true })).toBe(true);
    expect(
      isImeComposingEvent({ key: 'Enter', nativeEvent: { isComposing: true, keyCode: 13 } })
    ).toBe(true);
    expect(isImeComposingEvent({ key: 'Process' })).toBe(true);
    expect(isImeComposingEvent({ key: 'Enter', keyCode: 229 })).toBe(true);
    expect(isImeComposingEvent({ key: 'Enter', nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeComposingEvent({ key: 'Enter', isComposing: false }, true)).toBe(true);

    expect(
      isImeComposingEvent({ key: 'Enter', isComposing: false, keyCode: 13 }, false)
    ).toBe(false);
    expect(
      isImeComposingEvent({ key: 'Escape', nativeEvent: { isComposing: false, keyCode: 27 } })
    ).toBe(false);
  });

  it('聚焦輸入或組字中時，即使外部值重算也不應覆蓋使用者輸入草稿', () => {
    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: true,
        isComposing: false,
        externalValue: '自訂組合 (29件)',
        lastSyncedValue: '自訂組合 (29件)',
      })
    ).toBe(false);

    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: true,
        isComposing: false,
        externalValue: '外部更新值',
        lastSyncedValue: '舊值',
      })
    ).toBe(false);

    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: false,
        isComposing: true,
        externalValue: '外部更新值',
        lastSyncedValue: '舊值',
      })
    ).toBe(false);
  });

  it('未聚焦但正在顯示驗證錯誤且外部值未變時，保留草稿與錯誤提示不被重繪洗掉', () => {
    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: false,
        hasValidationError: true,
        externalValue: '',
        lastSyncedValue: '',
      })
    ).toBe(false);

    // 若外部值真的由別處更新，則應同步新值
    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: false,
        hasValidationError: true,
        externalValue: 'G01',
        lastSyncedValue: '',
      })
    ).toBe(true);
  });

  it('切換不同編輯目標（targetChanged）時一律強制載入新目標資料', () => {
    expect(
      shouldSyncDraftFromExternal({
        targetChanged: true,
        isFocused: true,
        isComposing: true,
        hasValidationError: true,
        externalValue: '',
        lastSyncedValue: '',
      })
    ).toBe(true);
  });

  it('未聚焦且無錯誤時，僅在外部值確實異動才同步回填', () => {
    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: false,
        externalValue: 'PE管',
        lastSyncedValue: 'PE管',
      })
    ).toBe(false);

    expect(
      shouldSyncDraftFromExternal({
        targetChanged: false,
        isFocused: false,
        externalValue: 'GIP管',
        lastSyncedValue: 'PE管',
      })
    ).toBe(true);
  });
});
