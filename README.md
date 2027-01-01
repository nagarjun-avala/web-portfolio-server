# 🚀 Portfolio Server

The dedicated backend API for the Dynamic Portfolio, built with Node.js, Express, and TypeScript. This server handles data persistence, authentication, analytics, and third-party integrations.

## ✨ Features

- **RESTful API Architecture**: Structured endpoints for portfolio data, blog posts, and admin operations.
- **Database Management**: MongoDB integration using Prisma ORM.
- **Secure Authentication**: JWT-based auth for admin dashboard and API key protection.
- **Visitor Analytics**: page views by day, device, browser and country, with masked IP addresses.
- **Email Integration**: Contact form processing via Resend.
- **Input Validation**: Robust data validation and error handling.
- **TypeScript**: Fully typed codebase for reliability and maintainability.

## 🛠️ Tech Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Language**: TypeScript
- **Database**: MongoDB & Prisma ORM
- **Authentication**: JSON Web Tokens (JWT), bcryptjs
- **Utilities**: Morgan (logging), Helmet (security), Compression, CORS

## 📁 Project Structure

```bash
server/
├── controllers/       # Request logic and handling
├── lib/               # Shared libraries (Prisma client, etc.)
├── middleware/        # Express middleware (Auth, Error handling)
├── prisma/            # Database schema and migrations
├── routes/            # API route definitions
├── scripts/           # Utility scripts (Seeding, Admin creation)
├── utils/             # Helper functions and loggers
├── index.ts           # Entry point
└── package.json
```

## 🚦 Getting Started

### Prerequisites

- **Node.js** (v18 or higher)
- **MongoDB** (Local instance or Atlas cluster)

### Installation

1.  **Install dependencies**:

    ```bash
    npm install
    ```

2.  **Environment Setup**:
    Create a `.env` file in the root directory based on `.env.example`:

    ```env
    # Core
    PORT=5000
    NODE_ENV=development

    # Database
    DATABASE_URL="mongodb://localhost:27017/portfolio"

    # Security
    JWT_SECRET="your-super-secret-key"

    # CORS
    CORS_ORIGINS="http://localhost:3000,https://your-domain.com"

    # Services
    RESEND_API_KEY="your-resend-api-key"
    ```

3.  **Database Setup**:
    Nothing to run by hand. `npm run dev` and `npm run build` generate the Prisma client, and `npm start` also runs `prisma db push`, which creates missing collections and indexes. In development, run `npm run db:push` yourself when you want that.

    `db push` never changes documents, but it removes indexes that are not in `prisma/schema.prisma`, so add indexes there and not in Atlas.

    (Optional) Seed the database with initial data:

    ```bash
    npm run seed
    ```

### Running the Server

- **Development Mode** (with hot-reload):

  ```bash
  npm run dev
  ```

- **Production Build**:
  ```bash
  npm run build
  npm start
  ```

## 🧪 Testing & Quality

- **Run Tests**:
  ```bash
  npm test
  ```
- **Lint Code**:
  ```bash
  npm run lint
  ```
- **Format Code**:
  ```bash
  npm run format
  ```

## 🚀 Deployment (Render)

The API runs on [Render](https://render.com) as a web service that builds this repo's `Dockerfile`.

- **CI** (`.github/workflows/ci.yml`) runs format, lint, type check, tests and `npm audit` on pull requests into `development` and `main`, and on pushes to `development`.
- **Deploys** come from Render's **Auto-Deploy**: Render rebuilds and deploys whenever `main` changes. To deploy only commits whose checks passed, set Auto-Deploy to **After CI Checks Pass** in Render → service → **Settings → Build & Deploy**.

One-time setup:

1. In Render → service → **Settings → Build & Deploy**, keep **Auto-Deploy** on, with `main` as the branch.
2. Set the app's environment variables in Render (**Environment** tab): `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, `NODE_ENV=production`, `REDIS_URL`, `RESEND_API_KEY`, `CLOUDINARY_*`, `TURNSTILE_SECRET_KEY`, and optionally `CONTACT_NOTIFY_EMAIL` and `VISITOR_LOG_RETENTION_DAYS`. Use a long random `JWT_SECRET` (32+ characters). Render sets `PORT` itself. Set the health check path to `/`.

`docker-compose.yml` is for running the API and Redis locally.

## 💾 Backups

A scheduled workflow takes an encrypted backup of the whole database every week and keeps it for 90 days. It needs two repository secrets, `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE`. Setup and restore steps are in [docs/BACKUPS.md](docs/BACKUPS.md).

## 🔐 Two-step sign-in

The admin can require a code from an authenticator app at sign-in. How it works, and what to do if you lose your phone, is in [docs/TWO_STEP_SIGN_IN.md](docs/TWO_STEP_SIGN_IN.md).

## 📖 API Endpoints Overview

| Method | Endpoint                  | Description               | Auth        |
| ------ | ------------------------- | ------------------------- | ----------- |
| `GET`  | `/api/portfolio`          | Get public portfolio data | Public      |
| `PUT`  | `/api/portfolio/uses`     | Replace the /uses page    | JWT         |
| `PUT`  | `/api/portfolio/home-map` | Replace the home page map | JWT         |
| `POST` | `/api/contact`            | Submit contact form       | Public      |
| `POST` | `/api/visitors`           | Track visitor             | Public      |
| `POST` | `/api/auth/login`         | Admin login               | Public      |
| `*`    | `/api/auth/2fa/*`         | Set up two-step sign-in   | JWT         |
| `GET`  | `/api/admin/*`            | Protected admin routes    | JWT/API Key |

## 🏷️ Versions

Version numbers and what changed in each release are in [CHANGELOG.md](CHANGELOG.md), which also says when to raise the version.

## 🤝 Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request
