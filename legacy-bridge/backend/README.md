# Storage API

Self-hosted API for Legacy Bridge using open-source storage components.

## Backing Services

- PostgreSQL for persistent data
- Redis for OTP challenges
- MinIO for artifact object storage

## Run

```bash
npm install
npm run dev
```

Default URL: `http://localhost:8787`

## Key Endpoints

- `GET /api/health`
- `POST /api/auth/password/signin`
- `POST /api/auth/otp/request`
- `POST /api/auth/otp/verify`
- `GET /api/users`
- `POST /api/users/invite`
- `PUT /api/users/:userId`
- `DELETE /api/users/:userId`
- `GET /api/projects`
- `POST /api/projects`
- `PUT /api/projects/:projectId/state`
- `DELETE /api/projects/:projectId`
- `POST /api/projects/:projectId/members`
- `DELETE /api/projects/:projectId/members/:memberId`
- `PATCH /api/projects/:projectId/metrics`
- `POST /api/storage/presign-upload`
- `GET /api/storage/presign-download?key=<objectKey>`
