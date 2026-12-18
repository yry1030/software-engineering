import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { MarketService } from "../src/application/marketService.js";
import { hashPassword } from "../src/application/password.js";
import { AdminInviteCode, User } from "../src/domain/entities.js";
import { ProductCategory, ProductStatus, ReservationStatus, ReviewStatus, UserRole } from "../src/domain/enums.js";
import { ConflictError, PermissionError, StateTransitionError, ValidationError } from "../src/domain/errors.js";
import { createRepositories } from "../src/infrastructure/repository.js";
import { JsonStorage } from "../src/infrastructure/storage.js";

const fixedTime = Date.parse("2026-11-29T08:00:00.000Z");
let repositories;
let service;
let admin;
let seller;
let buyer;

function seedUser(username, role) {
  const user = new User(
    { username, role, phone: "13800000000", passwordHash: hashPassword("Password1") },
    { clock: () => fixedTime },
  );
  repositories.users.insert(user);
  return user;
}

function createPublishedProduct() {
  const product = service.createProduct(seller.userId, {
    title: "高等数学教材",
    description: "九成新，无笔记，适合大一学生",
    price: 25.5,
    category: ProductCategory.BOOKS,
    images: [{ imageUrl: "https://example.test/book.jpg" }],
  });
  const { review } = service.submitProduct(seller.userId, product.productId);
  service.approveProduct(admin.userId, review.reviewId);
  return product;
}

beforeEach(() => {
  repositories = createRepositories();
  service = new MarketService(repositories, { clock: () => fixedTime });
  admin = seedUser("admin", UserRole.ADMIN);
  seller = seedUser("seller", UserRole.SELLER);
  buyer = seedUser("buyer", UserRole.BUYER);
});

describe("用户与权限", () => {
  test("普通用户可以注册和登录且响应中不泄露密码摘要", () => {
    const registered = service.register({
      username: "new_buyer",
      password: "secret",
      phone: "13900000000",
      role: UserRole.BUYER,
    });
    assert.equal(registered.username, "new_buyer");
    assert.equal(registered.passwordHash, undefined);
    const loggedIn = service.login("NEW_BUYER", "secret");
    assert.equal(loggedIn.userId, registered.userId);
  });

  test("重复用户名忽略大小写并被拒绝", () => {
    assert.throws(
      () => service.register({ username: "BUYER", password: "x", phone: "1", role: UserRole.BUYER }),
      ConflictError,
    );
  });

  test("管理员注册必须消费一次性邀请码", () => {
    const invite = new AdminInviteCode({ codeHash: hashPassword("ADMIN-2026") });
    repositories.invites.insert(invite);
    const user = service.register({
      username: "second_admin",
      password: "secret",
      phone: "13700000000",
      role: UserRole.ADMIN,
      inviteCode: "ADMIN-2026",
    });
    assert.equal(user.role, UserRole.ADMIN);
    assert.equal(invite.used, true);
    assert.equal(invite.usedBy, user.userId);
    assert.throws(
      () =>
        service.register({
          username: "third_admin",
          password: "secret",
          phone: "13600000000",
          role: UserRole.ADMIN,
          inviteCode: "ADMIN-2026",
        }),
      PermissionError,
    );
  });

  test("错误密码不能登录", () => {
    assert.throws(() => service.login("buyer", "wrong"), PermissionError);
  });

  test("非字符串登录名返回领域校验错误而不是原生类型错误", () => {
    assert.throws(() => service.login(null, "secret"), ValidationError);
  });
});

describe("商品生命周期与审核", () => {
  test("卖家创建草稿、提交审核、管理员通过后商品发布", () => {
    const product = service.createProduct(seller.userId, {
      title: "机械键盘",
      description: "青轴，功能完好",
      price: 99,
      category: ProductCategory.DIGITAL,
    });
    assert.equal(product.status, ProductStatus.DRAFT);
    const { review } = service.submitProduct(seller.userId, product.productId);
    assert.equal(product.status, ProductStatus.PENDING_REVIEW);
    assert.equal(review.result, ReviewStatus.PENDING);
    service.approveProduct(admin.userId, review.reviewId);
    assert.equal(product.status, ProductStatus.PUBLISHED);
    assert.equal(review.result, ReviewStatus.APPROVED);
  });

  test("审核快照在卖家后续修改时保持不变", () => {
    const product = service.createProduct(seller.userId, {
      title: "旧标题",
      description: "描述内容足够完整",
      price: 20,
    });
    const first = service.submitProduct(seller.userId, product.productId);
    service.rejectProduct(admin.userId, first.review.reviewId, "标题不清楚");
    service.editProduct(seller.userId, product.productId, { title: "新标题" });
    assert.equal(JSON.parse(first.review.snapshot).title, "旧标题");
    const second = service.submitProduct(seller.userId, product.productId);
    assert.equal(JSON.parse(second.review.snapshot).title, "新标题");
    assert.notEqual(first.review.reviewId, second.review.reviewId);
  });

  test("买家没有创建商品权限", () => {
    assert.throws(
      () => service.createProduct(buyer.userId, { title: "非法商品", description: "测试", price: 1 }),
      PermissionError,
    );
  });

  test("金额必须为正且最多两位小数", () => {
    assert.throws(
      () => service.createProduct(seller.userId, { title: "商品", description: "测试", price: 1.001 }),
      ValidationError,
    );
  });

  test("非所有者不能修改商品", () => {
    const otherSeller = seedUser("seller2", UserRole.SELLER);
    const product = service.createProduct(seller.userId, {
      title: "商品",
      description: "商品描述",
      price: 10,
    });
    assert.throws(() => service.editProduct(otherSeller.userId, product.productId, { title: "抢改" }), PermissionError);
  });
});

describe("预约与交易", () => {
  test("完整交易必须依次经过预约、卖家确认、买家完成", () => {
    const product = createPublishedProduct();
    const reservation = service.reserveProduct(buyer.userId, product.productId);
    assert.equal(product.status, ProductStatus.RESERVED);
    assert.equal(reservation.status, ReservationStatus.PENDING);
    service.confirmReservation(seller.userId, reservation.reservationId);
    assert.equal(product.status, ProductStatus.SELLER_CONFIRMED);
    service.completeReservation(buyer.userId, reservation.reservationId);
    assert.equal(product.status, ProductStatus.SOLD);
    assert.equal(reservation.status, ReservationStatus.COMPLETED);
  });

  test("同一商品同时最多一条有效预约", () => {
    const product = createPublishedProduct();
    service.reserveProduct(buyer.userId, product.productId);
    const buyer2 = seedUser("buyer2", UserRole.BUYER);
    assert.throws(() => service.reserveProduct(buyer2.userId, product.productId), ConflictError);
    assert.equal(repositories.reservations.count(), 1);
  });

  test("卖家拒绝后商品重新公开并可被再次预约", () => {
    const product = createPublishedProduct();
    const first = service.reserveProduct(buyer.userId, product.productId);
    service.rejectReservation(seller.userId, first.reservationId, "时间不合适");
    assert.equal(product.status, ProductStatus.PUBLISHED);
    assert.equal(first.status, ReservationStatus.SELLER_REJECTED);
    const buyer2 = seedUser("buyer2", UserRole.BUYER);
    const second = service.reserveProduct(buyer2.userId, product.productId);
    assert.notEqual(first.reservationId, second.reservationId);
  });

  test("只有预约买家能确认交易完成", () => {
    const product = createPublishedProduct();
    const reservation = service.reserveProduct(buyer.userId, product.productId);
    service.confirmReservation(seller.userId, reservation.reservationId);
    const buyer2 = seedUser("buyer2", UserRole.BUYER);
    assert.throws(() => service.completeReservation(buyer2.userId, reservation.reservationId), PermissionError);
  });

  test("违规下架会联动关闭有效预约", () => {
    const product = createPublishedProduct();
    const reservation = service.reserveProduct(buyer.userId, product.productId);
    service.takeDownForViolation(admin.userId, product.productId, "违禁物品");
    assert.equal(product.status, ProductStatus.VIOLATION_OFF_SHELF);
    assert.equal(reservation.status, ReservationStatus.VIOLATION_CLOSED);
  });
});

describe("查询、统计与原子性", () => {
  test("游客只能看到已发布商品，管理员可看到全部状态", () => {
    createPublishedProduct();
    service.createProduct(seller.userId, { title: "草稿", description: "未提交", price: 5 });
    assert.equal(service.searchProducts().total, 1);
    assert.equal(service.searchProducts({}, admin.userId).total, 2);
  });

  test("关键词、分类和价格筛选可以组合", () => {
    createPublishedProduct();
    const result = service.searchProducts({ keyword: "数学", category: ProductCategory.BOOKS, maxPrice: 30 });
    assert.equal(result.total, 1);
    assert.equal(service.searchProducts({ keyword: "数学", maxPrice: 10 }).total, 0);
  });

  test("非法价格区间被明确拒绝", () => {
    assert.throws(() => service.searchProducts({ minPrice: "not-a-number" }), ValidationError);
    assert.throws(() => service.searchProducts({ minPrice: 100, maxPrice: 10 }), ValidationError);
  });

  test("统计接口仅管理员可访问", () => {
    createPublishedProduct();
    assert.equal(service.getStatistics(admin.userId).products, 1);
    assert.throws(() => service.getStatistics(buyer.userId), PermissionError);
  });

  test("失败的跨记录操作不会留下半成品数据", () => {
    const product = createPublishedProduct();
    const reservation = service.reserveProduct(buyer.userId, product.productId);
    product.status = ProductStatus.PUBLISHED;
    assert.throws(() => service.confirmReservation(seller.userId, reservation.reservationId), StateTransitionError);
    const stored = repositories.reservations.require(reservation.reservationId);
    assert.equal(stored.status, ReservationStatus.PENDING);
  });

  test("关键操作会生成审计日志", () => {
    const product = createPublishedProduct();
    const actions = repositories.logs.find().map((log) => log.action);
    assert.ok(actions.includes("PRODUCT_CREATE"));
    assert.ok(actions.includes("PRODUCT_SUBMIT"));
    assert.ok(actions.includes("REVIEW_APPROVE"));
    assert.equal(repositories.logs.find((log) => log.targetId === product.productId).length, 3);
  });

  test("预约保存商品快照且仅确认阶段双方可查看联系方式", () => {
    const product = createPublishedProduct();
    const reservation = service.reserveProduct(buyer.userId, product.productId);
    assert.equal(reservation.snapshotTitle, product.title);
    assert.equal(reservation.snapshotPrice, product.price);
    assert.throws(() => service.getReservationContact(buyer.userId, reservation.reservationId), PermissionError);
    service.confirmReservation(seller.userId, reservation.reservationId);
    assert.equal(service.getReservationContact(buyer.userId, reservation.reservationId).phone, seller.phone);
    service.completeReservation(buyer.userId, reservation.reservationId);
    assert.throws(() => service.getReservationContact(buyer.userId, reservation.reservationId), PermissionError);
  });

  test("卖家普通下架后可以修改并重新提交审核", () => {
    const product = createPublishedProduct();
    service.takeDownProduct(seller.userId, product.productId);
    assert.equal(product.status, ProductStatus.OFF_SHELF);
    service.editProduct(seller.userId, product.productId, { title: "修改后的教材" });
    service.submitProduct(seller.userId, product.productId);
    assert.equal(product.status, ProductStatus.PENDING_REVIEW);
  });

  test("卖家商品查询不返回其他卖家的已发布商品", () => {
    createPublishedProduct();
    const otherSeller = seedUser("other_seller", UserRole.SELLER);
    assert.equal(service.searchProducts({}, otherSeller.userId).total, 0);
  });
});

describe("持久化恢复", () => {
  test("损坏数据加载失败时不留下半恢复仓库", () => {
    const target = createRepositories();
    const sentinel = new User(
      { username: "sentinel", role: UserRole.BUYER, phone: "13800000000", passwordHash: hashPassword("Password1") },
      { clock: () => fixedTime },
    );
    target.users.insert(sentinel);
    const fakeStorage = {
      getItem: () => JSON.stringify({
        version: 1,
        users: [{ ...sentinel.toJSON(), username: "replacement" }],
        products: [{ productId: "broken" }],
      }),
    };
    assert.throws(() => new JsonStorage(fakeStorage).load(target));
    assert.equal(target.users.require(sentinel.userId).username, "sentinel");
    assert.equal(target.products.count(), 0);
  });
});

