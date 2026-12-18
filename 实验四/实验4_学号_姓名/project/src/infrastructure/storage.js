import { hydrateEntity } from "../domain/entities.js";

const STORAGE_KEY = "campus-market-state-v1";

const collections = {
  users: "User",
  invites: "AdminInviteCode",
  products: "Product",
  reviews: "ReviewRecord",
  reservations: "Reservation",
  logs: "OperationLog",
};

export class JsonStorage {
  constructor(storage = globalThis.localStorage, key = STORAGE_KEY) {
    this.storage = storage;
    this.key = key;
  }

  save(repositories) {
    if (!this.storage) return false;
    const state = { version: 1, savedAt: new Date().toISOString() };
    Object.keys(collections).forEach((name) => {
      state[name] = repositories[name].toJSON();
    });
    this.storage.setItem(this.key, JSON.stringify(state));
    return true;
  }

  load(repositories) {
    if (!this.storage) return false;
    const raw = this.storage.getItem(this.key);
    if (!raw) return false;
    const state = JSON.parse(raw);
    if (state.version !== 1) throw new Error(`不支持的数据版本：${state.version}`);
    // 先完整反序列化，确认所有集合均有效后再一次性替换，避免中途失败造成半加载状态。
    const hydrated = Object.fromEntries(
      Object.entries(collections).map(([name, entityType]) => {
        const records = state[name] ?? [];
        if (!Array.isArray(records)) throw new Error(`存储集合格式错误：${name}`);
        return [name, records.map((data) => hydrateEntity(entityType, data))];
      }),
    );
    Object.entries(hydrated).forEach(([name, entities]) => repositories[name].replaceAll(entities));
    return true;
  }

  clear() {
    this.storage?.removeItem(this.key);
  }
}

