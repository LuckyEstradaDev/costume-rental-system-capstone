import "./config/dotenvconfig.js";
import "dotenv/config";
import express, {type Request, type Response} from "express";
import AuthRoutes from "./routes/AuthRoutes.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import OutfitRoutes from "./routes/OutfitRoutes.js";
import ImageRoutes from "./routes/ImageRoutes.js";
import {connectDB} from "./config/db.js";
import CartRoutes from "./routes/CartRoutes.js";
import OrderRoutes from "./routes/OrderRoutes.js";
import RentRoutes from "./routes/RentRoutes.js";
import UserRoutes from "./routes/UserRoutes.js";
import ReviewRoutes from "./routes/ReviewRoutes.js";
import AdminRoutes from "./routes/AdminRoutes.js";
import PaymentRoutes from "./routes/PaymentRoutes.js";
import PackageRoutes from "./routes/PackageRoutes.js";
import PackageCartRoutes from "./routes/PackageCartRoutes.js";
import PaymongoRoutes from "./routes/PaymongoRoutes.js";
import QuickPayRoutes from "./routes/QuickPayRoutes.js";
import OTPRoutes from "./routes/OTPRoutes.js";
import DamageRoutes from "./routes/DamageRoutes.js";
const app = express();

export const databaseConnection = connectDB();

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true, // allow cookies
  }),
);
app.use(cookieParser());
app.use(
  "/api/paymongo",
  express.raw({type: "application/json"}),
  PaymongoRoutes,
);

app.get("/", (req: Request, res: Response) => {
  res.send("server is running;");
});

app.use("/api/quickpay", QuickPayRoutes);
app.use(express.json());
app.use("/api/damage", DamageRoutes);
app.use("/api/auth", AuthRoutes);
app.use("/api/otp", OTPRoutes);
app.use("/api/outfits", OutfitRoutes);
app.use("/api/cloudinary", ImageRoutes);
app.use("/api/cart", CartRoutes);
app.use("/api/orders", OrderRoutes);
app.use("/api/rents", RentRoutes);
app.use("/api/users", UserRoutes);
app.use("/api/reviews", ReviewRoutes);
app.use("/api/review", ReviewRoutes);
app.use("/api/admin", AdminRoutes);
app.use("/api/payment", PaymentRoutes);
app.use("/api/packages", PackageRoutes);
app.use("/api/package-cart", PackageCartRoutes);

export default app;
