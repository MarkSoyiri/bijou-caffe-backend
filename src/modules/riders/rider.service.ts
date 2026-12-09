import { ACCOUNT_STATUSES, RIDER_AVAILABILITY, ROLES } from "@bijou/shared";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors.js";
import { hashPassword } from "../auth/auth.service.js";
import { UserModel } from "../users/user.model.js";
import { RiderModel } from "./rider.model.js";
import { DeliveryModel } from "../deliveries/delivery.model.js";
import { OrderModel } from "../orders/order.model.js";

export async function registerRider(input: any) {
  const fullName = String(input.fullName || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  const phone = String(input.phone || "").trim();
  const password = String(input.password || "");
  const vehicleType = String(input.vehicleType || "").trim();
  const vehicleRegistration = String(input.vehicleRegistration || "").trim() || null;
  const profilePhoto = String(input.profilePhoto || "").trim() || null;

  if (!fullName || !email || !phone || !password || !vehicleType) throw badRequest("Missing required fields");
  if (password.length < 8) throw badRequest("Password must be at least 8 characters");
  const existing = await UserModel.findOne({ email });
  if (existing) throw conflict("Email already in use");

  const passwordHash = await hashPassword(password);
  const user = await UserModel.create({
    fullName, email, phone, passwordHash,
    role: ROLES.RIDER,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
  });
  const rider = await RiderModel.create({
    userId: user._id,
    vehicleType,
    vehicleRegistration,
    profilePhoto,
    availability: RIDER_AVAILABILITY.OFFLINE,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
    approvalStatus: "PENDING",
  });
  return { rider: { ...rider.toObject(), id: String(rider._id), user: { id: String(user._id), fullName, email, phone, role: user.role } } };
}

export async function getMyRiderProfile(userId: string) {
  const rider = await RiderModel.findOne({ userId }).lean();
  if (!rider) throw notFound("Rider profile not found");
  const user = await UserModel.findById(userId).lean();
  return { rider: { ...rider, id: String((rider as any)._id), user: user ? { id: String(user._id), fullName: user.fullName, email: user.email, phone: user.phone, role: user.role } : null } };
}

export async function updateAvailability(userId: string, availability: string) {
  if (![RIDER_AVAILABILITY.OFFLINE, RIDER_AVAILABILITY.AVAILABLE].includes(availability as any)) {
    throw badRequest("Invalid availability");
  }
  const rider = await RiderModel.findOne({ userId });
  if (!rider) throw notFound("Rider profile not found");
  if (rider.approvalStatus !== "APPROVED") throw forbidden("Rider is not approved");
  if (rider.accountStatus !== ACCOUNT_STATUSES.ACTIVE) throw forbidden("Rider account is not active");
  rider.availability = availability as any;
  await rider.save();
  return { rider };
}

export async function adminListRiders() {
  // Self-heal: staff users created with role RIDER (via admin staff) may not have a Rider profile yet.
  // Create missing Rider records so they appear in riders/dispatch and can be approved/assigned.
  const riderUsers = await UserModel.find({ role: ROLES.RIDER }).select("_id accountStatus").lean();
  if (riderUsers.length > 0) {
    const existing = await RiderModel.find({ userId: { $in: riderUsers.map((u) => u._id) } }).select("userId").lean();
    const existingSet = new Set(existing.map((r: any) => String(r.userId)));
    const missing = riderUsers.filter((u: any) => !existingSet.has(String(u._id)));
    if (missing.length > 0) {
      await RiderModel.insertMany(
        missing.map((u: any) => ({
          userId: u._id,
          vehicleType: null,
          vehicleRegistration: null,
          profilePhoto: null,
          availability: RIDER_AVAILABILITY.OFFLINE,
          accountStatus: u.accountStatus || ACCOUNT_STATUSES.ACTIVE,
          approvalStatus: "PENDING",
        })),
        { ordered: false },
      ).catch(() => null);
    }
  }

  const riders = await RiderModel.find().sort({ createdAt: -1 }).lean();
  const userIds = riders.map((r) => r.userId);
  const users = await UserModel.find({ _id: { $in: userIds } }).lean();
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const riderIds = riders.map((r) => r._id);
  const [activeAgg, completedAgg, failedAgg] = await Promise.all([
    DeliveryModel.aggregate([{ $match: { riderId: { $in: riderIds }, status: { $in: ["ASSIGNED","ACCEPTED","RIDER_ARRIVED","COLLECTED","OUT_FOR_DELIVERY"] } } }, { $group: { _id: "$riderId", count: { $sum: 1 } } }]),
    DeliveryModel.aggregate([{ $match: { riderId: { $in: riderIds }, status: "DELIVERED" } }, { $group: { _id: "$riderId", count: { $sum: 1 } } }]),
    DeliveryModel.aggregate([{ $match: { riderId: { $in: riderIds }, status: "FAILED" } }, { $group: { _id: "$riderId", count: { $sum: 1 } } }]),
  ]);
  const m = (arr:any[]) => new Map(arr.map((x:any)=>[String(x._id), x.count]));
  const activeMap=m(activeAgg), completedMap=m(completedAgg), failedMap=m(failedAgg);
  return {
    riders: riders.map((r: any) => {
      const u: any = userMap.get(String(r.userId));
      return {
        ...r, id: String(r._id),
        user: u ? { id: String(u._id), fullName: u.fullName, email: u.email, phone: u.phone } : null,
        activeDeliveries: activeMap.get(String(r._id)) || 0,
        completedDeliveries: completedMap.get(String(r._id)) || 0,
        failedDeliveries: failedMap.get(String(r._id)) || 0,
      };
    })
  };
}

export async function adminUpdateRider(id: string, patch: any) {
  const rider = await RiderModel.findById(id);
  if (!rider) throw notFound("Rider not found");
  const nextStatus = patch.accountStatus ?? rider.accountStatus;
  if (nextStatus === ACCOUNT_STATUSES.SUSPENDED || nextStatus === ACCOUNT_STATUSES.DISABLED || patch.approvalStatus === "SUSPENDED" || patch.approvalStatus === "REJECTED") {
    const active = await DeliveryModel.countDocuments({ riderId: rider._id, status: { $in: ["ASSIGNED","ACCEPTED","RIDER_ARRIVED","COLLECTED","OUT_FOR_DELIVERY"] } });
    if (active > 0) throw conflict("Rider has active deliveries. Reassign or resolve them before deactivation/suspension.");
  }
  if (patch.approvalStatus) rider.approvalStatus = patch.approvalStatus;
  if (patch.accountStatus) rider.accountStatus = patch.accountStatus;
  if (patch.availability) rider.availability = patch.availability;
  await rider.save();
  return { rider };
}