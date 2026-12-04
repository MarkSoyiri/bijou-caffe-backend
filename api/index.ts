import { createApp } from "../src/app.js";
import { connectDb } from "../src/config/db.js";

const app = createApp();
let connected = false;

export default async function handler(req: any, res: any) {
  if (!connected) {
    await connectDb();
    connected = true;
  }
  return app(req, res);
}

export const config = {
  api: {
    bodyParser: false,
  },
};
