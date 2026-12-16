let sequence = 0;

export function createId(prefix = "id", now = Date.now()) {
  sequence = (sequence + 1) % 1000000;
  const time = Number(now).toString(36);
  const serial = sequence.toString(36).padStart(4, "0");
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${time}_${serial}_${random}`;
}

export function isEntityId(value, prefix) {
  return typeof value === "string" && value.startsWith(`${prefix}_`) && value.length > 10;
}

