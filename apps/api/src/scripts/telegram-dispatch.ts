import mongoose from "mongoose";
import { parseConfig } from "../core/config.js";
import { connectDatabase } from "../core/db.js";
import { dispatchTelegram } from "../notifications/telegram-delivery.js";
const config = parseConfig(process.env);
try {
  await connectDatabase(config.MONGODB_URI);
  await dispatchTelegram(config);
} finally {
  await mongoose.disconnect();
}
