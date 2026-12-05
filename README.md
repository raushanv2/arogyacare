# Clinic Management Application (Web + Mobile Monorepo)

Multi-role Clinic Management System built with:
- **Backend (`apps/api`)**: Node.js, TypeScript, Express, Prisma ORM, PostgreSQL, Socket.io, PDFKit, Pino, Swagger/OpenAPI
- **Frontend & Mobile (`apps/web-mobile`)**: Angular 18 (`NgModule`), Tailwind CSS, RxJS, Apache Cordova (Android & iOS)
- **Shared Types (`packages/shared-types`)**: Shared TypeScript enums & API/Socket contracts

## Monorepo Structure

```text
/
├── package.json                 # npm workspaces root
├── tsconfig.base.json           # shared strict TypeScript config
├── docker-compose.yml           # PostgreSQL 16 + API + optional MinIO (S3)
├── packages/
│   └── shared-types/            # Shared enums, DTO contracts, Socket events
└── apps/
    ├── api/                     # Express + Prisma + Socket.io backend
    │   ├── prisma/
    │   │   ├── schema.prisma    # PostgreSQL schema
    │   │   └── seed.ts          # Sample clinic, roles, doctors, medicines, services, patients
    │   ├── .env.example
    │   └── Dockerfile
    └── web-mobile/              # Angular 18 NgModule + Cordova (upcoming phase)
```

## Quick Start (Phase 1 — Database & Schema)

1. Copy `apps/api/.env.example` to `apps/api/.env`.
2. Start PostgreSQL:
   ```bash
   docker compose up -d postgres
   ```
3. Install dependencies, run migrations, and seed sample data:
   ```bash
   npm install
   npm run prisma:generate
   npm run prisma:migrate
   npm run prisma:seed
   ```
