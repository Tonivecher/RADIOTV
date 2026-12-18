export async function collectSafely(collector, ...args) {
  try {
    return await collector(...args);
  } catch {
    return { status: 'error', reason: 'Не удалось получить данные источника' };
  }
}

export function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return value == null || !Number.isFinite(number) ? fallback : number;
}

export function privateChatId(message, from = message?.from) {
  const id = from?.id;
  return message?.chat?.type === 'private' && Number.isSafeInteger(id) && id > 0 &&
    message.chat.id === id && !from.is_bot ? id : null;
}
