import { Router } from "express";
import { ROLES, PERMISSIONS } from "@bijou/shared";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission, requireRoles } from "../../middleware/authorize.js";
import { ok } from "../../utils/response.js";
import { adminEventRouter } from "../events/admin-event.routes.js";
import { adminExperienceRouter } from "../experiences/admin-experience.routes.js";
import { adminOrderRouter } from "../orders/admin-order.routes.js";
import { adminProductRouter } from "../products/admin-product.routes.js";
import * as orderController from "../orders/order.controller.js";
import { adminSettingsRouter } from "../settings/admin-settings.routes.js";
import { adminCustomerRouter } from "../customers/admin-customer.routes.js";
import { adminPaymentRouter } from "../payments/admin-payment.routes.js";
import { adminStaffRouter } from "./admin-staff.routes.js";
import { adminReservationRouter } from "../reservations/admin-reservation.routes.js";
import { adminRiderRouter } from "../riders/admin-rider.routes.js";
import { adminDeliveryRouter } from "../deliveries/admin-delivery.routes.js";
import { adminCategoryRouter } from "../categories/admin-category.routes.js";
import { adminAuditRouter } from "../audit/admin-audit.routes.js";
import { adminMediaRouter } from "../media/admin-media.routes.js";
import { adminPromotionRouter } from "../promotions/admin-promotion.routes.js";
import { adminExpenseRouter } from "../expenses/admin-expense.routes.js";
import { adminFinanceRouter } from "../finance/admin-finance.routes.js";
import { adminContactRouter } from "../contact/admin-contact.routes.js";
import { adminNotificationRouter } from "../notifications/admin-notification.routes.js";

export const adminRouter = Router();

adminRouter.use(authenticate);

// Any admin-side authenticated user can read their own admin session/profile context
adminRouter.get("/me", requireRoles(ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF), (req, res) => {
  return ok(res, { user: req.authUser });
});

// Dashboard stats - admin/manager with dashboard permission
adminRouter.get("/dashboard", requirePermission(PERMISSIONS.ADMIN_DASHBOARD_READ), orderController.adminDashboardStats);

// Kitchen board orders
adminRouter.get("/kitchen/orders", requirePermission(PERMISSIONS.KITCHEN_ORDERS_READ), orderController.kitchenListOrders);

// Finance analytics
adminRouter.use("/finance", adminFinanceRouter);
adminRouter.use("/expenses", adminExpenseRouter);

adminRouter.use("/events", adminEventRouter);
adminRouter.use("/experiences", adminExperienceRouter);
adminRouter.use("/orders", adminOrderRouter);
adminRouter.use("/categories", adminCategoryRouter);
adminRouter.use("/products", adminProductRouter);
adminRouter.use("/settings", adminSettingsRouter);
adminRouter.use("/customers", adminCustomerRouter);
adminRouter.use("/payments", adminPaymentRouter);
adminRouter.use("/staff", adminStaffRouter);
adminRouter.use("/reservations", adminReservationRouter);
adminRouter.use("/riders", adminRiderRouter);
adminRouter.use("/deliveries", adminDeliveryRouter);
adminRouter.use("/audit-logs", adminAuditRouter);
adminRouter.use("/media", adminMediaRouter);
adminRouter.use("/promotions", adminPromotionRouter);
adminRouter.use("/contact-messages", adminContactRouter);
adminRouter.use("/notifications", adminNotificationRouter);
