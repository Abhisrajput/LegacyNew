# Legacy Modernization Co-Pilot

AI-driven legacy system modernization platform with configurable LLM providers and a stage-based workflow.

## Tech Stack

- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, shadcn/ui
- **Backend:** Supabase by default (Postgres + Edge Functions / Deno), with optional external AI gateway
- **State:** Zustand, TanStack React Query

---

## Running Locally

### Prerequisites

- [Node.js](https://nodejs.org/) v18+ (or [Bun](https://bun.sh/))
- [Supabase CLI](https://supabase.com/docs/guides/cli/getting-started) v1.100+
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (required by Supabase CLI)

### 1. Clone & Install

```bash
git clone <YOUR_GIT_URL>
cd <YOUR_PROJECT_NAME>
npm install
```

### 2. Start Local Supabase

This spins up a local Postgres database, Auth, Storage, and Edge Functions runtime via Docker:

```bash
supabase start
```

After startup you'll see output like:

```
API URL: http://127.0.0.1:54321
anon key: eyJhb...
service_role key: eyJhb...
DB URL: postgresql://postgres:postgres@127.0.0.1:54322/postgres
Studio URL: http://127.0.0.1:54323
```

### 3. Configure Environment

Create a `.env.local` file in the project root (this file is gitignored):

```env
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<anon key from step 2>

# Optional: use any external AI gateway instead of Supabase Edge Functions
VITE_AI_GATEWAY_URL=https://your-gateway.example.com/v1/chat/completions
VITE_AI_GATEWAY_API_KEY=<gateway key>
VITE_AI_GATEWAY_AUTH_SCHEME=Bearer
```

### 4. Apply Database Migrations

All migrations live in `supabase/migrations/`. They are applied automatically when you run `supabase start`, but you can re-apply them with:

```bash
supabase db reset
```

### 5. Serve Edge Functions Locally

In a separate terminal:

```bash
supabase functions serve --env-file .env.local
```

If your edge functions need secrets (e.g. LLM API keys), create a `supabase/.env` file:

```env
MY_LLM_API_KEY=sk-...
```

Then serve with:

```bash
supabase functions serve --env-file supabase/.env
```

### 6. Start the Dev Server

```bash
npm run dev
```

The app will be available at **http://localhost:8080**.

---

## LLM Provider Configuration

The app supports any **OpenAI-compatible** API endpoint. Configure providers in the Project Settings UI:

| Provider | Base URL | Notes |
|----------|----------|-------|
| OpenAI | `https://api.openai.com/v1` | GPT-4o, GPT-4, etc. |
| Anthropic (via proxy) | `https://api.anthropic.com/v1` | Requires compatible proxy |
| Azure OpenAI | `https://<resource>.openai.azure.com/openai` | Use deployment name as model |
| AWS Bedrock (via proxy) | Your proxy URL | Route through OpenAI-compat proxy |
| Google Vertex (via proxy) | Your proxy URL | Route through OpenAI-compat proxy |
| Ollama (local) | `http://localhost:11434/v1` | Run models locally, no API key needed |

The frontend can target either:
- Supabase function endpoint (default): derived from `VITE_SUPABASE_URL`
- External gateway endpoint: `VITE_AI_GATEWAY_URL`

### Per-Stage Model Selection

Each modernization stage can use a different provider and model. Configure this in **Project Settings → LLM Providers → Stage Configuration**.

---

## Project Structure

```
src/
├── components/
│   ├── layout/          # App shell, navigation
│   ├── settings/        # LLM provider management
│   ├── shared/          # Reusable components
│   ├── stages/          # Stage-specific UIs
│   └── ui/              # shadcn/ui primitives
├── data/                # Mock data & prompt templates
├── hooks/               # Custom React hooks
├── lib/                 # AI client, utilities
├── pages/               # Route pages
├── store/               # Zustand stores
├── types/               # TypeScript types
└── integrations/
    └── supabase/        # Auto-generated client & types

supabase/
├── config.toml          # Supabase local config
├── functions/
│   └── ai-modernize/    # Edge function for LLM routing
└── migrations/          # SQL migrations

docs/
└── cloud-agnostic-migration.md  # Migration blueprint for AWS/Azure/GCP

skills/
└── llm-modernization-stages/
    ├── SKILL.md         # Model-agnostic stage playbook
    └── references/      # Stage and cloud deployment references
```

---

## Useful Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start frontend dev server |
| `npm run build` | Production build |
| `supabase start` | Start local Supabase stack |
| `supabase stop` | Stop local Supabase stack |
| `supabase db reset` | Reset DB & re-run migrations |
| `supabase functions serve` | Serve edge functions locally |
| `supabase migration new <name>` | Create a new migration file |

---

## Self-Hosting (Production)

To run fully self-hosted in production:

1. **Supabase:** Self-host via [supabase/supabase](https://github.com/supabase/supabase) Docker Compose, or use Supabase Cloud.
2. **Frontend:** Build with `npm run build` and deploy the `dist/` folder to any static host (Vercel, Netlify, Nginx, etc.).
3. **Edge Functions:** Deploy with `supabase functions deploy` or serve via Deno Deploy.
4. **Environment:** Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` at build time.

## Cloud-Agnostic Deployment (AWS / Azure / GCP)

Use the migration guide at `docs/cloud-agnostic-migration.md` to move away from Supabase-specific services.

Recommended pattern:
1. Keep the frontend static (CDN + object storage).
2. Move auth + data APIs to your cloud stack (or keep Supabase for data while migrating AI first).
3. Route every model through one AI gateway contract (`/v1/chat/completions`) so stage logic stays unchanged.
4. Reuse stage prompts from `skills/llm-modernization-stages` for provider-neutral execution.
