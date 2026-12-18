/** 所有可预期业务异常的基类。 */
export class DomainError extends Error {
  constructor(message, code = "DOMAIN_ERROR") {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class ValidationError extends DomainError {
  constructor(message) {
    super(message, "VALIDATION_ERROR");
  }
}

export class PermissionError extends DomainError {
  constructor(message = "没有执行该操作的权限") {
    super(message, "PERMISSION_DENIED");
  }
}

export class NotFoundError extends DomainError {
  constructor(entity, id) {
    super(`${entity}不存在：${id}`, "NOT_FOUND");
  }
}

export class ConflictError extends DomainError {
  constructor(message) {
    super(message, "CONFLICT");
  }
}

export class StateTransitionError extends DomainError {
  constructor(entity, from, action) {
    super(`${entity}处于 ${from} 状态，不能执行 ${action}`, "INVALID_STATE");
  }
}

export function assert(condition, message) {
  if (!condition) throw new ValidationError(message);
}

export function assertNonBlank(value, field, maxLength = 200) {
  assert(typeof value === "string" && value.trim().length > 0, `${field}不能为空`);
  assert(value.trim().length <= maxLength, `${field}不能超过${maxLength}个字符`);
  return value.trim();
}

export function assertPositiveMoney(value, field = "价格") {
  const number = Number(value);
  assert(Number.isFinite(number) && number > 0, `${field}必须是正数`);
  assert(Number.isInteger(number * 100), `${field}最多保留两位小数`);
  return number;
}

