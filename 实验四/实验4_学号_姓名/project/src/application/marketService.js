import {
  AdminInviteCode,
  OperationLog,
  Product,
  Reservation,
  ReviewRecord,
  User,
} from "../domain/entities.js";
import {
  ACTIVE_RESERVATION_STATUSES,
  ProductStatus,
  ReservationStatus,
  ReviewStatus,
  UserRole,
} from "../domain/enums.js";
import { ConflictError, PermissionError, ValidationError, assertNonBlank } from "../domain/errors.js";
import { hashPassword } from "./password.js";

export class MarketService {
  constructor(repositories, options = {}) {
    this.repositories = repositories;
    this.clock = options.clock ?? Date.now;
    this.storage = options.storage ?? null;
  }

  createInvite(adminId, plainCode) {
    this.#requirePermission(adminId, "product:moderate");
    const codeHash = hashPassword(plainCode);
    if (this.repositories.invites.findOne((invite) => invite.codeHash === codeHash && !invite.used)) {
      throw new ConflictError("该邀请码已存在");
    }
    const invite = new AdminInviteCode({ codeHash }, { clock: this.clock });
    this.repositories.invites.insert(invite);
    this.#log(adminId, "INVITE_CREATE", "AdminInviteCode", invite.codeId);
    this.#persist();
    return invite;
  }

  register({ username, password, phone, role = UserRole.BUYER, inviteCode = "" }) {
    const normalizedName = assertNonBlank(username, "用户名", 30);
    if (this.repositories.users.findOne((user) => user.username.toLowerCase() === normalizedName.toLowerCase())) {
      throw new ConflictError("用户名已被使用");
    }
    if (![UserRole.BUYER, UserRole.SELLER, UserRole.ADMIN].includes(role)) {
      throw new ValidationError("注册角色无效");
    }
    return this.repositories.unitOfWork.execute(() => {
      let invite = null;
      if (role === UserRole.ADMIN) {
        const inviteHash = hashPassword(inviteCode);
        invite = this.repositories.invites.findOne(
          (candidate) => candidate.codeHash === inviteHash && !candidate.used,
        );
        if (!invite) throw new PermissionError("管理员邀请码无效或已使用");
      }
      const user = new User(
        { username: normalizedName, passwordHash: hashPassword(password), phone, role },
        { clock: this.clock },
      );
      this.repositories.users.insert(user);
      invite?.consume(user.userId, this.clock);
      if (invite) this.repositories.invites.save(invite);
      this.#log(user.userId, "USER_REGISTER", "User", user.userId);
      this.#persist();
      return this.#safeUser(user);
    });
  }

  login(username, password) {
    const normalizedName = assertNonBlank(username, "用户名", 30);
    const user = this.repositories.users.findOne(
      (candidate) => candidate.username.toLowerCase() === normalizedName.toLowerCase(),
    );
    if (!user || !user.login(hashPassword(password))) {
      throw new PermissionError("用户名或密码错误");
    }
    this.#log(user.userId, "USER_LOGIN", "User", user.userId);
    this.#persist();
    return this.#safeUser(user);
  }

  createProduct(sellerId, productData) {
    const seller = this.#requirePermission(sellerId, "product:create");
    const product = new Product({ ...productData, sellerId: seller.userId }, { clock: this.clock });
    this.repositories.products.insert(product);
    this.#log(sellerId, "PRODUCT_CREATE", "Product", product.productId);
    this.#persist();
    return product;
  }

  editProduct(sellerId, productId, changes) {
    const product = this.repositories.products.require(productId);
    this.#requireOwner(sellerId, product);
    product.edit(changes, this.clock);
    this.repositories.products.save(product);
    this.#log(sellerId, "PRODUCT_EDIT", "Product", productId);
    this.#persist();
    return product;
  }

  submitProduct(sellerId, productId) {
    return this.repositories.unitOfWork.execute(() => {
      const product = this.repositories.products.require(productId);
      this.#requireOwner(sellerId, product);
      product.submitForReview(this.clock);
      const review = new ReviewRecord(
        { productId, snapshot: product.snapshot() },
        { clock: this.clock },
      );
      this.repositories.products.save(product);
      this.repositories.reviews.insert(review);
      this.#log(sellerId, "PRODUCT_SUBMIT", "Product", productId, { reviewId: review.reviewId });
      this.#persist();
      return { product, review };
    });
  }

  approveProduct(adminId, reviewId) {
    this.#requirePermission(adminId, "product:review");
    return this.repositories.unitOfWork.execute(() => {
      const review = this.repositories.reviews.require(reviewId);
      const product = this.repositories.products.require(review.productId);
      review.approve(adminId, this.clock);
      product.publish(this.clock);
      this.repositories.reviews.save(review);
      this.repositories.products.save(product);
      this.#log(adminId, "REVIEW_APPROVE", "Product", product.productId, { reviewId });
      this.#persist();
      return product;
    });
  }

  rejectProduct(adminId, reviewId, reason) {
    this.#requirePermission(adminId, "product:review");
    return this.repositories.unitOfWork.execute(() => {
      const review = this.repositories.reviews.require(reviewId);
      const product = this.repositories.products.require(review.productId);
      review.reject(adminId, reason, this.clock);
      product.reject(reason, this.clock);
      this.repositories.reviews.save(review);
      this.repositories.products.save(product);
      this.#log(adminId, "REVIEW_REJECT", "Product", product.productId, { reviewId, reason });
      this.#persist();
      return product;
    });
  }

  reserveProduct(buyerId, productId) {
    this.#requirePermission(buyerId, "reservation:create");
    return this.repositories.unitOfWork.execute(() => {
      const product = this.repositories.products.require(productId);
      if (product.sellerId === buyerId) throw new ConflictError("不能预约自己发布的商品");
      const active = this.repositories.reservations.findOne(
        (reservation) => reservation.productId === productId && reservation.isActive(),
      );
      if (active) throw new ConflictError("该商品已有有效预约");
      product.reserve(this.clock);
      const reservation = new Reservation({
        productId,
        buyerId,
        snapshotTitle: product.title,
        snapshotPrice: product.price,
        snapshotLocation: product.tradeLocation,
      }, { clock: this.clock });
      this.repositories.products.save(product);
      this.repositories.reservations.insert(reservation);
      this.#log(buyerId, "RESERVATION_CREATE", "Reservation", reservation.reservationId, { productId });
      this.#persist();
      return reservation;
    });
  }

  confirmReservation(sellerId, reservationId) {
    return this.#sellerReservationAction(sellerId, reservationId, "confirm");
  }

  rejectReservation(sellerId, reservationId, reason) {
    return this.#sellerReservationAction(sellerId, reservationId, "reject", reason);
  }

  cancelReservation(buyerId, reservationId, reason) {
    return this.repositories.unitOfWork.execute(() => {
      const reservation = this.repositories.reservations.require(reservationId);
      if (reservation.buyerId !== buyerId) throw new PermissionError();
      const product = this.repositories.products.require(reservation.productId);
      reservation.cancelByBuyer(reason, this.clock);
      product.releaseReservation(this.clock);
      this.repositories.reservations.save(reservation);
      this.repositories.products.save(product);
      this.#log(buyerId, "RESERVATION_CANCEL", "Reservation", reservationId, { reason });
      this.#persist();
      return reservation;
    });
  }

  completeReservation(buyerId, reservationId) {
    this.#requirePermission(buyerId, "reservation:complete");
    return this.repositories.unitOfWork.execute(() => {
      const reservation = this.repositories.reservations.require(reservationId);
      if (reservation.buyerId !== buyerId) throw new PermissionError();
      const product = this.repositories.products.require(reservation.productId);
      reservation.completeByBuyer(this.clock);
      product.markSold(this.clock);
      this.repositories.reservations.save(reservation);
      this.repositories.products.save(product);
      this.#log(buyerId, "TRANSACTION_COMPLETE", "Reservation", reservationId);
      this.#persist();
      return reservation;
    });
  }

  takeDownProduct(sellerId, productId) {
    const product = this.repositories.products.require(productId);
    this.#requireOwner(sellerId, product);
    product.takeDown(this.clock);
    this.repositories.products.save(product);
    this.#log(sellerId, "PRODUCT_TAKEDOWN", "Product", productId);
    this.#persist();
    return product;
  }

  listReservations(userId, query = {}) {
    const user = this.repositories.users.require(userId);
    return this.repositories.reservations
      .find((reservation) => {
        const product = this.repositories.products.require(reservation.productId);
        const owned = user.role === UserRole.BUYER
          ? reservation.buyerId === userId
          : user.role === UserRole.SELLER && product.sellerId === userId;
        return owned && (!query.status || reservation.status === query.status);
      })
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  getReservationContact(userId, reservationId) {
    const reservation = this.repositories.reservations.require(reservationId);
    if (reservation.status !== ReservationStatus.SELLER_CONFIRMED) {
      throw new PermissionError("仅卖家已确认阶段可查看联系方式");
    }
    const product = this.repositories.products.require(reservation.productId);
    if (userId !== reservation.buyerId && userId !== product.sellerId) throw new PermissionError();
    const otherId = userId === reservation.buyerId ? product.sellerId : reservation.buyerId;
    const other = this.repositories.users.require(otherId);
    return { username: other.username, phone: other.phone };
  }

  takeDownForViolation(adminId, productId, reason) {
    this.#requirePermission(adminId, "product:moderate");
    return this.repositories.unitOfWork.execute(() => {
      const product = this.repositories.products.require(productId);
      product.takeDownForViolation(this.clock);
      this.repositories.reviews
        .find((review) => review.productId === productId && review.result === ReviewStatus.PENDING)
        .forEach((review) => {
          review.close(reason, this.clock);
          this.repositories.reviews.save(review);
        });
      this.repositories.reservations
        .find(
          (reservation) =>
            reservation.productId === productId && ACTIVE_RESERVATION_STATUSES.includes(reservation.status),
        )
        .forEach((reservation) => {
          reservation.closeForViolation(reason, this.clock);
          this.repositories.reservations.save(reservation);
        });
      this.repositories.products.save(product);
      this.#log(adminId, "VIOLATION_TAKEDOWN", "Product", productId, { reason });
      this.#persist();
      return product;
    });
  }

  searchProducts(query = {}, viewerId = null) {
    const keyword = (query.keyword ?? "").trim().toLowerCase();
    const minPrice = query.minPrice === undefined ? 0 : Number(query.minPrice);
    const maxPrice = query.maxPrice === undefined ? Number.POSITIVE_INFINITY : Number(query.maxPrice);
    if (!Number.isFinite(minPrice) || minPrice < 0) {
      throw new ValidationError("最低价格必须是大于等于0的有限数值");
    }
    if (!(Number.isFinite(maxPrice) || maxPrice === Number.POSITIVE_INFINITY) || maxPrice < 0) {
      throw new ValidationError("最高价格必须是大于等于0的有限数值");
    }
    if (minPrice > maxPrice) throw new ValidationError("最低价格不能高于最高价格");
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 12));
    const viewer = viewerId ? this.repositories.users.require(viewerId) : null;
    let allowedStatuses = [ProductStatus.PUBLISHED];
    if (viewer?.role === UserRole.ADMIN) allowedStatuses = Object.values(ProductStatus);
    const filtered = this.repositories.products
      .find((product) => {
        if (viewer?.role === UserRole.SELLER) return product.sellerId === viewerId;
        return allowedStatuses.includes(product.status);
      })
      .filter((product) => !keyword || `${product.title} ${product.description}`.toLowerCase().includes(keyword))
      .filter((product) => !query.category || product.category === query.category)
      .filter((product) => !query.status || product.status === query.status)
      .filter((product) => product.price >= minPrice && product.price <= maxPrice)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const start = (page - 1) * pageSize;
    return { items: filtered.slice(start, start + pageSize), total: filtered.length, page, pageSize };
  }

  getProductDetail(productId, viewerId = null) {
    const product = this.repositories.products.require(productId);
    const viewer = viewerId ? this.repositories.users.require(viewerId) : null;
    const maySeePrivate = viewer?.role === UserRole.ADMIN || viewer?.userId === product.sellerId;
    if (product.status !== ProductStatus.PUBLISHED && !maySeePrivate) throw new PermissionError();
    const seller = this.repositories.users.require(product.sellerId);
    return {
      product,
      seller: { userId: seller.userId, username: seller.username, phone: maySeePrivate ? seller.phone : null },
    };
  }

  getStatistics(adminId) {
    this.#requirePermission(adminId, "log:read");
    const productsByStatus = Object.fromEntries(
      Object.values(ProductStatus).map((status) => [
        status,
        this.repositories.products.count((product) => product.status === status),
      ]),
    );
    const reservationsByStatus = Object.fromEntries(
      Object.values(ReservationStatus).map((status) => [
        status,
        this.repositories.reservations.count((reservation) => reservation.status === status),
      ]),
    );
    return {
      users: this.repositories.users.count(),
      products: this.repositories.products.count(),
      reservations: this.repositories.reservations.count(),
      productsByStatus,
      reservationsByStatus,
    };
  }

  listLogs(adminId, { action, operatorId, limit = 100 } = {}) {
    this.#requirePermission(adminId, "log:read");
    return this.repositories.logs
      .find((log) => (!action || log.action === action) && (!operatorId || log.operatorId === operatorId))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, Math.min(500, Math.max(1, limit)));
  }

  #sellerReservationAction(sellerId, reservationId, action, reason = "") {
    this.#requirePermission(sellerId, "reservation:manage");
    return this.repositories.unitOfWork.execute(() => {
      const reservation = this.repositories.reservations.require(reservationId);
      const product = this.repositories.products.require(reservation.productId);
      this.#requireOwner(sellerId, product);
      if (action === "confirm") {
        reservation.confirmBySeller(this.clock);
        product.sellerConfirm(this.clock);
      } else {
        reservation.rejectBySeller(reason, this.clock);
        product.releaseReservation(this.clock);
      }
      this.repositories.reservations.save(reservation);
      this.repositories.products.save(product);
      this.#log(sellerId, `RESERVATION_${action.toUpperCase()}`, "Reservation", reservationId);
      this.#persist();
      return reservation;
    });
  }

  #requirePermission(userId, action) {
    const user = this.repositories.users.require(userId);
    if (!user.hasPermission(action)) throw new PermissionError();
    return user;
  }

  #requireOwner(userId, product) {
    this.#requirePermission(userId, "product:edit");
    if (product.sellerId !== userId) throw new PermissionError("只能操作自己发布的商品");
  }

  #safeUser(user) {
    const { passwordHash: _passwordHash, ...safe } = user.toJSON();
    return safe;
  }

  #log(operatorId, action, targetType, targetId, details = {}) {
    this.repositories.logs.insert(
      new OperationLog({ operatorId, action, targetType, targetId, details }, { clock: this.clock }),
    );
  }

  #persist() {
    this.storage?.save(this.repositories);
  }
}

