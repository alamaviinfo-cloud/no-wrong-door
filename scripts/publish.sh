#!/bin/sh
# Builds the public sites and publishes them to Cloudflare Pages. Needs `wrangler login`.
set -e
cd "$(dirname "$0")/.."
if [ -e neighbourhood/inboxes.public.json ]; then
  echo "neighbourhood/inboxes.public.json exists: requests would reach a real system. Stopped."
  exit 1
fi
node scripts/build.mjs public
wrangler pages deploy dist/public/lantern-house --project-name nwd-lantern-house --branch main --commit-dirty=true
wrangler pages deploy dist/public/rivergate-food-bank --project-name nwd-rivergate --branch main --commit-dirty=true
wrangler pages deploy dist/public/millbrook-warm-homes --project-name nwd-millbrook --branch main --commit-dirty=true
