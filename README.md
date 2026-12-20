# BRAINSTORM

Academic examination practice platform, built with Next.js, TypeScript and Tailwind CSS.
Supabase (database and login) and Python (question extraction) arrive in later phases.

- [Requirements](REQUIREMENTS.md)
- [Progress and roadmap](docs/PROGRESS.md)

## Setup (Bash UCRT64, from the project folder)

```bash
npm ci
python -m venv .venv          # only if .venv does not exist
npm run dev                   # http://127.0.0.1:3000, stop with Ctrl+C
```

## Checks

```bash
npm run lint
npm test
npm run typecheck
npm run build
```

Run `typecheck` and `build` one after the other, with the dev server stopped. They share the
`.next` folder.

## Private material

The course folders, `data/`, archives, notebooks, LaTeX, PDF and CSV files are ignored by Git.
Never force-add them. `tests/repository-safety.test.ts` checks this.
