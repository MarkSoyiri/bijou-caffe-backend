import { ACCOUNT_STATUSES, RIDER_AVAILABILITY, ROLES } from "@bijou/shared";
import { connectDb, disconnectDb } from "../config/db.js";
import { logger } from "../config/logger.js";
import { hashPassword } from "../modules/auth/auth.service.js";
import { RiderModel } from "../modules/riders/rider.model.js";
import { UserModel } from "../modules/users/user.model.js";

async function main() {
  await connectDb();
  try {
    const fullName = process.env.SEED_EXAMPLE_RIDER_NAME || "Example Rider";
    const email = (process.env.SEED_EXAMPLE_RIDER_EMAIL || "rider@example.com").toLowerCase();
    const phone = process.env.SEED_EXAMPLE_RIDER_PHONE || "+233200000001";
    const vehicleType = process.env.SEED_EXAMPLE_RIDER_VEHICLE_TYPE || "Motorbike";
    const vehicleRegistration = process.env.SEED_EXAMPLE_RIDER_VEHICLE_REG || "BX-123-24";
    const password = process.env.SEED_EXAMPLE_RIDER_PASSWORD || "RiderPass123!";

    const existing = await UserModel.findOne({ email });
    if (existing) {
      console.log(`Example rider already exists: ${email}`);
      logger.info({ email }, "seed_example_rider.skipped_exists");
      return;
    }

    const passwordHash = await hashPassword(password);
    const user = await UserModel.create({
      fullName,
      email,
      phone,
      passwordHash,
      role: ROLES.RIDER,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
    });
    await RiderModel.create({
      userId: user._id,
      vehicleType,
      vehicleRegistration,
      availability: RIDER_AVAILABILITY.OFFLINE,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
    });

    logger.info({ email, userId: String(user._id) }, "seed_example_rider.created");
    console.log(`Example rider created: ${email} / ${password}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
