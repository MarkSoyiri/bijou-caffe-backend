import { tryGetIO } from "./index.js";

export function emitToAdmins(event: string, payload: unknown) {
  tryGetIO()?.to("admin:deliveries").emit(event, payload);
}

export function emitToRiderUser(userId: string, event: string, payload: unknown) {
  tryGetIO()?.to(`rider:${userId}`).emit(event, payload);
}

export function emitToOrder(reference: string, event: string, payload: unknown) {
  tryGetIO()?.to(`order:${reference}`).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  tryGetIO()?.to(`user:${userId}`).emit(event, payload);
}