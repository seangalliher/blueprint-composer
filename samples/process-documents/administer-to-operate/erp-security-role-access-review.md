# IT-RB-009 ERP Security Role Access Review Runbook

**Document** IT-RB-009 | **Owner** IT Security Manager | **Version** 2.0 | **Effective** 2026-01-26

## Purpose

Assess a request for an elevated security role in Dynamics 365 Finance and Operations against segregation-of-duties rules before access is granted.

## Scope

Applies to requests for roles that include posting, approval or system administration duties.

## Roles

| Role | Responsibility |
| --- | --- |
| Requester | Asks for the role and gives the business reason. |
| Access Coordinator | Logs the request and prepares the assignment. |
| Compliance Analyst | Evaluates conflicts and least privilege. |
| Business Owner | Approves the access for the business. |
| IT Security Manager | Approves the access for IT. |

## Procedure

Run these steps in order. The example payload after the steps shows what the first step attaches.

1. Access Coordinator logs the role request with the user, the requested role and the business reason as shown in the example payload.
2. Access Coordinator reads the current security roles of the user and the segregation-of-duties rules in Dynamics 365 Finance and Operations.
3. Compliance Analyst evaluates the segregation-of-duties conflicts and checks the request against least privilege.
4. Decision: Confirm whether the request is free of unresolved segregation-of-duties conflicts.
5. Compliance Analyst explains the access scope and the audit impact of the role.
6. Business Owner and IT Security Manager approve the access.
7. Access Coordinator prepares the security role assignment draft in Dynamics 365 Finance and Operations.
8. Access Coordinator denies the request and escalates the conflict to the IT Security Manager when a conflict stays unresolved.

Example payload for step 1:

```json
{
  "user": "E-20417",
  "requestedRole": "Accounts payable manager",
  "reason": "Cover month-end approvals",
  "durationDays": 30
}
```

## Controls

Elevated roles are granted for a fixed period and expire automatically. Nobody approves access for themselves.

## Exceptions

Emergency access follows IT-RB-014 and is reviewed within one working day.

## Records

Keep the request payload, the conflict report and both approvals.

## Related documents

IT-RB-014 Emergency Access. IT-POL-006 Segregation of Duties.
