import { assertNonBlank } from "../domain/errors.js";

// 教学项目使用可重复的轻量散列；真实系统应由服务端使用 Argon2/bcrypt 加盐散列。
export function hashPassword(password) {
  const text = assertNonBlank(password, "密码", 100);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `demo_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

