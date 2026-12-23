# Habit tracker

    pnpm install
    pnpm dev

To run the tests, install the test browser once with `pnpm exec playwright install chromium`, then `pnpm test`.

## Deploy

    git init -b main && git add . && git commit -m "Tech stack demo"
    gh repo create habit-tracker --public --source . --push

On GitHub, open Settings > Pages and set Source to "GitHub Actions". The first run fails if it started before
that, so re-run it from the Actions tab. After that, every push to `main` is tested and deployed.
