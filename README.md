# Ticketlii

Ticketlii is a student project for events run by GIK Institute societies. Its React client uses an Express API and PostgreSQL. The event catalogue is public. An attendee signs in to submit a receipt, the society organizer verifies the transfer, and an assigned gate volunteer scans the resulting QR ticket.

## Run the campus demo

Install Node.js 22.13 or newer and run these commands from this directory.

```sh
npm ci
npm run dev
```

Open [Ticketlii](http://localhost:5173). Use **Sign in** to choose an attendee, organizer, gate staff or administrator demo account. Demo data uses a local embedded PostgreSQL database in `.data/demo-pg`. All listings, photos, accounts and payment information shown in the demo are illustrative. For a fresh demo, start with a new `DATA_DIR`.

`npm run build` compiles the production frontend. `npm test` runs the local API checks. `npm run test:browser` rehearses the demo in Chrome and checks the catalogue in Edge on Windows. See the [demo verification report](DEMO_QA.md) for the tested cases and presentation sequence.

For the CS325 review, use the [course alignment and SRS trace](COURSE_ALIGNMENT.md) and the [DFD and sequence diagrams](IMPLEMENTATION_MODELS.md).

The demo artwork in [public/images](public/images) was created with built-in ImageGen. The prompt requested a borderless four-photo contact sheet of Pakistani university students at a blue-hour campus festival, a student band playing under violet lights, a robotics build session and a sunset outdoor film screening. It requested candid editorial photography with no text, signage or logos.

## Try one booking

1. Open a demo event and choose **Book ticket**. Sign in as **Attendee**, enter a unique reference and attach a sample PDF, JPEG or PNG, up to 5 MB. The booking form links to a downloadable demo receipt.
2. Use the name menu to **Switch demo account**. Choose **Organizer**, open the same event’s **Review payments**, and open the receipt. Confirm the demo payment check, then approve it. In a live event, compare the payment reference, amount and receiving account against the society’s account statement before doing this.
3. Switch back to **Attendee** and open **My tickets**. Show the QR code to the scanner, or save its image for the demo image picker.
4. Switch to **Gate staff** and select the same event. Choose **Start camera** to scan using a camera, or **Scan QR image** for a saved demo ticket. Scanning the same QR again as a new attempt is rejected.
5. Switch to **Administrator** to inspect the audit log, modify user roles, assign gate staff to events and administer receipt retention.

## Configure a pilot

Create a PostgreSQL database and copy `.env.example` to `.env`. Set `DEMO_MODE=false`, `DATABASE_URL`, `PUBLIC_ORIGIN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `TICKET_SIGNING_KEY`. Use a stable random signing key kept outside source control. A new key invalidates previously signed credentials.

Use a Google OAuth web application client. Register `<PUBLIC_ORIGIN>/api/auth/google/callback` as an authorized redirect URI. Every new Google user is an attendee. After the designated administrator signs in, run:

```sh
npm run admin -- administrator@example.com
```

Start the pilot with `npm run build` followed by `npm start`. Route the public HTTPS origin to the Express server using a TLS reverse proxy. Demo sign-in is available only in the explicitly local demo configuration. Production uses verified Google identities. The app applies versioned SQL migrations at startup.

## Operating the pilot

- **Organizer.** Enter the society and campus venue, create a draft and publish when ready. For unpaid, duplicate, cancelled or full-event requests that cannot be fulfilled, reject with an explanation. Direct the attendee to the society’s payment contact for refunds and disputes. Event cancellation invalidates active tickets. The records page and CSV show the same database totals.
- **Gate staff.** Select the assigned event and grant camera permission on a phone connected to the HTTPS site. Admit the holder only when the screen shows **Accepted**. If Ticketlii shows **No result. Pause entry**, stop entry and use **Check last scan** once the connection returns. This retries the original attempt.
- **Administrator.** Assign roles and gate events before opening. In **Receipt retention**, remove stored receipts within 30 days after an event. Remove the corresponding sensitive backups according to the team's retention schedule. Confirm organizer consent before using real receipts or running live admissions.

Receipt files are stored in the private database behind an authorization-checked route. That keeps database backups self-contained. Handle backups as restricted data and keep the signing key separately.

To verify recovery before a pilot, dump the pilot database, restore to a separate empty test database, configure a test instance with the restored connection, and confirm the event, receipt and admission records. These examples use the PostgreSQL client utilities with connection strings provided by the operator:

```sh
pg_dump --format=custom --file=ticketlii.backup "$DATABASE_URL"
pg_restore --exit-on-error --dbname="$RESTORE_DATABASE_URL" ticketlii.backup
```
