# Digital storefront launch checklist

Draft branch: digital-download-shop. Public print prices and the existing Prodigi flow are unchanged.

## Pricing
- $25 USD for one edited high-resolution JPEG, non-exclusive personal display and home printing.
- Commercial use by individual quote; only license photos for uses covered by the relevant releases.
- No copyright transfer, physical shipment, or RAW file.

## Before accepting payments
1. The current public repository and gallery expose the same high-resolution JPEGs. Do not claim that these copies are exclusive or protected. Create low-resolution preview derivatives, remove originals from public serving, and migrate to private storage. Previously cached or cloned copies cannot be made private retroactively. Keep Prodigi working by replacing public GitHub source URLs with appropriately scoped expiring access and verify a print order before switching. Do not delete or rewrite the current repository without a verified backup and migration.
2. Create a private Cloudflare R2 bucket with no public access. Bind it to the Pages production and preview environments as DIGITAL_DOWNLOADS. Put only reviewed, rights-cleared edited JPEGs in approved/NM-###.jpg. Do not include the figure-study catalog unless specifically reviewed and authorized for digital distribution.
3. Set DIGITAL_STRIPE_SECRET_KEY as a server-only secret with checkout-session read/write access and required payment-intent/charge read access. Use test mode initially. Keep DIGITAL_SALES_ENABLED unset until steps 1–2 are complete and end-to-end test checkout succeeds.
4. Ensure digital sales do not create Prodigi orders: these sessions carry purpose metadata and intentionally omit print reference and shipping details. The draft webhook now explicitly skips the digital purpose; verify this in the deployment test before going live.
5. Configure digital receipts/recovery (the confirmation provides immediate download and same-tab recovery; emailed recovery still needs configuration), refunds, applicable tax treatment, and support. Verify payment recovery after an abandoned confirmation page.
6. Test valid checkout and download, unpaid and refunded transactions, tampered IDs, unpublished images, mobile layout, and the existing print flow. Never perform a real charge just for testing. Enable live sales only after storage, checkout, and delivery are verified.
7. Link /digital-downloads.html in the main menu when ready. Set the success/cancel origin in the API appropriately for the test environment before testing redirect flow.

Initial local checks passed: frontend script parsing, disabled checkout, missing bucket, wrong-origin rejection, and filtering the private catalog. No payment or actual file delivery has been tested.
