import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ACCOUNT_STATUSES, RIDER_AVAILABILITY, ROLES } from "@bijou/shared";
import { connectDb, disconnectDb } from "../config/db.js";
import { logger } from "../config/logger.js";
import { hashPassword } from "../modules/auth/auth.service.js";
import { RiderModel } from "../modules/riders/rider.model.js";
import { UserModel } from "../modules/users/user.model.js";

async function prompt(question: string, hidden = false): Promise<string> {
  if (!hidden) {
    const rl = readline.createInterface({ input, output });
    const answer = await rl.question(question);
    rl.close();
    return answer.trim();
  }
  if (!input.isTTY) {
    const rl = readline.createInterface({ input, output });
    const answer = await rl.question(question);
    rl.close();
    return answer.trim();
  }
  output.write(question);
  return await new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    const onData = (chunk: Buffer) => {
      const str = chunk.toString("utf8");
      if (str === "\n" || str === "\r" || str === "\r\n") {
        output.write("\n");
        input.setRawMode?.(false);
        input.pause();
        input.removeListener("data", onData);
        resolve(Buffer.concat(chunks).toString("utf8").trim());
      } else if (str === "\u0003") {
        process.exit(1);
      } else if (str === "\u0008" || str === "\u007f") {
        chunks.pop();
      } else {
        chunks.push(chunk);
      }
    };
    input.setRawMode?.(true);
    input.resume();
    input.on("data", onData);
  });
}

async function main() {
  await connectDb();
  try {
    const fullName = process.env.SEED_RIDER_NAME || (await prompt("Rider full name: "));
    const email = (process.env.SEED_RIDER_EMAIL || (await prompt("Rider email: "))).toLowerCase();
    const phone = process.env.SEED_RIDER_PHONE || (await prompt("Rider phone: "));
    const vehicleType = process.env.SEED_RIDER_VEHICLE_TYPE || (await prompt("Vehicle type (optional): "));
    const vehicleRegistration = process.env.SEED_RIDER_VEHICLE_REG || (await prompt("Vehicle registration (optional): "));
    const password = process.env.SEED_RIDER_PASSWORD || (await prompt("Rider password: ", true));
    const confirm = process.env.SEED_RIDER_PASSWORD ? process.env.SEED_RIDER_PASSWORD : await prompt("Confirm password: ", true);

    if (!fullName || !email || !phone || !password) throw new Error("Full name, email, phone and password are required");
    if (password.length < 8) throw new Error("Password must be at least 8 characters");
    if (password !== confirm) throw new Error("Passwords do not match");

    const existing = await UserModel.findOne({ email });
    if (existing) throw new Error("A user with this email already exists");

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
      vehicleType: vehicleType || null,
      vehicleRegistration: vehicleRegistration || null,
      availability: RIDER_AVAILABILITY.OFFLINE,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
    });

    logger.info({ email, userId: String(user._id) }, "Rider account created");
    console.log(`Rider account created for ${email}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
