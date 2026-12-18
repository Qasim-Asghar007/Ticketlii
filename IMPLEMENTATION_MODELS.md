# Ticketlii implementation models

[Course alignment and requirements trace](COURSE_ALIGNMENT.md) · [Demo verification](DEMO_QA.md)

The Post-Mids DFD notation slides call the context diagram **Level 0**, the process overview **Level 1**, and a process decomposition **Level 2**. The examples use “context level” on the single-process drawing. Here, process and data-store identifiers follow the notation slides. Data-flow labels name the information, and numbered process labels name the transformation.

## Level 0 context

The submitted SRS Figure 1 is the context baseline. Visitor and Attendee share the browsing interface. Booking and ticket history require an attendee session. The society’s transfer occurs in its bank or wallet. Ticketlii receives the receipt and the organizer’s decision.

```mermaid
flowchart LR
  A[Visitor or attendee] <-->|Catalogue requests, receipts, booking and ticket details| S([0 Ticketlii])
  O[Society organizer] <-->|Event updates, evidence, review decisions and reports| S
  G[Gate staff] <-->|Assigned events, credentials, attempt IDs and decisions| S
  M[Administrator] <-->|Roles, gate assignments, retention and audit data| S
  I[Google Identity] <-->|Authorization code exchange and identity token| S
```

All signed-in roles also exchange sign-in and session data with Ticketlii.

## Level 1 process overview

The cylindrical symbols show logical data stores within PostgreSQL. Repeated store IDs identify the same store, and repeated actor names identify the same role. Two-headed lines group related input and output or read and write flows.

```mermaid
flowchart TB
  subgraph access [Account and access flows]
    direction LR
    U1[Users] <-->|Sign-in and session data| P1([1 Authenticate and manage access])
    M1[Administrator] <-->|Roles and assignments| P1
    P1 <-->|Authorization code and identity token| I1[Google Identity]
    P1 <-->|Identity and access records| D11[(D1 Users, sessions and assignments)]
    P1 -->|Access change entries| D61[(D6 Audit records)]
  end
  subgraph catalogue [Event catalogue flows]
    direction LR
    A2[Visitor or attendee] <-->|Queries and listings| P2([2 Maintain and show events])
    O2[Society organizer] <-->|Event details and publication status| P2
    P2 <-->|Event records| D22[(D2 Events)]
    P2 -->|Cancelled ticket states| D52[(D5 Tickets and admissions)]
    P2 -->|Event change entries| D62[(D6 Audit records)]
  end
  subgraph booking [Booking and ticket flows]
    direction LR
    A3[Attendee] <-->|Evidence, booking status and QR ticket| P3([3 Handle bookings and tickets])
    O3[Society organizer] <-->|Receipt evidence and decisions| P3
    D23[(D2 Events)] -->|Event rules and capacity| P3
    P3 <-->|Pending and reviewed bookings| D33[(D3 Bookings)]
    P3 <-->|Receipt files| D43[(D4 Private receipts)]
    P3 <-->|Ticket records| D53[(D5 Tickets and admissions)]
    P3 -->|Review entries| D63[(D6 Audit records)]
  end
  subgraph entry [Gate entry flows]
    direction LR
    G4[Gate staff] <-->|Assigned event, credential, attempt ID and result| P4([4 Validate gate entry])
    D14[(D1 Users, sessions and assignments)] -->|Gate assignments| P4
    D24[(D2 Events)] -->|Event status| P4
    P4 <-->|Ticket and admission records| D54[(D5 Tickets and admissions)]
    P4 -->|Admission entries| D64[(D6 Audit records)]
  end
  subgraph records [Reporting and retention flows]
    direction LR
    M5[Administrator] <-->|Receipt removals and audit results| P5([5 Report activity and retain receipts])
    O5[Society organizer] <-->|Report queries and summaries| P5
    D25[(D2 Events)] -->|Event age and status| P5
    D35[(D3 Bookings)] -->|Counts and amounts| P5
    D55[(D5 Tickets and admissions)] -->|Admission records| P5
    P5 <-->|Receipt retention data| D45[(D4 Private receipts)]
    P5 <-->|Audit results and removal entries| D65[(D6 Audit records)]
  end
  access ~~~ catalogue ~~~ booking ~~~ entry ~~~ records
```

The sign-in and sign-out flows for each role route to process 1. All protected processes use the user’s session and applicable event authorization checks in the API. The shared store IDs connect the process views.

## Level 2 expansion of process 3

An attendee exchanges payment instructions and evidence for a request status. The organizer reads evidence and records a review decision. Approval may issue a ticket. A receipt can remain Pending while the organizer checks the payment.

```mermaid
flowchart LR
  A[Attendee]
  O[Organizer]
  P31([3.1 Prepare booking form])
  P32([3.2 Record pending request])
  P33([3.3 Supply review evidence])
  P34([3.4 Record decision and issue ticket])
  P35([3.5 Show booking and ticket])
  D2[(D2 Events)]
  D3[(D3 Bookings)]
  D4[(D4 Private receipts)]
  D5[(D5 Tickets)]
  D6[(D6 Audit records)]
  A <-->|Form request and payment terms| P31
  D2 -->|Event, account and deadline| P31
  D3 -->|Approved count| P31
  A <-->|Receipt submission and pending acknowledgement| P32
  D2 -->|Current terms and deadline| P32
  P32 <-->|Existing request and pending record| D3
  P32 -->|Receipt file| D4
  O <-->|Queue request and evidence| P33
  D3 -->|Pending bookings| P33
  D4 -->|Authorized receipt files| P33
  O <-->|Verified decision or rejection reason and outcome| P34
  D2 -->|Capacity and event status| P34
  P34 <-->|Review eligibility and result| D3
  P34 -->|Active ticket on approval| D5
  P34 -->|Reviewer, decision and time| D6
  A <-->|Status request, booking outcome and QR ticket| P35
  D3 -->|Own booking records| P35
  D5 -->|Own ticket records| P35
```

These subprocesses are implemented in the [booking and review routes](server/bookings.js). The original payment terms are checked at submission, and approval rechecks capacity under the event lock.

## Sequence diagram for UC-07 Scan Ticket

The page provides the boundary, the Express handler controls the workflow, and PostgreSQL holds the data. The vertical direction shows time. The scanner reuses an attempt ID for an unresolved scan.

```mermaid
sequenceDiagram
    actor Gate as Gate volunteer
    participant UI as scanner:GateScanner
    participant API as endpoint:Express gate handler
    participant DB as data:PostgreSQL
    Gate->>UI: Select assigned event and scan the QR
    loop Initial scan or Check last scan with the retained attempt ID
        UI->>API: POST event ID, signed credential and attempt ID
        alt Request reaches server
            activate API
            API->>DB: Read assignment, event and matching ticket
            DB-->>API: Assignment, status and prior attempt
            alt Same successful attempt by this volunteer
                API-->>UI: Accepted from the existing admission
            else Eligible active ticket
                API->>DB: Mark Used and record admission in one transaction
                DB-->>API: Commit
                API-->>UI: Accepted
            else Bad signature, wrong event, Used or Cancelled
                API-->>UI: Refused with reason
            end
            deactivate API
        else Request fails before server receipt
            Note over UI,API: No admission recorded
        end
        opt Browser receives no definitive result
            UI-->>Gate: No result. Pause entry
            Gate->>UI: Check last scan after reconnecting
        end
    end
```

The [gate UI](client/gate.jsx) retains unresolved attempts. The [gate handler](server/staff.js) validates assignment and signatures, records admission, and handles replay of the successful attempt. The [browser test](qa/browser-checks.mjs) exercises failure before server delivery and loss of the response after the database commits.
