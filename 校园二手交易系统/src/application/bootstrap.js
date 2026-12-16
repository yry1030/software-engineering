import { MarketService } from "./marketService.js";
import { hashPassword } from "./password.js";
import { AdminInviteCode, User } from "../domain/entities.js";
import { ProductCategory, UserRole } from "../domain/enums.js";
import { createRepositories } from "../infrastructure/repository.js";
import { JsonStorage } from "../infrastructure/storage.js";

export function createApplication() {
  const repositories = createRepositories();
  const storage = new JsonStorage();
  try { storage.load(repositories); } catch { storage.clear(); }
  const service = new MarketService(repositories, { storage });
  if (repositories.users.count() === 0) seed(service, repositories, storage);
  return { service, repositories, storage };
}

function addUser(repositories, username, role, phone) {
  const user = new User({ username, role, phone, passwordHash: hashPassword("123456") });
  repositories.users.insert(user);
  return user;
}

function seed(service, repositories, storage) {
  const admin = addUser(repositories, "admin", UserRole.ADMIN, "13800000001");
  const seller = addUser(repositories, "seller", UserRole.SELLER, "13800000002");
  addUser(repositories, "buyer", UserRole.BUYER, "13800000003");
  repositories.invites.insert(new AdminInviteCode({ codeHash: hashPassword("ADMIN2026") }));
  const items = [
    ["高等数学教材（第七版）", "九成新，无缺页，少量重点标注。", 28, ProductCategory.BOOKS, "图书馆南门", "https://images.unsplash.com/photo-1544947950-fa07a98d237f?w=900"],
    ["机械键盘 87键", "青轴，灯光与按键功能正常，附数据线。", 128, ProductCategory.DIGITAL, "大学生活动中心", "https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=900"],
    ["校园通勤自行车", "骑行顺畅，车锁一起送，适合校内通勤。", 260, ProductCategory.SPORTS, "东门停车棚", "https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=900"],
    ["宿舍护眼台灯", "三档亮度，可充电，外观干净。", 35, ProductCategory.DAILY, "一食堂门口", "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=900"],
  ];
  items.forEach(([title, description, price, category, tradeLocation, imageUrl]) => {
    const product = service.createProduct(seller.userId, { title, description, price, category, tradeLocation, images: [{ imageUrl }] });
    const { review } = service.submitProduct(seller.userId, product.productId);
    service.approveProduct(admin.userId, review.reviewId);
  });
  storage.save(repositories);
}
