# Technical Debt Management Strategy

This document describes Team 4’s approach to technical debt (TD) in the Mountain Hut project. It covers [code quality checks during each sprint](#1-code-quality-checks-within-the-sprint-activities), [how technical debt is repaid](#2-technical-debt-repayment), and [how decisions on individual issues are made and documented](#3-technical-debt-decisions).

## Table of contents

- [1. Code quality checks within the sprint activities](#1-code-quality-checks-within-the-sprint-activities)
  - [1.1 Analysis scope](#11-analysis-scope)
  - [1.2 Automatic analysis on every Pull Request and on `main`](#12-automatic-analysis-on-every-pull-request-and-on-main)
    - [Workflow execution and coverage](#workflow-execution-and-coverage)
    - [Workflow security](#workflow-security)
    - [Local checks before opening a pull request](#local-checks-before-opening-a-pull-request)
    - [Pull request checks](#pull-request-checks)
    - [SonarQube Cloud findings](#sonarqube-cloud-findings)
    - [Manual code review](#manual-code-review)
  - [1.3 Quality gate](#13-quality-gate)
  - [1.4 Pull Request workflow](#14-pull-request-workflow)
  - [1.5 Definition of Done and Sprint 3 additions](#15-definition-of-done-and-sprint-3-additions)
- [2. Technical debt repayment](#2-technical-debt-repayment)
  - [2.1 Identification](#21-identification)
  - [2.2 Estimation](#22-estimation)
  - [2.3 Prioritization](#23-prioritization)
  - [2.4 When the debt is paid back](#24-when-the-debt-is-paid-back)
  - [2.5 Who pays it back (internal organization)](#25-who-pays-it-back-internal-organization)
  - [2.6 How it is tracked](#26-how-it-is-tracked)
- [3. Technical Debt decisions](#3-technical-debt-decisions)
  - [Fixed](#fixed)
  - [Accepted](#accepted)
  - [False positive](#false-positive)
  - [Reviewing and documenting decisions](#reviewing-and-documenting-decisions)

## 1. Code quality checks within the sprint activities

SonarQube Cloud is used to identify potential technical debt. Static
analysis results are available on the [Mountain Hut SonarQube Cloud dashboard](https://sonarcloud.io/project/overview?id=SE2-26-Team4_mountain-hut).

### 1.1 Analysis scope

The repository is analyzed according to the scope defined in
`sonar-project.properties`. The main application code is located in
`client/src` (React frontend) and `server` (Express backend).

- **Analysis exclusions:** `node_modules`, `coverage`, and `dist`
  directories, SQL files, and the contents of `client/public`,
  `server/assets`, and `retrospective`.
- **Coverage reports:** SonarQube Cloud imports
  `client/coverage/lcov.info` and `server/coverage/lcov.info`.
- **Coverage exclusions:** `server/index.js`, `server/vitest.config.js`,
  `client/vitest.config.js`, and the contents of `server/tests` and
  `client/tests`.

### 1.2 Automatic analysis on every Pull Request and on `main`

#### Workflow execution and coverage

The GitHub Actions workflow `.github/workflows/sonarcloud.yml` runs on every Pull Request (when it is opened, updated or reopened) and on every push to `main`. Its single job:

1. Installs the server and client dependencies.
2. Runs the client tests with coverage (`npm --prefix client run test:coverage`).
3. Runs the server unit and integration tests with coverage (`npm --prefix server run test:coverage`).
4. Runs the SonarQube Cloud scan, which imports the LCOV reports configured in `sonar-project.properties`.

Both Vitest configurations write the coverage report with paths relative to the repository root, so SonarQube Cloud can match each report to the right source files.

The initial configuration, added on 27 November during Sprint 3, imported only the backend report. Frontend coverage reporting was added on 1–2 December, allowing SonarQube Cloud to measure coverage for both the frontend and the backend.

#### Workflow security

The workflow has read-only access to the repository. It uses a specific
commit of the SonarQube Cloud scan action. Dependencies are installed
with `npm ci --ignore-scripts`, which skips their installation scripts.
The workflow then rebuilds `sqlite3` because it needs a native binary.
The scan uses the `SONAR_TOKEN` GitHub Actions secret.

#### Local checks before opening a pull request

Before opening a pull request, the author runs both `test:coverage` commands locally.

#### Pull request checks

GitHub Actions runs the **Tests, coverage and analysis** job, which fails
if any test fails. SonarQube Cloud reports the quality gate result on the
pull request as **SonarCloud Code Analysis**, which fails if the quality
gate conditions are not met. The SonarQube Cloud bot also posts a summary
of new issues, accepted issues, security hotspots, coverage, and
duplication on new code, so the reviewer can see the results in GitHub.

#### SonarQube Cloud findings

SonarQube Cloud reports four types of issues:

| Type             | Quality         | What it means in our code                                                                       |
| ---------------- | --------------- | ----------------------------------------------------------------------------------------------- |
| Code smell       | Maintainability | Code that is hard to change: complex functions, duplicated logic, components with too many jobs |
| Bug              | Reliability     | Code that can behave incorrectly, e.g. an unhandled error path in a route or a hook             |
| Vulnerability    | Security        | Code that can be exploited, e.g. unsafe SQL or unsafe HTML rendering                            |
| Security hotspot | Security        | Security-sensitive code that a person must review, e.g. credentials, cookies, CORS settings     |

#### Manual code review

SonarQube Cloud measures code duplication and cognitive complexity. Reviewers use the analysis results alongside their own checks for design smells discussed in the course, including **significant duplication**, **brain methods**, **god classes**, **feature envy**, and **shotgun surgery**. They pay particular attention to some of the largest modules, including `server/dao/capacity-dao.js`, `server/dao/booking-dao.js`, `server/services/booking-service.js`, and `client/src/hooks/useStaffCapacity.js`.

Reviewers also check that the implementation and tests cover the user story’s **acceptance criteria**. For key backend requirements, the `// [REQUIREMENT] ...` comments help reviewers link the relevant functions to the user story.

### 1.3 Quality gate

The project uses the **Sonar way** quality gate. On a pull request, the gate evaluates the code changed by that pull request. Its conditions include at least **80% test coverage** and no more than **3% duplicated lines** on **new code**.

The quality gate helps limit the introduction of new technical debt. Existing debt is prioritized and scheduled for repayment as described in [Section 2](#2-technical-debt-repayment).

**Every new issue is reviewed**, even when the quality gate passes. Issues within the scope of the task are fixed in the same pull request. Deferred fixes are tracked in the relevant YouTrack task. Decisions to accept an issue or mark it as a false positive are documented as described in [Section 3](#3-technical-debt-decisions).

### 1.4 Pull Request workflow

- Every task is developed on its own branch created from `main`, named after the kind of work (`feat/`, `fix/`, `test/`, `refactor/`, ...). Commit messages follow the Conventional Commits style (`feat:`, `fix:`, `refactor:`, `test:`, `ci:`, ...).
- Changes reach `main` only through a Pull Request. Direct pushes to `main` are not allowed.
- In YouTrack, every development task has a paired **Review** task assigned to a different team member. The reviewer reads the code and the SonarQube Cloud comment on the Pull Request.
- A Pull Request is merged only when [both checks](#pull-request-checks) are green and the review is complete. If `main` has changed in the meantime, the author merges `main` into the branch and waits for the checks to run again.
- If the [quality gate](#13-quality-gate) fails, the author fixes the issues in the same Pull Request. If the author thinks an issue should not be fixed, they propose to mark it as _Accepted_ or _False positive_ with a reason, and the reviewer must agree (see [Technical Debt decisions](#3-technical-debt-decisions)).

### 1.5 Definition of Done and Sprint 3 additions

A user story is _Done_ only if:

- Unit Tests passing
- Integration tests passing
- End-to-End tests performed and passing
- Code review completed by another team member
- Code committed to the version control system (Git) and pushed to the shared repository (GitHub)
- The relevant documentation is up to date
- The story meets its acceptance criteria
- **Code merged into `main` through a pull request** _(added in Sprint 3)_
- **The pull request passed both [automated checks](#pull-request-checks)**, and each new SonarQube Cloud issue was reviewed and given a decision _(added in Sprint 3)_

---

## 2. Technical debt repayment

### 2.1 Identification

Technical debt items are identified through two sources:

- **SonarQube Cloud:** issues and security hotspots reported on pull requests and on the `main` dashboard.
- **Code review and testing:** gaps in test coverage, unresolved defects, temporary workarounds, and outdated documentation can be identified during code reviews and end-to-end testing.

Starting in Sprint 4, deferred fixes will be recorded in an existing YouTrack sprint task if the work is already planned, or in a cross-cutting task in the YouTrack backlog if it still needs to be scheduled.

Frontend coverage reporting was introduced during Sprint 3, after some frontend code had already been developed. Dedicated frontend tasks added tests for much of the existing code, although frontend coverage remains below **100%**.

### 2.2 Estimation

Three estimates are made for each technical debt item:

- **Principal:** for SonarQube Cloud issues, the _remediation effort_ shown by the tool is used as a starting point. The time needed to test and review the change is added. For other items, the estimate can be based on the hours logged in YouTrack for similar tasks in previous sprints.
- **Interest amount:** the additional cost if the unresolved item affects future work. For example, it may slow down work on upcoming stories, or a defect may cost more to fix if it is found during a demo than during testing. SonarQube Cloud's **severity** (Blocker, High, Medium, Low, Info) is used as an initial indicator of the potential impact.
- **Interest probability:** the likelihood that the item will cause problems during the next sprint or before the next release. The estimate considers how often the affected code runs, how often it is changed, and whether users reach it. For example, an issue in the hiker booking flow is more likely to have an impact if changes to that flow are planned. An issue in code used only to set up demo data may be less likely to have an impact if no demo is planned.

### 2.3 Prioritization

The effort required to resolve each technical debt item (**principal**) is compared with the expected benefit of fixing it. Priority is given to items with a **low principal** and a **high interest amount**, taking into account the **interest probability**.

Each item is placed in the following cost–benefit matrix:

|                            | **Low Effort (Principal)**                                    | **High Effort (Principal)**                                                |
| -------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **High Impact (Interest)** | **P1:** Fix now.                                              | **P2:** Plan in the current or next sprint.                                |
| **Low Impact (Interest)**  | **P2:** Fix when convenient, e.g. while working on that file. | **Not Paid:** Accept with a documented reason (see [Accepted](#accepted)). |

An item is always assigned **P1** if it causes the quality gate to fail or if it is a **Blocker** or **High** severity issue affecting security or reliability in application code.

When two items have the same priority, the following criteria are used:

1. **Quality characteristic:** security first, followed by reliability and maintainability.
2. **Affected component:** preference is given to code that is expected to change as part of the next sprint’s stories.
3. **User impact:** preference is given to issues affecting frequently used features.

### 2.4 When the debt is paid back

Technical debt fixes may be deferred to complete the committed stories within the sprint budget (16 h per member, 80 h per team). Deferred fixes that still need to be scheduled are added to the YouTrack backlog and reviewed during Sprint Planning.

**Technical debt repayment is considered during each sprint**, alongside the committed stories, testing, and reviews:

- **New issues in a pull request:** every new issue is reviewed. Fixes within the scope of the task are made in the same pull request. Deferred fixes are tracked as described in [Identification](#21-identification).
- **Existing debt:** at **Sprint Planning**, the SonarQube Cloud dashboard for `main` and the tracked items in YouTrack are reviewed. P1 items are considered first, followed by P2 items that fit within the available sprint capacity. Selected items are estimated like other sprint tasks.
- **Small P2 items:** when the affected file is already being changed, the fix can be included in the same pull request if it stays within scope and the reviewer agrees.
- **End-of-sprint reviews:** the final frontend, backend, and test code reviews include checking the relevant SonarQube Cloud findings on `main`. Small fixes can be handled in the corresponding review task, and remaining test coverage gaps can be addressed through dedicated coverage tasks.
- **High-severity issues on `main`:** a Blocker or High severity issue is raised at the next Daily Scrum and prioritized before new development work.
- **Release checks:** before a release, `main` is checked for open Blocker or High severity issues and security hotspots that still need review.

Remaining gaps in frontend test coverage are reviewed during Sprint Planning. Selected work is included in dedicated frontend tasks.

### 2.5 Who pays it back (internal organization)

- **Pull request author.** The author fixes issues introduced by the change that fall within the scope of the task and writes tests for the changed code. The member assigned to the sprint’s _Automated Test Coverage Completion_ task addresses the remaining coverage gaps selected for the sprint.
- **Reviewer.** As part of the paired Review task, the reviewer checks the SonarQube Cloud report on the pull request and agrees with any _Accepted_ or _False positive_ decision.
- **Existing debt assignee.** The assignee is selected at Sprint Planning based on familiarity with the affected code or available capacity. If another team member recently worked on the code, the assignee coordinates the change with that person to avoid conflicts and duplicate work.
- **Dashboard rotation.** One team member per sprint follows the SonarQube Cloud dashboard, proposes technical debt items at Sprint Planning, and reports the results at the Retrospective.
- **SonarQube Cloud administrators.** Administrators manage the quality gate, exclusions, and issue statuses. Changes to `sonar-project.properties` or to the workflow go through a pull request.

### 2.6 How it is tracked

- **YouTrack.** Deferred fixes are recorded in the relevant sprint task if already planned, or in the YouTrack backlog if they still need to be scheduled. Technical debt tasks selected for a sprint are tracked under story `#0` (_Cross-cutting_). In Sprint 3, _Chore - Technical Debt Strategy and Tracking_ covered this document, the initial review of findings, and the recording of priority items. From Sprint 4, selected fixes can be grouped in a _Chore - Technical Debt Repayment_ task. Its description lists the selected items, their priorities, and links to the relevant SonarQube Cloud issues. Work estimated to exceed 2 h 30 min is split into separate tasks. Time spent on technical debt is logged separately from user story work.
- **Sprint calendar.** Scheduled technical debt tasks are listed with a date and an assignee.
- **SonarQube Cloud.** Issues are tracked by status (_Open_, _Accepted_, _False positive_, or _Fixed_), and security hotspots by review status (_Fixed_, _Safe_, or _Acknowledged_). A comment records the reason when an issue is marked as _Accepted_ or _False positive_, or when a hotspot is marked as _Safe_ or _Acknowledged_.
- **Git.** Technical debt fixes are developed on a branch and merged through a pull request. Commit messages use the prefix appropriate to the change, such as `refactor:`, `fix:`, or `test:`.
- **Retrospective.** The estimated effort for technical debt work is compared with the time actually spent. When comparable measurements are available, changes in ratings, frontend and backend coverage, and duplication on `main` are reviewed. Recurring findings are discussed to identify improvements for the next sprint.

---

## 3. Technical Debt decisions

This section describes the **Fixed**, **Accepted**, and **False positive** outcomes for SonarQube Cloud issues. Deferred fixes are tracked in YouTrack until the work is scheduled.

### Fixed

An issue is considered **Fixed** once the correction has been implemented and verified. Fixes are prioritized according to the criteria in [Prioritization](#23-prioritization), with particular attention to:

- **Security and reliability.** Issues affecting the backend or the React client receive particular attention.
- **Code duplication.** Duplicated logic is consolidated, where appropriate, into shared functions (e.g. in `client/src/utils` or `server/services`) or shared components (e.g. in `client/src/components/common`).
- **Key application flows.** Issues in the booking, availability, and capacity flows are prioritized.

### Accepted

A confirmed issue may be **Accepted** when the expected benefit of fixing it does not justify the effort. The reason is documented in SonarQube Cloud. Typical cases include:

- **Demo configuration.** The risk is limited to a demo configuration. For example, demo accounts in `server/init/init-accounts.js` are created only when `SEED_DEMO_ACCOUNTS=true`, and their default passwords can be overridden through environment variables.
- **External constraint.** An external constraint prevents the fix and the risk is low (e.g. a required tool or library version cannot be updated).
- **Limited benefit.** The fix would require a large change to rarely modified code, and the expected benefit is low.

Accepted issues are reviewed when circumstances change and, at the latest, before each release.

### False positive

A finding is marked as a **False positive** when review confirms that the reported problem does not occur in the project’s context. For example, the rule may assume a framework or environment different from the one used in Mountain Hut. The reason is documented in a comment on the SonarQube Cloud issue.

Security hotspots are reviewed in context. A hotspot is marked as **Fixed** when a correction has been made, **Safe** when the review finds that the code is safe in context, or **Acknowledged** when the potential risk has been reviewed and accepted.

### Reviewing and documenting decisions

Each _Accepted_, _False positive_, _Safe_, or _Acknowledged_ decision is discussed with at least one other team member, usually the pull request reviewer, before it is recorded in SonarQube Cloud. The reason is documented so that the decision is visible to the whole team.
