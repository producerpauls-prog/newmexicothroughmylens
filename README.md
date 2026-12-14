# newmexicothroughmylens
New Mexico Through My Lens photography website and print shop

Print fulfillment uses the validated JPEG originals in `print-assets/`. The Stripe webhook sends Prodigi direct `raw.githubusercontent.com` URLs because Prodigi's downloader does not complete Cloudflare Pages asset downloads.

## Adding photographs

Open `https://newmexicothroughmylens.com/admin-upload` while signed in to the repository owner's GitHub account. The shortcut opens GitHub's protected uploader on `main`, where one or multiple full-resolution JPEGs can be selected from a phone or computer. Repository write permission is required, and the shortcut is not linked from the public storefront.

The filename does not need an ID. GitHub Actions accepts JPEGs uploaded at the repository root or in `incoming-photos/`, validates each file, assigns the next unused `NM-###` ID, preserves the original bytes in `print-assets/`, updates `photos.json`, and removes the incoming copy.

The storefront reads `photos.json` and adds published photographs to the existing collection layout. Its existing Stripe Payment Links pass `NM-###_SIZE` in `client_reference_id`; the signed webhook uses the paid amount as the authoritative size and sends Prodigi the matching direct JPEG URL. No code, webhook, Stripe product, appearance, or price change is needed for each future photograph.

## Automatic print-quality protection

Every upload is measured from the preserved JPEG before it becomes purchasable. `scripts/audit-print-quality.mjs` rebuilds `print-eligibility.json` using a minimum effective resolution of 150 DPI after `fillPrintArea` cropping and a maximum crop loss of 25% for 8×10, 16×20, and 20×30.

The storefront offers only the sizes approved for each photograph. Photographs with no approved size remain visible as gallery work but cannot open checkout. The signed Stripe webhook reads the same manifest and refuses to send an unapproved photograph/size combination to Prodigi, preventing a direct or outdated Payment Link from bypassing the quality check. Original files remain in `print-assets/` so a higher-resolution replacement can be restored later.


## Digital store (staged, disabled by default)
Preview the digital store on the feature branch. Only enable after configuring a private R2 binding DIGITAL_ASSETS with explicitly approved JPEGs under digital/NM-###.jpg, Stripe secret STRIPE_SECRET_KEY, and DIGITAL_ENABLED=true. Do not expose the R2 bucket publicly. Existing originals are public in GitHub; migrate the print workflow and public previews before advertising protected files. Digital sales are personal-use licenses priced at $19 per JPEG, with server-side payment validation and browser-specific download authorization. Do not enable until a test checkout, refund, and download are validated. The print webhook explicitly ignores digital sessions. COMMENTS_ENABLED=true allows guestbook submissions into comments/pending/; review and copy approved JSON objects into comments/approved/ using the R2 dashboard. Configure rate limiting before enabling comments. No figure studies included unless their digital-sale rights are independently verified.
