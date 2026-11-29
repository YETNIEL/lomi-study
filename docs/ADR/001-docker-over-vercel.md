# ADR 001 — Docker over Vercel

- Status: Accepted (Phase 1, 2026-11-28)
- Deciders: Nebiyu Biniyam Solomon (project owner); foundation worker

## Context

lomi-study needs hosting for a web SPA, a Node API, and a PostgreSQL
database. The two realistic options were:

1. **Vercel** (or similar serverless PaaS) for the web + API, with a hosted
   Postgres (Neon/Supabase/etc.).
2. **Docker Compose on a single VPS** (web + api + Postgres + optional
   Redis in containers).

## Decision

Deploy with Docker Compose on a single VPS (option 2).

## Rationale

- **One box, one bill, no vendor lock-in.** A single VPS runs the whole
  stack; moving hosts means moving the same compose file. Vercel + a hosted
  database splits the system across vendors and pricing models.
- **Long-running processes.** Certificate rendering (PNG/PDF) and batch
  issuing are CPU-bound, potentially minutes-long jobs. Serverless function
  timeouts and cold starts are a poor fit; a container has no such limit.
- **Database ownership.** PostgreSQL runs in a container with a named
  volume; backups are `pg_dump` to a file the owner controls. No hosted-DB
  free-tier row limits or surprise pricing.
- **Offline-first future.** The platform is for AASTU students in Addis
  Ababa; a VPS can be chosen in a nearby region and the stack keeps working
  the same way regardless of any one PaaS's status.
- **Cost.** A small VPS is cheaper than Vercel Pro + hosted Postgres once
  the project outgrows hobby tiers.

## Consequences

- The owner operates the VPS (updates, backups, TLS). `docs/DEPLOY.md`
  covers the routine tasks; backups are `pg_dump` via cron.
- `docker compose up` is **unverified in this VM** (no Docker here). The
  first build on a Docker host is the real test of the Dockerfiles.
- If a managed host is ever wanted, the containers are portable: the same
  images run on any Docker host.
