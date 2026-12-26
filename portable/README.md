# Mandi Khata · Manual Backup

`portable/` is a static build target for the same ledger. It does not use
Figma, Payload, a database, or accounts at build time or at runtime. Keep it
in the repository alongside `src/`: it shares the existing ledger interface,
calculations, and backup parser. Deploy only its generated `dist/` directory.
The existing managed deployment is separate and is not removed by this build.

## Build and publish

From the repository root, with Node.js 24 and pnpm 10:

```sh
pnpm -C portable install --ignore-workspace --frozen-lockfile
pnpm -C portable run build
```

In Cloudflare, open **Workers & Pages → Create → Pages → Upload assets**,
then upload `portable/dist/` as a folder (or ZIP its **contents**, so
`index.html` and `_headers` are at the archive root). Use the resulting
`https://…pages.dev` URL on Android Chrome and iPhone Safari. No domain
purchase, build-time secrets, or server configuration is required.

## Before using real ledgers

1. On both phones, use a dummy purchase and payment to check save, reload,
   backup download, and restore. A stale tab should ask you to reload.
2. Keep your original JSON backups and the original app until you have
   checked counts, balances, and payment history on the new URL.
3. On the main device, open **Backup → Restore from Backup**, select your
   verified JSON file, and review the preview. Matching IDs are skipped; an
   import does not replace existing payments or merge edits to matching entries.

The ledger lives in the current browser at that URL. Clearing site data,
using private browsing, or changing browsers or URLs can make that copy
unavailable. There is no automatic device sync, no account recovery, and no
guaranteed offline launch. Keep private JSON copies outside the browser and
use one device as the working ledger. **Never upload ledger JSON to Cloudflare
or commit it to Git.** Backup and restore take place on the phone, inside the app.
