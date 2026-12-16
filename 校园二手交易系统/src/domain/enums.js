export const UserRole = Object.freeze({
  BUYER: "BUYER",
  SELLER: "SELLER",
  ADMIN: "ADMIN",
});

export const ProductStatus = Object.freeze({
  DRAFT: "DRAFT",
  PENDING_REVIEW: "PENDING_REVIEW",
  REJECTED: "REJECTED",
  PUBLISHED: "PUBLISHED",
  RESERVED: "RESERVED",
  SELLER_CONFIRMED: "SELLER_CONFIRMED",
  SOLD: "SOLD",
  OFF_SHELF: "OFF_SHELF",
  VIOLATION_OFF_SHELF: "VIOLATION_OFF_SHELF",
});

export const ReviewStatus = Object.freeze({
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  CLOSED: "CLOSED",
});

export const ReservationStatus = Object.freeze({
  PENDING: "PENDING",
  SELLER_CONFIRMED: "SELLER_CONFIRMED",
  SELLER_REJECTED: "SELLER_REJECTED",
  BUYER_CANCELLED: "BUYER_CANCELLED",
  COMPLETED: "COMPLETED",
  VIOLATION_CLOSED: "VIOLATION_CLOSED",
});

export const ProductCategory = Object.freeze({
  BOOKS: "BOOKS",
  DIGITAL: "DIGITAL",
  SPORTS: "SPORTS",
  DAILY: "DAILY",
  CLOTHING: "CLOTHING",
  OTHER: "OTHER",
});

export const ACTIVE_RESERVATION_STATUSES = Object.freeze([
  ReservationStatus.PENDING,
  ReservationStatus.SELLER_CONFIRMED,
]);

export function enumContains(enumObject, value) {
  return Object.values(enumObject).includes(value);
}

