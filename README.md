# BRAINSTORM

Academic examination practice platform, built with Next.js, TypeScript and Tailwind CSS.
Python scripts extract questions from the source papers. The data lives either in a private database
on this computer or in Supabase; both run the same SQL.

- [Requirements](REQUIREMENTS.md)
- [Progress and roadmap](docs/PROGRESS.md)

## Run it on this computer (Bash UCRT64, from the project folder)

Needs Node.js 22.18 or newer.

```bash
npm ci
cp -n .env.example .env.local     # keeps an existing .env.local
npm run setup:local               # builds data/local-db, imports data/import as drafts
npm run build
npm start                         # http://127.0.0.1:4310, stop with Ctrl+C
```

`npm run setup:local -- --publish` also publishes every question that passes all checks. The
instructor's email and password are written to `data/local-accounts.txt`. Students create their own
accounts on the website. Stop the website before running the setup again; it keeps existing data.

While changing code, use `npm run dev` instead of `build` and `start`.

## Checks

```bash
npm run lint
npm test
npm run test:python
npm run typecheck
npm run build
```

Run `typecheck` and `build` one after the other, with the dev server stopped. They share the
`.next` folder.

## Extract questions

```bash
.venv/Scripts/python.exe scripts/extract_papers.py             # every paper in scripts/sources.json
.venv/Scripts/python.exe scripts/extract_papers.py --only LLM  # only matching papers
```

Results go to `data/extracted/`: `report.md` (counts and flags) and one folder per paper. Each run
rebuilds them, so do not edit them by hand. To add a paper, add an entry to `scripts/sources.json`.

## Add a paper

1. Extract it (above). Check `data/extracted/report.md`.
2. Write hints, solutions, topics and difficulty in `data/reviews/`.
3. `.venv/Scripts/python.exe scripts/prepare_import.py` writes `data/import/*.json`.
4. On the website: Instructor > Papers > import. Check the file first, then import it as drafts.
5. Review each question, then change its status to published.

## Use Supabase instead

Done for `brainstorm-dev` on 2026-12-21. The owner runs these steps, because they sign in to Supabase.

```bash
npx supabase login
npx supabase link --project-ref adlrszdyswiihlnyhvfm
npx supabase db push --dry-run --remote    # read the list first
npx supabase db push --remote              # creates the tables
```

1. In `.env.local`, remove the `BRAINSTORM_DATABASE` line and set the URL and publishable key.
2. Dashboard > Authentication > URL Configuration: set the Site URL and allow
   `http://127.0.0.1:4310/auth/callback`, and later the same path on the public address.
3. Create your account on the website, then make it an instructor in the dashboard SQL editor:
   `insert into private.user_roles (user_id, role) select id, 'admin' from auth.users where email = 'YOUR EMAIL';`
4. Import the files in `data/import/` from the Instructor page.
5. Create a separate student test account, then check what students can reach. Run it in Windows
   PowerShell, so the password stays hidden: `node scripts/check-student.mts`

Never put a Supabase secret key in this project. The website does not need one.

## Private material

The course folders, `data/`, archives, notebooks, LaTeX, PDF and CSV files are ignored by Git.
Never force-add them. `tests/repository-safety.test.ts` checks this.
