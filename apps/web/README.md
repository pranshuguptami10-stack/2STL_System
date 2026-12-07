# Image2Print Web

Standalone Next.js App Router shell for the Image2Print workspace.

```sh
npm install
npm run dev
```

Open `http://localhost:3000`. The 3D viewer is isolated behind a client-only dynamic import. Its initial model is `/public/sample.glb`.

## Backend utilities

Copy `.env.example` to `.env` and set PostgreSQL, S3-compatible storage, and fal.ai credentials as needed. The database schema is in `src/db/schema.ts`; its shared `JobRecord` contract lives in `../../packages/shared`.

```sh
npm run db:generate -- --name describe_change
npm run db:migrate
npm run test:fal
```

`test:fal` submits the fal.ai Hi3D v3.0 image-to-3D request using the documented public example image by default. To use another image URL: `npm run test:fal -- https://example.com/image.png`. It requires `FAL_KEY` and may incur model usage charges.

Read [`docs/migrations.md`](docs/migrations.md) for the schema history and deployment process.
