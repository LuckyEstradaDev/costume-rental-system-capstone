# Morena Gowns and Barong

Morena Gowns and Barong is a full-stack capstone project for a formalwear shop in Naic, Cavite. Customers can browse, rent, or buy gowns, barongs, and Filipiniana outfits. Store staff can manage stock, reservations, payments, pickups, returns, and exchanges. Eligible outfits also support a browser-based 3D virtual try-on.

## Problem

Formalwear rentals require a shop to track size availability, due dates, outstanding balances, and garment condition at pickup and return. Customers also need a way to assess fit when shopping remotely.

## Solution

The project connects a customer storefront to a shared inventory and order system. Customers can select a variant, size, and rental dates, then follow their order from checkout to pickup or return. Staff use the same order record to check payment status, record garment condition, and handle exchanges and damage. Virtual try-on gives customers a live preview and fit feedback using measurements entered for the selected garment size.

## Features

| Area | Features |
| --- | --- |
| Storefront | Browse outfits and packages, choose colors and sizes, rent or buy, track orders, and leave reviews. |
| Inventory and reservations | Manage variants, stock, and package contents. Check availability during checkout and release stock when an unpaid reservation expires. |
| Checkout and payments | Record counter payments, handle reservation balances, support online checkout and payment status updates, and track refund requests. |
| Rental operations | Track pickups, returns, exchanges, security deposits, condition inspections, damage photos, and penalties. |
| Accounts and reporting | Support customer, staff, admin, and owner roles, email verification and password recovery, review moderation, and dashboard reporting. |
| Virtual try-on | Overlay a 3D garment on live webcam video and compare captured measurements against the selected size. |

## Screenshots

### Storefront

![Morena storefront homepage with formalwear and a Browse button](docs/screenshots/storefront.jpg)

### Customer sign-in

![Morena sign-in screen with email and password fields](docs/screenshots/sign-in.jpg)

## Virtual try-on

MediaPipe Pose Landmarker tracks shoulders, torso, and arms from the webcam feed. Three.js renders a GLB garment over the video and moves compatible sleeve bones with the wearer's arms. A standard-size reference card provides scale for measurements marked on a frozen camera frame. The app compares those measurements with the selected garment size. Waist fit uses an optional tape measurement supplied by the customer.

The feature requires camera permission, a supported garment model, and size measurements in inventory. Run it on `localhost` or serve it over HTTPS. See the [AR implementation notes](frontend/features/user-dashboard/AR/README.md) for the rendering and pose-tracking architecture.

## Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, Chart.js |
| Backend | Node.js, Express, TypeScript, REST API, node-cron |
| Database | MongoDB and Mongoose |
| Authentication | JWT sessions, bcrypt password hashing, and email one-time codes |
| Virtual try-on | MediaPipe Pose Landmarker, Three.js, React Webcam, and GLB garment models |
| Integrations | Cloudinary for media, Nodemailer with Gmail for email, QuickPay for supported purchases, and PayMongo test-mode payments |

## Run locally

You’ll need Node.js, npm, and a MongoDB instance. Use a local or dedicated development database. This setup uses Node.js 24 and the repository's npm lockfiles.

1. In `backend/`, create `.env.development` with your local settings.

   ```dotenv
   PORT=5000
   CLIENT_URL=http://localhost:3000
   MONGODB_URI=mongodb://127.0.0.1:27017/morena_dev
   ACCESS_TOKEN_SECRET=<replace-with-a-local-secret>
   ```

2. In `frontend/`, create `.env.local` to point the frontend at the API.

   ```dotenv
   NEXT_PUBLIC_BACKEND_URL=http://localhost:5000
   ```

3. From the repository root, run the backend in one terminal.

   ```sh
   cd backend
   npm ci
   npm run dev
   ```

4. From the repository root, run the frontend in a second terminal.

   ```sh
   cd frontend
   npm ci
   npm run dev
   ```

5. Open [the storefront](http://localhost:3000). The API runs at [localhost:5000](http://localhost:5000). The catalog and dashboards display records from the configured database.

### Integration settings

Configure these variables for the workflows you want to use. Keep service credentials in your local environment files.

| Workflow | Backend variables | Frontend variables |
| --- | --- | --- |
| Email verification and password reset | `EMAIL_USER`, `EMAIL_PASSWORD` | — |
| Cloudinary uploads | `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY` | — |
| QuickPay checkout | `QUICKPAY_API_KEY`, `QUICKPAY_WEBHOOK_SECRET` | `NEXT_PUBLIC_QUICKPAY_ENABLED=true` |
| PayMongo test payments | `PAYMONGO_TEST_SECRET_KEY`, `WEBHOOK_TEST_SECRET` | `NEXT_PUBLIC_PAYMONGO_TEST_PUBLIC_KEY`, `NEXT_PUBLIC_SITE_URL` |

For Cloudinary uploads, use credentials for the cloud configured in `backend/src/config/cloudinary.ts`. Payment status updates depend on provider webhooks reaching `/api/quickpay/webhook` or `/api/paymongo/webhook` on the backend.

## Repository layout

```text
frontend/app/       Next.js routes and layouts
frontend/features/  Storefront, customer, admin, and virtual try-on features
backend/src/        Express API and MongoDB data access
docs/screenshots/   Captures of the application
```

The backend follows a routes → controllers → services → repositories → models structure. Express handles the API, Mongoose models the stored data, and scheduled jobs expire unpaid reservations and pending exchange requests.
