import mongoose from "mongoose";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import { createApp } from "./app.js";
import { parseConfig } from "./core/config.js";
import { openDatabaseConnection, verifyReplicaSet } from "./core/db.js";
import { ensureIndexes } from "./core/models.js";
import {
  startupDiagnostic,
  type StartupStage,
} from "./monitoring/startup-diagnostics.js";
import { registerTelegramWebhook } from "./notifications/telegram-webhook-registration.js";
import { BackgroundLifecycle } from "./core/background-lifecycle.js";
import { startProductionMonitor } from "./monitoring/production-monitor.js";

let stage: StartupStage = "configuration";
try {
  const config = parseConfig(process.env);
  const lifecycle = new BackgroundLifecycle();
  stage = "application";
  // tsc emits this module at apps/api/dist/apps/api/src/server.js.
  const app = createApp(config, {
    lifecycle,
    ...(config.NODE_ENV === "production"
      ? {
          frontendDist: fileURLToPath(
            new URL("../../../../../web/dist/", import.meta.url),
          ),
        }
      : {}),
  });
  stage = "mongodb_connection";
  await openDatabaseConnection(config.MONGODB_URI);
  stage = "replica_set";
  await verifyReplicaSet();
  stage = "index_initialization";
  await ensureIndexes();
  stage = "listen";
  const server = await new Promise<Server>((resolve, reject) => {
    const pending = app.listen(config.PORT, "0.0.0.0");
    pending.once("error", reject);
    pending.once("listening", () => {
      pending.off("error", reject);
      resolve(pending);
    });
  });
  console.info(
    JSON.stringify({
      event: "startup",
      status: "listening",
      port: config.PORT,
    }),
  );
  const stopMonitor = startProductionMonitor(config, lifecycle);
  const dbEvents = [
    "connected",
    "disconnected",
    "reconnected",
    "error",
  ] as const;
  const handlers = dbEvents.map((status) => {
    const handler = () =>
      console.info(JSON.stringify({ event: "mongodb", status }));
    mongoose.connection.on(status, handler);
    return handler;
  });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    lifecycle.stop();
    stopMonitor();
    console.info(JSON.stringify({ event: "shutdown", status: "started" }));
    const timeout = setTimeout(() => {
      console.error(
        JSON.stringify({
          event: "shutdown",
          status: "interrupted",
          code: "DRAIN_TIMEOUT",
          activeJobs: lifecycle.activeCount,
        }),
      );
      process.exit(1);
    }, 10_000).unref();
    server.close((error) => {
      void (async () => {
        let failed = !!error;
        try {
          await lifecycle.drain();
          dbEvents.forEach((event, index) =>
            mongoose.connection.off(event, handlers[index]!),
          );
          await mongoose.disconnect();
        } catch {
          failed = true;
        }
        clearTimeout(timeout);
        console.info(
          JSON.stringify({
            event: "shutdown",
            status: failed ? "failed" : "completed",
          }),
        );
        process.exit(failed ? 1 : 0);
      })();
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  void registerTelegramWebhook(config);
} catch (error) {
  console.error(JSON.stringify(startupDiagnostic(stage, error)));
  process.exitCode = 1;
  try {
    await mongoose.disconnect();
  } catch {
    console.error(JSON.stringify(startupDiagnostic("cleanup", undefined)));
  }
}
