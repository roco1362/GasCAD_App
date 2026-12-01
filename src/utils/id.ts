let idSeq = 0;

/** 產生具備單調遞增序號與隨機碼的唯一 ID，確保同一毫秒內連續建立也不會碰撞 */
export function createUniqueId(prefix: string): string {
  idSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${idSeq}_${rand}`;
}
