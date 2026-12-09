import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { getEnv } from "../config/env.js";
import { logger } from "../config/logger.js";
import { getSessionUser, toAuthUser } from "../modules/auth/auth.service.js";
import { OrderModel } from "../modules/orders/order.model.js";

let ioRef: Server | null = null;

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    if (k) out[k] = v;
  });
  return out;
}

async function authSocket(socket: Socket) {
  const env = getEnv();
  const cookies = parseCookies(socket.request.headers.cookie);
  const token = cookies[env.SESSION_COOKIE_NAME];
  if (!token) return null;
  const result = await getSessionUser(token);
  if (!result || result.suspended) return null;
  return toAuthUser(result.user);
}

export function getIO() {
  if (!ioRef) throw new Error("Socket.IO not initialized");
  return ioRef;
}

export function tryGetIO() {
  return ioRef;
}

export function createSocketServer(httpServer: HttpServer) {
  const env = getEnv();
  const origins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
  const io = new Server(httpServer as unknown as ConstructorParameters<typeof Server>[0], {
    cors: { origin: origins, credentials: true },
  });
  ioRef = io;

  io.use(async (socket, next) => {
    try {
      const user = await authSocket(socket);
      (socket.data as any).user = user;
      next();
    } catch {
      next(new Error("Authentication failed"));
    }
  });

  io.on("connection", (socket) => {
    const user = (socket.data as any).user as { id: string; role: string } | null;
    logger.debug({ socketId: socket.id, userId: user?.id, role: user?.role }, "socket_connected");

    if (user) {
      socket.join(`user:${user.id}`);
      socket.join(`role:${user.role}`);
      if (user.role === "RIDER") socket.join(`rider:${user.id}`);
      if (user.role === "ADMIN" || user.role === "MANAGER") socket.join("admin:deliveries");
    }

    socket.on("tracking:subscribe", async (payload: { reference?: string; phone?: string }) => {
      try {
        const reference = String(payload?.reference || "").trim();
        if (!reference) return;
        const order = await OrderModel.findOne({ reference }).lean();
        if (!order) return;
        const isPrivileged = user && ["ADMIN", "MANAGER", "KITCHEN_STAFF"].includes(user.role);
        const isOwner = user && order.userId && String(order.userId) === user.id;
        let guestOk = false;
        if (!isOwner && !isPrivileged && !order.userId) {
          const phone = String(payload?.phone || "").replace(/\s+/g, "");
          const orderPhone = String((order as any).customer?.phone || "").replace(/\s+/g, "");
          guestOk = !!phone && phone === orderPhone;
        }
        if (isOwner || isPrivileged || guestOk) {
          socket.join(`order:${reference}`);
          socket.emit("tracking:subscribed", { reference });
        } else {
          socket.emit("tracking:error", { message: "Unauthorized tracking subscription" });
        }
      } catch (err) {
        logger.warn({ err }, "tracking_subscribe_failed");
      }
    });

    socket.on("disconnect", () => logger.debug({ socketId: socket.id }, "socket_disconnected"));
  });

  return io;
}