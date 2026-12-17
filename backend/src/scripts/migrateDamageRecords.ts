import "../config/dotenvconfig.js";
import "dotenv/config";
import mongoose from "mongoose";
import {connectDB} from "../config/db.js";
import {migrateDamageRecords, removeVerifiedLegacyDamageRecords} from "../services/damageMigration.service.js";

const [mode = "inspect"] = process.argv.slice(2);
if (mode !== "inspect" && mode !== "apply" && mode !== "verify" && mode !== "cleanup") {
  throw new Error("Use inspect, apply, verify, or cleanup.");
}

try {
  // A read-only inspection must not create indexes or collections on the target.
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
  await connectDB();
  if (mode === "apply") {
    const {DamageWorkflowModel} = await import("../models/DamageWorkflowModel.js");
    await DamageWorkflowModel.createIndexes();
  }
  console.log(await (mode === "cleanup" ? removeVerifiedLegacyDamageRecords() : migrateDamageRecords(mode)));
} finally {
  await mongoose.disconnect();
}
