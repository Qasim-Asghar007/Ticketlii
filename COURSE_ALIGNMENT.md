# Ticketlii and CS325 Software Engineering

## What to demonstrate

Ticketlii implements ticketing for GIK Institute societies. A visitor finds a published event. An attendee sees the society’s payment instructions and submits a receipt. The organizer verifies the transfer and approves or rejects the request. Approval issues one QR ticket, and the server permits one admission. An administrator controls roles, gate assignments, and receipt retention. Show this flow from the [running demo](http://localhost:5173) using the [demo verification report](DEMO_QA.md).

Use the [submitted SRS](../SRS_Ticketlii_final.pdf) as the product baseline. Section 2 covers architecture and interfaces. Section 4 gives the functional requirements. Sections 5 and 6 give the use cases, interactions, data model, and states. Sections 7 to 9 define quality requirements, business rules, and acceptance evidence.

## Lecture topics and implementation evidence

| Lecture material | How it applies |
| --- | --- |
| [Motivation](../Mids%20slides/1%20-%20Motivation.pdf), [Introduction](../Mids%20slides/1.2%20-%20Introduction.pdf), [Introduction to Software Engineering](../Mids%20slides/1.3%20-%20Intro%20to%20Software%20Engineering.pdf) | The project has a defined audience, source code, design models, setup instructions, and repeatable tests. A concrete example of making a domain assumption explicit is Pakistan time. The editor shows PKT, the server compares instants, and bad dates leave saved records intact. |
| [Development phases](../Mids%20slides/3.1%20-%20Chapter%202.pdf), pp. 9–16 | The SRS leads to architectural, interface, component, and database design. Component, system, and customer acceptance testing serve different purposes. |
| [Waterfall and V-model](../Mids%20slides/3.2%20-%20Chapter%202.pdf), [Evolutionary development and prototyping](../Mids%20slides/4.1%20-%20week%204.pdf), [Incremental delivery and Spiral](../Mids%20slides/4.2%20-%20week%204.pdf), [Agile and Scrum](../Mids%20slides/%285_6%29.1%20-%20process%20model%20cont.pdf), [User story example](../Mids%20slides/%285_6%29.3%20-%20user%20story%20example.pdf) | The observed work followed a written specification, delivered working slices, and used a rehearsal to find and fix issues. The verification table links requirements and design to tests in the spirit of the V-model. A Ticketlii user story is “As an attendee, I want to see my booking status so I know whether I have a ticket.” Its acceptance checks are Pending without a QR, Approved with one QR, and Rejected with a reason. Scrum roles, velocity, burn-down charts, and Spiral risk loops describe process. Use actual team records to support claims about those activities. |
| [Requirements](../Mids%20slides/%285_6%29.2%20-%20Requirements.pdf), pp. 13–40 | The user goal of booking a campus ticket becomes system requirements such as validating a receipt and creating a pending request. One admission per ticket is a domain rule. Privacy, robustness, and response time constrain how the software delivers the feature. |
| [Software Engineering Ethics](../Mids%20slides/2%20-%20SE_Ethics.pdf), pp. 5–19 and 25–29 | The app restricts receipts to authorized people, limits what gate staff see, and audits sensitive actions. The demo uses sample data and generated artwork. It identifies itself as an independent student project. The demo report discloses which live checks are still due. |
| [Week 8 UML](../Mids%20slides/week8.pdf), [Post-Mids use-case slides](../Post%20Mids%20slides/use_case_diagram.pdf), [Fully dressed use cases](../Post%20Mids%20slides/fully%20dressed%20usecases%20example.pdf), [ATM UML](../Post%20Mids%20slides/UML-ATM.pdf) | Use cases define actor goals and system scope. The class and state models define relationships and valid changes. The booking use case and CRUD check below connect these models to actual operations. |
| [DFD notation](../Post%20Mids%20slides/DFD%20%281%29.pdf), [DFD examples](../Post%20Mids%20slides/DFD%20Examples%20%282%29.pdf), [Sequence diagrams](../Post%20Mids%20slides/sequence-diagram%20%281%29.pdf), [Sequence example](../Post%20Mids%20slides/Sequence%20diagram%20example.pdf) | The [implementation diagrams](IMPLEMENTATION_MODELS.md) expand the submitted context diagram into processes, stores, and flows. The gate sequence shows lifelines, activation, guarded alternatives, and retry. |
| [Mids elicitation slides](../Mids%20slides/7%20-%20requirements%20gathering%20techniques%20%281%29.pdf) and [Post-Mids elicitation slides](../Post%20Mids%20slides/requirements%20gathering%20techniques%20%281%29.pdf) | Elicitation explains how to obtain requirements. The submitted scope and SRS provide the baseline for this implementation review. The Mids PowerPoint covers the same modeling topics as the use-case slides. The ZIP contains copies of 14 slide PDFs. |

## Four design outputs

| Design activity from Chapter 2 | Ticketlii evidence |
| --- | --- |
| Architectural design | A three-tier client-server design. The React browser handles presentation, Express applies roles and business rules, and PostgreSQL stores state. The demo uses embedded PostgreSQL. The pilot connects to a configured PostgreSQL server behind an HTTPS reverse proxy. See [API composition](server/index.js), [database adapter](server/database.js), and [pilot setup](README.md). |
| Interface design | GET /api/events returns public catalogue data. An attendee gets payment instructions from GET /api/events/:id/booking-form and posts multipart evidence to POST /api/events/:id/bookings. An organizer posts a review decision to /api/organizer/bookings/:id/review. Gate staff post a signed credential and attempt ID to /api/gate/events/:id/scan. The API returns a result or an actionable error. See the [browser API client](client/shared.jsx) and [booking routes](server/bookings.js). |
| Component design | Separate modules implement [authentication](server/auth.js), [event management](server/events.js), [booking and review](server/bookings.js), and [gate and administration](server/staff.js). The browser handles the interaction and displays results. The server makes the final decision on protected actions. |
| Database design | The [versioned migration](db/001_initial.sql) defines primary and foreign keys, valid states, one ticket per booking, and uniqueness of approved references per receiving account. An organizer can own many events, and an event can receive many bookings. Receipt bytes are in a restricted PostgreSQL table behind an authorization-checked route. |

The submitted deployment and sequence figures show separate private receipt storage and a Google sign-in popup. The implementation uses private database storage and a Google OAuth redirect. The browser, API, and data tiers retain the same responsibilities.

## UML and a fully dressed use case

In SRS Figures 5–14, the use-case diagram identifies actor goals, the interaction diagrams show messages between objects, the activity diagrams show workflow decisions, the class diagram relates domain entities, and the state diagrams constrain their lifecycles. A **Booking** progresses from Pending to Approved or Rejected. A **Ticket** starts Active on approval and moves to Used at admission or Cancelled if the organizer cancels the event. A refused review or scan leaves the existing state intact.

When explaining a use-case diagram, keep actors outside the system boundary. An association represents participation. Include represents required reused behavior, extend adds optional behavior at an extension point, and generalization represents a specialization. In Ticketlii, an authenticated session is a precondition for protected work. Filtering and CSV export are optional actions around browsing and reporting.

### UC-03 Submit a ticket booking

| Field | Project-specific description |
| --- | --- |
| Scope and level | Ticketlii web application, user goal. |
| Primary actor | Signed-in attendee. |
| Stakeholders and interests | The attendee wants the correct price and a private receipt. The organizer wants accurate transfer details and a decision record. Gate staff want valid admission credentials. |
| Preconditions | The attendee has an active session. The event is published, its booking window is open, and capacity is available when the form opens. |
| Success guarantee | One pending request and its restricted receipt commit together with the amount and receiving account. The attendee can track the request in My Bookings. |
| Special requirements | HTTPS for the pilot, authorized receipt access, PDF/JPEG/PNG up to 5 MB, Pakistan-time deadline, and a safe retry. |

1. The attendee opens the booking form from the event detail.
2. The system displays the price, receiving account and payment contact.
3. The attendee makes the society transfer separately and submits a reference with a receipt.
4. The server checks the session, signed form, current payment terms, deadline, and file type and size.
5. The database commits the booking and receipt together. The browser displays “Pending review. This is not a ticket.”

Extensions include closed bookings, invalid evidence, and payment terms changed after opening the form. Each produces an actionable error without creating a request. If availability reaches zero after the form opens, an otherwise valid request is stored as Pending with a sold-out warning. If a successful submission is retried, Ticketlii returns the existing request.

### CRUD analysis

| Record | Create | Read or report | Update | Delete or retention |
| --- | --- | --- | --- | --- |
| User and session | Verified sign-in creates a user if needed and starts a session | Own session and admin user search | Admin changes roles and assignments | Sign-out ends a session. User deletion has no portal use case. |
| Event | Organizer saves a draft | Public listings and own organizer dashboard | Organizer edits, publishes, or cancels | Cancellation preserves the record for bookings and audits. |
| Booking and receipt | Attendee submits a request and receipt | Own history and authorized receipt access | Organizer records a decision | Administrator removes receipt bytes. Reporting and audit records remain available. |
| Ticket | Booking approval issues one ticket | Attendee sees the QR. Gate staff see the scan outcome. | Admission consumes it or cancellation revokes it | The record supports admission history and duplicate-entry checks. |
| Audit entry | A sensitive action records actor, time and outcome | Administrator filters the log | App actions append entries | Backup and retention are operational responsibilities. |

## Requirements traceability and verification

| SRS requirement group | Implementation | Evidence |
| --- | --- | --- |
| F1 · FR-1.1–1.5 | Verified Google identity, attendee sign-in, session and logout in [authentication](server/auth.js). | Demo sign-in, protected redirect, logout, Google redirect and mismatched callback state are tested. Completing sign-in and provisioning from a live verified Google identity require configured credentials. |
| F2 · FR-2.1–2.7 | Role checks, event ownership, and gate assignments in [API helpers](server/http.js), [events](server/events.js), and [staff](server/staff.js). | Browser role assignment and removal. Direct access checks exercise restrictions for other attendees, organizers, and gate users. |
| F3 · FR-3.1–3.7 | Draft, edit, publish, cancel, and revoke active tickets in [events](server/events.js). | Browser verifies creation, editing, publication, visibility, cancellation and ticket state. API rejects past dates and cross-owner edits. |
| F4 · FR-4.1–4.6 | Availability and approval transaction in [events](server/events.js) and [bookings](server/bookings.js). | Last-slot race, invalid capacity, rejected capacity decrease, sold-out form rejection and existing-form behavior. |
| F5 · FR-5.1–5.5 | Public catalogue and detail views in [discovery](client/discovery.jsx) and [events](server/events.js). | Anonymous browsing, hidden drafts, detail fields, booking actions, published poster access and cancelled labels. |
| F6 · FR-6.1–6.11 | Form, private upload, atomic request creation, and payment-term snapshots in [bookings](server/bookings.js). | Valid and invalid files, exactly 5 MB, expired and stale forms, successful retry, amount and account history, pending status, private access and sold-out warning. |
| F7 · FR-7.1–7.10 | Queue, evidence, decision and audit in [bookings](server/bookings.js). | Confirmation before issuing, duplicate reference and last-slot checks, approval, written rejection, attendee reason/contact and audit. The query orders the queue by request creation time. |
| F8 · FR-8.1–8.5 | One private, signed QR per approved booking in [bookings](server/bookings.js) and [migration](db/001_initial.sql). | Pending and rejected requests yield no ticket. The QR is owner-only, modified credentials fail, and ticket cards show event, holder and state. |
| F9 · FR-9.1–9.3 and 9.5–9.13 | Camera decoding in [gate UI](client/gate.jsx) and server validation in [staff](server/staff.js). The submitted FR-9.4 label has no requirement text. | Wrong event, unassigned staff, invalid signature, used and cancelled QR, five simultaneous scans, and retries before the server receives the scan and after it commits. A simulated video feed exercises browser camera decoding. |
| F10 · FR-10.1–10.4 | Event counts, amounts and admissions in [events](server/events.js). | Browser and API compare review and admission totals and check that receipt removal preserves them. |
| F11 · FR-11.1–11.4 and F12 · FR-12.1–12.4 | Combined title or venue, society, and date filters in [discovery](client/discovery.jsx). Organizer-only export in [events](server/events.js). | Browser exercises filters, reset, and CSV parity. The export contains aggregates and omits receipt data. |
| F13 · FR-13.1–13.9 | Authorized receipt route, privacy notice, audit and receipt removal in [bookings](server/bookings.js), [attendee UI](client/attendee.jsx), and [staff](server/staff.js). | Incorrect and oversized receipts, access checks, filtered audit, single and bulk removal, preserved totals and privacy notice. The retention view reports elapsed days for past events with stored receipts. |

### Non-functional requirements and trade-offs

| Quality attribute | Ticketlii application |
| --- | --- |
| Performance and efficiency | The SRS target is at least 95 of 100 requests within three seconds with 500 stored tickets and five clients. The [load test](test/demo-edges.test.js) reports local API round-trip latency. Indexed lookups, row locks, and an upload limit bound common work. Hosted latency and resource use need measurements in the pilot environment. |
| Reliability and integrity | Approval checks capacity while holding the event lock. Ticket consumption and admission audit commit together. Database constraints enforce one ticket and the approved-reference rule. Signed forms prevent a receipt from being recorded against silently changed payment details. |
| Robustness and availability | Invalid dates and files return actionable errors. The scanner retains an unresolved attempt and allows a check after reconnecting. Admission depends on an available server so scanners share the latest ticket state. A numerical uptime or recovery claim needs operating evidence. |
| Usability and portability | Labeled controls, visible states, keyboard focus, English, PKR and PKT, and layouts that reflow at 320 CSS pixels. Tested in Chrome, with an Edge catalogue check and virtual camera decoding. Physical Android and the five-student acceptance session remain open. |
| Interoperability | Google OAuth exchanges identity data. Organizer records export as CSV. The browser calls the API using HTTP interfaces and documented multipart fields. The society processes transfers in its own bank or wallet. |
| Maintainability and flexibility | Cohesive route modules, shared validation, a dependency lockfile, versioned SQL migrations, environment configuration, and repeatable component and system tests. An organizer schedule rule can be checked independently and exercised through the actual screen. |
| Security, ethics, privacy and delivery | Roles, event ownership, signed tickets, restricted receipts, and actor/time audit entries. Demo identities and data are illustrative. Administrators operate receipt retention. The team manages backups and organizer permission before using live evidence. |

**Component verification** uses [isolated tests](test/components.test.js) for schedule rules, field and file acceptance, and signed credentials. **System verification** uses the [booking tests](test/booking-flow.test.js), [edge and load tests](test/demo-edges.test.js), and [browser rehearsal](qa/browser-checks.mjs). **Acceptance validation** means a society organizer and intended users agree that the workflow fits their event. A hosted pilot, independent backup restore, and formal student usability session still need live checks.

## Questions to rehearse

| Question | Answer you can demonstrate |
| --- | --- |
| Which process model best describes the work? | The core rules started with a defined SRS. Features were added in working increments, and rehearsal feedback led to refinements such as field-level date errors. Test cases are traced back to the specification. These are incremental development and verification practices the team can show. |
| How did a requirement become working software? | Pick FR-4.3. The organizer presses Approve. The API locks the event, checks capacity against approved bookings, and records the approval and ticket together. The test sends two competing approvals for one spot and observes one success. |
| Which diagram answers which question? | A use case identifies actors and goals. A DFD shows what data moves and which stores it reaches. A sequence diagram shows the time order of messages. A class diagram shows relationships and multiplicities. Activity and state diagrams show choices in a workflow and legal changes in an object’s state. |
| What if an organizer sets the event to yesterday? | The form identifies the date error and retains the typed values. The API also rejects the request. The saved event stays intact. This demonstrates a domain rule and robustness. |
| What is the trade-off with the gate scanner? | Admission depends on a live server so two phones cannot consume the same ticket. After a connection problem, the scanner pauses and keeps its attempt ID. A retry returns the recorded outcome when the admission already succeeded. |
| How do you protect receipts? | The server checks both the role and the relationship to the booking before releasing the file. The uploader, responsible organizer, and administrator can view it. Receipt deletion removes the file while preserving records required for totals and audit. |
| What is your verification and validation evidence? | The component, API, and browser tests verify the rules, including the failure paths. The local demo rehearses the expected workflow. The society’s decision and a session with intended users provide acceptance validation. |
