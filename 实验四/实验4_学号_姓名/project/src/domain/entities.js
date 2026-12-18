import {
  ACTIVE_RESERVATION_STATUSES,
  ProductCategory,
  ProductStatus,
  ReservationStatus,
  ReviewStatus,
  UserRole,
  enumContains,
} from "./enums.js";
import {
  StateTransitionError,
  ValidationError,
  assert,
  assertNonBlank,
  assertPositiveMoney,
} from "./errors.js";
import { createId } from "./id.js";

const isoNow = (clock) => new Date(clock()).toISOString();

export class User {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.userId = data.userId ?? createId("usr", clock());
    this.username = assertNonBlank(data.username, "用户名", 30);
    this.passwordHash = assertNonBlank(data.passwordHash, "密码摘要", 200);
    assert(enumContains(UserRole, data.role), "用户角色无效");
    this.role = data.role;
    this.phone = assertNonBlank(data.phone, "手机号", 20);
    this.createdAt = data.createdAt ?? isoNow(clock);
    this.disabled = Boolean(data.disabled);
  }

  login(passwordHash) {
    return !this.disabled && this.passwordHash === passwordHash;
  }

  hasPermission(action) {
    const permissions = {
      [UserRole.BUYER]: ["product:read", "reservation:create", "reservation:complete"],
      [UserRole.SELLER]: ["product:read", "product:create", "product:edit", "reservation:manage"],
      [UserRole.ADMIN]: ["product:read", "product:review", "product:moderate", "log:read"],
    };
    return !this.disabled && (permissions[this.role] ?? []).includes(action);
  }

  toJSON() {
    return { ...this };
  }
}

export class AdminInviteCode {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.codeId = data.codeId ?? createId("invite", clock());
    this.codeHash = assertNonBlank(data.codeHash, "邀请码摘要", 200);
    this.used = Boolean(data.used);
    this.usedBy = data.usedBy ?? null;
    this.usedAt = data.usedAt ?? null;
  }

  consume(userId, clock = Date.now) {
    if (this.used) return false;
    this.used = true;
    this.usedBy = assertNonBlank(userId, "用户ID", 100);
    this.usedAt = isoNow(clock);
    return true;
  }
}

export class ProductImage {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.imageId = data.imageId ?? createId("img", clock());
    this.productId = data.productId ?? null;
    this.imageUrl = assertNonBlank(data.imageUrl, "图片地址", 1000);
    this.sortOrder = Number.isInteger(data.sortOrder) ? data.sortOrder : 0;
    assert(this.sortOrder >= 0, "图片顺序不能小于0");
  }
}

export class Product {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.productId = data.productId ?? createId("prd", clock());
    this.sellerId = assertNonBlank(data.sellerId, "卖家ID", 100);
    this.title = assertNonBlank(data.title, "商品标题", 80);
    this.description = assertNonBlank(data.description, "商品描述", 2000);
    this.price = assertPositiveMoney(data.price);
    this.tradeLocation = assertNonBlank(data.tradeLocation ?? "校内约定地点", "交易地点", 100);
    this.category = data.category ?? ProductCategory.OTHER;
    assert(enumContains(ProductCategory, this.category), "商品分类无效");
    this.status = data.status ?? ProductStatus.DRAFT;
    assert(enumContains(ProductStatus, this.status), "商品状态无效");
    this.createdAt = data.createdAt ?? isoNow(clock);
    this.updatedAt = data.updatedAt ?? this.createdAt;
    this.images = (data.images ?? []).map((image, index) =>
      image instanceof ProductImage
        ? image
        : new ProductImage({ ...image, productId: this.productId, sortOrder: image.sortOrder ?? index }, dependencies),
    );
    this.rejectionReason = data.rejectionReason ?? "";
  }

  canEdit() {
    return [ProductStatus.DRAFT, ProductStatus.REJECTED, ProductStatus.OFF_SHELF].includes(this.status);
  }

  edit(changes, clock = Date.now) {
    if (!this.canEdit()) throw new StateTransitionError("商品", this.status, "编辑");
    if (changes.title !== undefined) this.title = assertNonBlank(changes.title, "商品标题", 80);
    if (changes.description !== undefined) {
      this.description = assertNonBlank(changes.description, "商品描述", 2000);
    }
    if (changes.price !== undefined) this.price = assertPositiveMoney(changes.price);
    if (changes.tradeLocation !== undefined) {
      this.tradeLocation = assertNonBlank(changes.tradeLocation, "交易地点", 100);
    }
    if (changes.category !== undefined) {
      assert(enumContains(ProductCategory, changes.category), "商品分类无效");
      this.category = changes.category;
    }
    if (changes.images !== undefined) {
      assert(Array.isArray(changes.images) && changes.images.length <= 5, "商品图片最多5张");
      this.images = changes.images.map((image, index) =>
        new ProductImage({ ...image, productId: this.productId, sortOrder: index }),
      );
    }
    this.updatedAt = isoNow(clock);
    return this;
  }

  submitForReview(clock = Date.now) {
    if (![ProductStatus.DRAFT, ProductStatus.REJECTED, ProductStatus.OFF_SHELF].includes(this.status)) {
      throw new StateTransitionError("商品", this.status, "提交审核");
    }
    this.status = ProductStatus.PENDING_REVIEW;
    this.rejectionReason = "";
    this.updatedAt = isoNow(clock);
  }

  publish(clock = Date.now) {
    if (this.status !== ProductStatus.PENDING_REVIEW) {
      throw new StateTransitionError("商品", this.status, "审核通过");
    }
    this.status = ProductStatus.PUBLISHED;
    this.updatedAt = isoNow(clock);
  }

  reject(reason, clock = Date.now) {
    if (this.status !== ProductStatus.PENDING_REVIEW) {
      throw new StateTransitionError("商品", this.status, "审核驳回");
    }
    this.rejectionReason = assertNonBlank(reason, "驳回原因", 500);
    this.status = ProductStatus.REJECTED;
    this.updatedAt = isoNow(clock);
  }

  reserve(clock = Date.now) {
    if (this.status !== ProductStatus.PUBLISHED) {
      throw new StateTransitionError("商品", this.status, "预约");
    }
    this.status = ProductStatus.RESERVED;
    this.updatedAt = isoNow(clock);
  }

  sellerConfirm(clock = Date.now) {
    if (this.status !== ProductStatus.RESERVED) {
      throw new StateTransitionError("商品", this.status, "卖家确认预约");
    }
    this.status = ProductStatus.SELLER_CONFIRMED;
    this.updatedAt = isoNow(clock);
  }

  releaseReservation(clock = Date.now) {
    if (![ProductStatus.RESERVED, ProductStatus.SELLER_CONFIRMED].includes(this.status)) {
      throw new StateTransitionError("商品", this.status, "释放预约");
    }
    this.status = ProductStatus.PUBLISHED;
    this.updatedAt = isoNow(clock);
  }

  markSold(clock = Date.now) {
    if (this.status !== ProductStatus.SELLER_CONFIRMED) {
      throw new StateTransitionError("商品", this.status, "完成交易");
    }
    this.status = ProductStatus.SOLD;
    this.updatedAt = isoNow(clock);
  }

  takeDown(clock = Date.now) {
    if (this.status !== ProductStatus.PUBLISHED) {
      throw new StateTransitionError("商品", this.status, "普通下架");
    }
    this.status = ProductStatus.OFF_SHELF;
    this.updatedAt = isoNow(clock);
  }

  takeDownForViolation(clock = Date.now) {
    if ([ProductStatus.SOLD, ProductStatus.VIOLATION_OFF_SHELF].includes(this.status)) {
      throw new StateTransitionError("商品", this.status, "违规下架");
    }
    this.status = ProductStatus.VIOLATION_OFF_SHELF;
    this.updatedAt = isoNow(clock);
  }

  snapshot() {
    return JSON.stringify({
      productId: this.productId,
      sellerId: this.sellerId,
      title: this.title,
      description: this.description,
      price: this.price,
      category: this.category,
      tradeLocation: this.tradeLocation,
      images: this.images,
      submittedAt: this.updatedAt,
    });
  }
}

export class ReviewRecord {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.reviewId = data.reviewId ?? createId("rev", clock());
    this.productId = assertNonBlank(data.productId, "商品ID", 100);
    this.reviewerId = data.reviewerId ?? null;
    this.snapshot = assertNonBlank(data.snapshot, "商品快照", 10000);
    this.result = data.result ?? ReviewStatus.PENDING;
    assert(enumContains(ReviewStatus, this.result), "审核状态无效");
    this.reason = data.reason ?? "";
    this.createdAt = data.createdAt ?? isoNow(clock);
    this.reviewedAt = data.reviewedAt ?? null;
  }

  approve(reviewerId, clock = Date.now) {
    this.#assertPending("审核通过");
    this.reviewerId = assertNonBlank(reviewerId, "审核员ID", 100);
    this.result = ReviewStatus.APPROVED;
    this.reviewedAt = isoNow(clock);
  }

  reject(reviewerId, reason, clock = Date.now) {
    this.#assertPending("审核驳回");
    this.reviewerId = assertNonBlank(reviewerId, "审核员ID", 100);
    this.reason = assertNonBlank(reason, "驳回原因", 500);
    this.result = ReviewStatus.REJECTED;
    this.reviewedAt = isoNow(clock);
  }

  close(reason, clock = Date.now) {
    this.#assertPending("关闭审核");
    this.reason = assertNonBlank(reason, "关闭原因", 500);
    this.result = ReviewStatus.CLOSED;
    this.reviewedAt = isoNow(clock);
  }

  #assertPending(action) {
    if (this.result !== ReviewStatus.PENDING) {
      throw new StateTransitionError("审核记录", this.result, action);
    }
  }
}

export class Reservation {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.reservationId = data.reservationId ?? createId("rsv", clock());
    this.productId = assertNonBlank(data.productId, "商品ID", 100);
    this.buyerId = assertNonBlank(data.buyerId, "买家ID", 100);
    this.snapshotTitle = data.snapshotTitle ?? "";
    this.snapshotPrice = data.snapshotPrice ?? 0;
    this.snapshotLocation = data.snapshotLocation ?? "";
    this.status = data.status ?? ReservationStatus.PENDING;
    assert(enumContains(ReservationStatus, this.status), "预约状态无效");
    this.createdAt = data.createdAt ?? isoNow(clock);
    this.confirmedAt = data.confirmedAt ?? null;
    this.completedAt = data.completedAt ?? null;
    this.closedAt = data.closedAt ?? null;
    this.reason = data.reason ?? "";
  }

  isActive() {
    return ACTIVE_RESERVATION_STATUSES.includes(this.status);
  }

  confirmBySeller(clock = Date.now) {
    this.#assertStatus(ReservationStatus.PENDING, "卖家确认");
    this.status = ReservationStatus.SELLER_CONFIRMED;
    this.confirmedAt = isoNow(clock);
  }

  rejectBySeller(reason = "卖家拒绝", clock = Date.now) {
    this.#assertStatus(ReservationStatus.PENDING, "卖家拒绝");
    this.status = ReservationStatus.SELLER_REJECTED;
    this.reason = assertNonBlank(reason, "拒绝原因", 300);
    this.closedAt = isoNow(clock);
  }

  cancelByBuyer(reason = "买家取消", clock = Date.now) {
    if (!this.isActive()) throw new StateTransitionError("预约", this.status, "买家取消");
    this.status = ReservationStatus.BUYER_CANCELLED;
    this.reason = assertNonBlank(reason, "取消原因", 300);
    this.closedAt = isoNow(clock);
  }

  completeByBuyer(clock = Date.now) {
    this.#assertStatus(ReservationStatus.SELLER_CONFIRMED, "买家确认交易完成");
    this.status = ReservationStatus.COMPLETED;
    this.completedAt = isoNow(clock);
  }

  closeForViolation(reason = "商品违规下架", clock = Date.now) {
    if (!this.isActive()) return false;
    this.status = ReservationStatus.VIOLATION_CLOSED;
    this.reason = reason;
    this.closedAt = isoNow(clock);
    return true;
  }

  #assertStatus(expected, action) {
    if (this.status !== expected) throw new StateTransitionError("预约", this.status, action);
  }
}

export class OperationLog {
  constructor(data, dependencies = {}) {
    const clock = dependencies.clock ?? Date.now;
    this.logId = data.logId ?? createId("log", clock());
    this.operatorId = assertNonBlank(data.operatorId, "操作者ID", 100);
    this.action = assertNonBlank(data.action, "操作", 100);
    this.targetType = assertNonBlank(data.targetType, "目标类型", 50);
    this.targetId = assertNonBlank(data.targetId, "目标ID", 100);
    this.result = assertNonBlank(data.result ?? "SUCCESS", "操作结果", 100);
    this.details = data.details ?? {};
    this.createdAt = data.createdAt ?? isoNow(clock);
  }
}

export function hydrateEntity(type, data, dependencies = {}) {
  const constructors = { User, AdminInviteCode, Product, ReviewRecord, Reservation, OperationLog };
  if (!constructors[type]) throw new ValidationError(`未知实体类型：${type}`);
  return new constructors[type](data, dependencies);
}

