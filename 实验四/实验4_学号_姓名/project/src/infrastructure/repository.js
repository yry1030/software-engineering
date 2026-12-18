import { ConflictError, NotFoundError } from "../domain/errors.js";

export class MemoryRepository {
  constructor({ idField, entityName }) {
    this.idField = idField;
    this.entityName = entityName;
    this.items = new Map();
  }

  save(entity) {
    const id = entity[this.idField];
    if (!id) throw new ConflictError(`${this.entityName}缺少主键`);
    this.items.set(id, entity);
    return entity;
  }

  insert(entity) {
    const id = entity[this.idField];
    if (this.items.has(id)) throw new ConflictError(`${this.entityName}主键重复：${id}`);
    return this.save(entity);
  }

  get(id) {
    return this.items.get(id) ?? null;
  }

  require(id) {
    const entity = this.get(id);
    if (!entity) throw new NotFoundError(this.entityName, id);
    return entity;
  }

  exists(id) {
    return this.items.has(id);
  }

  delete(id) {
    return this.items.delete(id);
  }

  find(predicate = () => true) {
    return [...this.items.values()].filter(predicate);
  }

  findOne(predicate) {
    return [...this.items.values()].find(predicate) ?? null;
  }

  count(predicate = () => true) {
    return this.find(predicate).length;
  }

  clear() {
    this.items.clear();
  }

  replaceAll(entities) {
    this.clear();
    entities.forEach((entity) => this.save(entity));
  }

  toJSON() {
    return [...this.items.values()].map((entity) =>
      typeof entity.toJSON === "function" ? entity.toJSON() : { ...entity },
    );
  }
}

export class UnitOfWork {
  constructor(repositories) {
    this.repositories = repositories;
  }

  execute(operation) {
    const snapshots = Object.entries(this.repositories).map(([name, repository]) => [
      name,
      [...repository.items.entries()].map(([id, entity]) => ({
        id,
        entity,
        state: structuredClone(entity),
      })),
    ]);
    try {
      return operation();
    } catch (error) {
      snapshots.forEach(([name, entries]) => {
        const restored = new Map();
        entries.forEach(({ id, entity, state }) => {
          Object.keys(entity).forEach((key) => delete entity[key]);
          Object.assign(entity, state);
          restored.set(id, entity);
        });
        this.repositories[name].items = restored;
      });
      throw error;
    }
  }
}

export function createRepositories() {
  const repositories = {
    users: new MemoryRepository({ idField: "userId", entityName: "用户" }),
    invites: new MemoryRepository({ idField: "codeId", entityName: "邀请码" }),
    products: new MemoryRepository({ idField: "productId", entityName: "商品" }),
    reviews: new MemoryRepository({ idField: "reviewId", entityName: "审核记录" }),
    reservations: new MemoryRepository({ idField: "reservationId", entityName: "预约" }),
    logs: new MemoryRepository({ idField: "logId", entityName: "操作日志" }),
  };
  return { ...repositories, unitOfWork: new UnitOfWork(repositories) };
}

