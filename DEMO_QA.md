# Ticketlii demo verification

The rehearsal used the built site in Chrome with separate browser sessions for each role. It used synthetic event, account, payment and ticket data in a temporary database. Edge was used for a separate mobile-width catalogue check.

The build, three component tests, five API test groups and both browser test groups passed. Axe reported zero violations on the 17 audited screen states.

## What was exercised

| Actor or scenario | Checks |
| --- | --- |
| Visitor | Search by title or venue, combine society and date filters, reset filters, view published events, open the privacy notice and return to the booking form after sign-in. Draft details and posters stay private. |
| Organizer | Create and edit a draft, publish it, review submitted receipts, approve and reject requests, move through the queue, view totals and download a matching CSV. The site rejects past event dates, past booking deadlines, deadlines after the start, missing posters, invalid prices or capacity, and decreases below the approved count. Cancelling revokes unused tickets. |
| Attendee | Download the sample receipt, upload PNG or JPEG in the browser, see a pending request, see a rejection reason and payment contact, and receive a private QR ticket only after approval. API checks covered a PDF at exactly 5 MB, an oversized file, a file with an incorrect format, an expired form, a repeat submission and stale payment instructions after an organizer edit. |
| Ticket limits | Concurrent approvals for the last ticket result in one approval. An already-open booking form can record a pending request with a sold-out warning. A duplicate approved payment reference for the same receiving account is refused. |
| Gate staff | Select an assigned event, open the camera with a simulated video feed, scan an image, and see readable accepted and rejected decisions. Checks covered an unreadable image, an image without a QR, a wrong-event QR, a modified credential, an already-used ticket and a cancelled ticket. Five simultaneous scans of one ticket yield one admission. |
| Interrupted scan | The first scan failed before reaching the server. A retry recorded admission, but the browser lost that response. The gate showed “No result. Pause entry.” Reloading and checking the last scan reused the original attempt ID and recovered the original decision. Records and audit log still showed one admission. |
| Administrator | Find accounts, change roles, assign and remove gate access, filter audit entries, and remove individual or all receipts for a cancelled event. Receipt removal preserves booking and admission totals. Direct endpoint checks covered another attendee, another organizer and gate staff attempting to read private receipts. |
| Authentication | Demo accounts sign in, sign out and encounter the appropriate role restrictions. Local OAuth checks verified the Google redirect, scopes, return route, state rejection and disabled demo sign-in when Google mode is configured. |
| Local throughput | With 500 stored tickets, five authenticated clients sent 100 distinct validations. All 100 were accepted. The local API run measured 67 ms at the 95th percentile and 251 ms maximum. This measures request and response time on the test machine. |

## Usability and accessibility

- **Visible status and error recovery.** The walkthrough checked loading, pending, success, rejected, sold-out, cancelled and unresolved-scan states. Date errors name the field and return focus to it. Saving, publishing, approving and changing access show feedback. Booking errors preserve the entered reference.
- **Error prevention and user control.** Unsaved edits block draft publication. Approval requires a confirmation that the payment was found. Event cancellation, receipt removal and role changes that discard gate assignments ask for confirmation. The gate pauses after an unresolved scan and gives staff a recovery action.
- **Clear language and recognition.** The site uses PKR and Pakistan time, names the society and venue, and shows the booking reference and next step where users need them. The demo receipt link sits in the booking form. Status labels give the decision in text.
- **Keyboard and mobile behavior.** The walkthrough used the skip link, moved focus to Explore, dismissed popovers with Escape, checked focus return and checked reflow at 320 CSS pixels. The automated checker evaluated the exercised screens against its applicable WCAG 2.2 A/AA rules. These checks reference [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/) and [Nielsen’s usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/).

Remaining live-pilot checks are completing Google sign-in with real credentials, connecting the hosted PostgreSQL instance over the deployment configuration, and scanning with a physical Android camera. The rehearsal and automated accessibility checks provide evidence for the demo. A formal usability study and a manual screen-reader review are separate assessments.

## Quick demo sequence

1. Open [the local demo](http://localhost:5173), choose **Battle of the Bands**, and start a booking. Sign in as **Attendee**, download the sample receipt from the form, enter a unique reference and upload it. Show the pending status.
2. Switch to **Organizer**. Open the event editor, set the event time to yesterday and save to show the validation. Go back to the dashboard, open **Review payments**, compare the sample details, check the payment confirmation and approve.
3. Switch back to **Attendee** and open **My tickets**. Save the QR image from the ticket.
4. Switch to **Gate staff**, select **Battle of the Bands**, and use **Scan QR image**. Scan that image again to show the already-used decision.
5. Switch to **Administrator**, open **Audit log** and filter for **Admission recorded**. The organizer can also show the admission total and CSV.

## Rerun the checks

```sh
npm test
npm run test:browser
```

The browser script builds the site and uses installed Chrome on this machine. It also uses installed Edge on Windows for the catalogue smoke check. The tests use temporary databases and leave the main demo records available for the presentation.
