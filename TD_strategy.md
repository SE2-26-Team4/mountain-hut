# Technical Debt Management Strategy

This document records how Team 4 manages Technical Debt (TD) in the Mountain Hut project: how code quality checks are part of every sprint (§1), how we pay back debt (§2) and how we decide what to do with each issue (§3).

For us, TD is the gap between code that just works and code that is easy to change: up-to-date documentation, complete tests, good programming practices and a modular structure. Some debt is acceptable when it lets us finish the committed stories within the sprint budget (16 h per member, 80 h per team). What we want to avoid is debt that nobody knows about. We manage it **explicitly**, so that we can plan it, keep maintenance costs low and avoid bad surprises close to a demo or a release.

We identify TD with **SonarQube Cloud** (organization `se2-26-team4`, project `SE2-26-Team4_mountain-hut`):
https://sonarcloud.io/project/overview?id=SE2-26-Team4_mountain-hut

The scope of the analysis is set in `sonar-project.properties`:

- **Application code:** the React client (`client/src`) and the Express backend (`server`).
- **Test code:** `server/tests` and `client/tests` are declared as tests (`sonar.tests`), so they are not counted as application code. Their coverage reports are imported into the analysis.
- **Excluded:** generated folders (`server/coverage`, `server/node_modules`). Two files are also left out of the coverage measure: `server/index.js`, which only starts the HTTP server (the application itself is tested through `server/app.js`), and `server/vitest.config.js`.
- **Not analyzed:** build and configuration files (`Dockerfile`, `docker-compose.yml`, `.github/workflows`, the configuration files in the root of `client/`). The reviewer checks changes to these files by hand.

---

## 1. Code quality checks within the sprint activities

### 1.1 Automatic analysis on every Pull Request and on `main`

The GitHub Actions workflow `.github/workflows/sonarcloud.yml` runs on every Pull Request (when it is opened, updated or reopened) and on every push to `main`. Its single job:

1. installs the server and client dependencies;
2. runs the client tests with coverage (`npm --prefix client run test:coverage`);
3. runs the server unit and integration tests with coverage (`npm --prefix server run test:coverage`);
4. sends the code and both `lcov.info` reports to SonarQube Cloud.

Both Vitest configurations write the coverage report with paths relative to the repository root, so SonarQube Cloud can match each report to the right source files.

Every Pull Request shows two checks: **Tests, coverage and analysis**, which fails if any test fails, and **SonarCloud Code Analysis**, which fails if the quality gate fails. The SonarQube Cloud bot also comments on the Pull Request with the new issues, accepted issues, security hotspots, coverage and duplication on new code, so the reviewer can see them without leaving GitHub.

We run the analysis from GitHub Actions instead of using SonarQube Cloud's automatic analysis, because automatic analysis cannot import coverage reports. The first configuration (27 November, Sprint 3) imported only the backend report. On 1–2 December we added coverage for the client tests, so the frontend is now measured as well.

The workflow follows the same security care we expect from the application: the job can only read the repository, the SonarQube scan action is pinned to a commit SHA, dependencies are installed with `npm ci --ignore-scripts` (only `sqlite3` is rebuilt, because it needs its native binary) and the SonarQube Cloud token is stored as a repository secret.

Before opening a Pull Request, the author runs both `test:coverage` commands locally. Every development task in our sprint calendar already ends with this step.

SonarQube Cloud reports four types of issues:

| Type             | Quality         | What it means in our code                                                                       |
| ---------------- | --------------- | ----------------------------------------------------------------------------------------------- |
| Code smell       | Maintainability | Code that is hard to change: complex functions, duplicated logic, components with too many jobs |
| Bug              | Reliability     | Code that can behave incorrectly, e.g. an unhandled error path in a route or a hook              |
| Vulnerability    | Security        | Code that can be exploited, e.g. unsafe SQL or unsafe HTML rendering                            |
| Security hotspot | Security        | Security-sensitive code that a person must review, e.g. credentials, cookies, CORS settings      |

Line-level issues are not the whole picture. During code review we also look for the design smells seen in the course: **significant duplication**, **brain methods**, **god classes** (in our JavaScript code, modules, hooks or components that keep collecting responsibilities), **feature envy** and **shotgun surgery** (a change that forces small edits in many files). SonarQube Cloud measures duplication and cognitive complexity, and the reviewer spots the other smells. We pay special attention to the largest modules, which grow every sprint: `server/dao/capacity-dao.js`, `server/dao/booking-dao.js`, `server/services/booking-service.js` and `client/src/hooks/useStaffCapacity.js`.

Backend functions that implement a key requirement carry a `// [REQUIREMENT] ...` comment that quotes the user story. Reviewers use these comments to check that each requirement is fully implemented and tested: a requirement that is only partly implemented is debt that no tool can detect.

### 1.2 Quality gate

We use the **Sonar way** quality gate, which checks **new code** only. On a Pull Request, new code is the code that the Pull Request changes. The gate passes when the new code has:

- Security, Reliability and Maintainability rating **A**;
- all security hotspots reviewed;
- coverage **≥ 80%**;
- duplicated lines **≤ 3%**.

Since the gate checks only new code, it stops the debt from growing, while the existing debt is paid back step by step (§2).

On top of the gate, we follow two team rules:

- **Backend coverage stays at 100%** of statements, branches, functions and lines, as it has been since Sprint 1. If a Pull Request lowers it, the author adds the missing tests before merging.
- **Every new issue gets a decision.** The gate can pass with a few minor issues. We still fix each new issue in the Pull Request, or record why it is accepted or a false positive (§3).

### 1.3 Pull Request workflow

- Every task is developed on its own branch created from `main`, named after the kind of work (`feat/`, `fix/`, `test/`, `refactor/`, ...). Commit messages follow the Conventional Commits style (`feat:`, `fix:`, `refactor:`, `test:`, `ci:`, ...).
- Changes reach `main` only through a Pull Request. We do not push directly to `main`.
- In YouTrack, every development task has a paired **Review** task assigned to a different team member. The reviewer reads the code and the SonarQube Cloud comment on the Pull Request.
- A Pull Request is merged only when both checks are green and the review is complete. If `main` has changed in the meantime, the author merges `main` into the branch and waits for the checks to run again.
- If the gate fails, the author fixes the issues in the same Pull Request. If the author thinks an issue should not be fixed, they propose to mark it as *Accepted* or *False positive* with a reason, and the reviewer must agree (§3).

### 1.4 Definition of Done

A user story is *Done* only if:

- unit tests are passing;
- integration tests are passing;
- end-to-end tests have been performed and are passing;
- the code has been reviewed by another team member;
- the code has been merged into `main` on GitHub through a Pull Request;
- the Pull Request passed both checks (tests and the SonarQube Cloud quality gate) and every new issue has a decision *(added in Sprint 3)*;
- the relevant documentation (e.g. the README) is up to date;
- the story meets its acceptance criteria.

---

## 2. How we pay back Technical Debt

### 2.1 Identification

TD items come from two sources:

- **SonarQube Cloud:** issues and security hotspots shown on each Pull Request and on the `main` dashboard (§1.1).
- **Debt found by the team** that a static analysis tool cannot detect: missing tests, known defects found during end-to-end testing or reviews and not fixed in the same sprint, requirements only partly implemented, temporary workarounds and outdated documentation. These items come up during the Review tasks, the end-to-end test tasks and the final code reviews, and are recorded in YouTrack.

The largest known item of the second kind is **frontend test coverage**. Automated frontend tests were added in Sprint 3, so most of the frontend code written in Sprints 1 and 2 is covered only by manual end-to-end tests (§2.4).

### 2.2 Estimation

For each TD item we estimate:

- **Principal:** for SonarQube Cloud issues we start from the *remediation effort* shown by the tool and add the time needed to test and review the change. For the other items we use our historical effort data: the hours logged in YouTrack on similar tasks in previous sprints.
- **Interest amount:** how much more the item will cost us if we leave it, for example how much it slows down the next stories or how much more expensive a defect is when found during a demo instead of by a test. SonarQube Cloud's **severity** (Blocker, High, Medium, Low, Info) is our first indicator.
- **Interest probability:** how likely the item is to cause problems, depending on how often the code runs, how often we change it and whether users reach it. Code in the hiker booking flow has a high probability. Code that is rarely changed, or that only seeds demo data, has a probability close to zero.

### 2.3 Prioritization

We compare the cost of each item (principal) with its benefit (interest × probability). We pay first the **most profitable** items, with **low principal and high interest**, and we consciously ignore those that are not profitable.

We place each item in the cost/benefit matrix:

|                                 | **Low effort (principal)**                                  | **High effort (principal)**                      |
| ------------------------------- | ----------------------------------------------------------- | ------------------------------------------------ |
| **High impact (interest)**      | **P1**: fix now                                             | **P2**: plan in the current or next sprint       |
| **Low impact (interest)**       | **P2**: fix when convenient, e.g. while working on that file | **Not paid**: accepted with a reason (§3)        |

An item is always **P1** if it makes the quality gate fail, or if it is a Blocker or High severity security or reliability issue in application code.

When two items have the same priority, we look at:

1. the **quality characteristic** affected: security first, then reliability, then maintainability;
2. the **component**: code that the next sprint's stories will change comes first;
3. the **user impact**: features used most often come first. The hiker flows (availability search, booking, My Bookings) come before the staff pages.

### 2.4 When the debt is paid back

**Paying back debt is a fixed part of every sprint**, next to the committed stories, testing and reviews:

- **Debt introduced by a Pull Request** is paid at once: the Pull Request is not merged until the gate passes and every new issue has a decision.
- **Existing debt** is chosen at **Sprint Planning**: we look at the SonarQube Cloud dashboard of `main`, take all P1 items and as many P2 items as fit in the sprint capacity, and estimate them like any other task.
- **Small P2 items in files we are already changing** are fixed in the same Pull Request, as long as the change stays small and the reviewer agrees.
- **At the end of the sprint**, the final frontend, backend and test code reviews also check the `main` dashboard for the folders they review and fix small issues. The *Automated Test Coverage Completion* task fills the remaining coverage gaps.
- If a Blocker or High severity issue reaches `main`, it is raised at the next Daily Scrum, and fixing it comes before starting new development tasks.
- Before each release (Release 2, Demo 4), we check that `main` has no open Blocker or High severity issues and no security hotspots left to review.

**Frontend test coverage** has a high principal, so we pay it back gradually. The gate already requires tests for every frontend line a Pull Request changes. In addition, each sprint's coverage task adds tests for the most used hiker flows first, then for the staff pages.

### 2.5 Who pays it back (internal organization)

- The **author of a Pull Request** fixes the issues it introduces and writes the tests for their own code. The member assigned to the sprint's *Automated Test Coverage Completion* task fills the gaps that remain at the end of the sprint.
- The **reviewer** (paired Review task) checks the SonarQube Cloud report on the Pull Request and agrees with any *Accepted* or *False positive* decision.
- **Existing debt** is assigned at Sprint Planning, preferably to the member who knows that code best or to a member with spare capacity. If the code was recently written by someone else, we tell that person first and agree on the change, to avoid conflicts and duplicate work.
- **One member per sprint, in rotation**, follows the SonarQube Cloud dashboard during the sprint, proposes the TD items at Sprint Planning and reports the results at the Retrospective.
- **Members with administrator rights** on the SonarQube Cloud organization manage the quality gate, the exclusions and the issue statuses. Changes to `sonar-project.properties` or to the workflow go through a Pull Request like any other change.

### 2.6 How it is tracked

- **YouTrack:** TD work is tracked as technical tasks of story `#0` (*Cross-cutting* in our sprint calendar). In Sprint 3 this is the *Chore - Technical Debt Strategy and Tracking* task (this document, the first review of the findings and the logging of priority items). From Sprint 4, every sprint has a *Chore - Technical Debt Repayment* task, estimated at Sprint Planning. Its description lists the selected items with their priority and the links to the SonarQube Cloud issues. An item estimated at more than 2 h 30 min, our maximum task size, gets its own task. Time is logged on these tasks, separately from the story tasks.
- **Sprint calendar:** TD tasks appear in the calendar with a date and a member, like any other task.
- **SonarQube Cloud:** every issue keeps its status (open, accepted, false positive, fixed) and every security hotspot its review status (fixed, safe, acknowledged). Accepted issues, false positives and safe or acknowledged hotspots always have a comment with the reason.
- **Git:** TD fixes are developed on a branch and merged through a Pull Request (`refactor:`, `fix:` or `test:` commits).
- **Retrospective:** in the quality measures we report the TD hours estimated versus spent, how the ratings, coverage (backend and frontend) and duplication on `main` changed during the sprint, and which kinds of issues keep appearing, so that we can prevent them in the next sprint.

---

## 3. Technical Debt decisions

Every issue reported by SonarQube Cloud gets one of three decisions. The decision and its reason are recorded on SonarQube Cloud, so the full, up-to-date list is always available on the dashboard.

### Fixed

The issue is real and paying it back is worth the cost. This is the default for the code we write and maintain, in particular:

- security and reliability issues in the backend and in the React client;
- duplicated code, which we move into shared functions (`client/src/utils`, `server/services`) or shared components (`client/src/components/common`);
- issues in the booking, availability and capacity flows, which users reach most often.

### Accepted

The issue is real, but its interest or its probability is close to zero, so fixing it is not worth the cost. Typical cases:

- the risk exists only in a configuration we do not use in production. For example, the default demo passwords in `server/init/init-accounts.js` are created only when `SEED_DEMO_ACCOUNTS=true`, can be replaced through environment variables and are published in the README on purpose for the demo;
- an external constraint prevents the fix and the risk is low (e.g. a tool or library version we cannot change);
- the fix would require a large change in code that works and is rarely modified, so the cost is higher than the benefit.

We review accepted issues again when the situation changes, and at the latest before each release.

### False positive

The tool reports a problem that does not exist in our context, for example a rule that assumes a different framework or environment from ours. The comment on SonarQube Cloud explains why the rule does not apply.

Security hotspots follow the same logic: **Fixed** when we change the code, **Safe** when the code is not risky in our context, **Acknowledged** when the risk is real but accepted.

Every *Accepted*, *False positive*, *Safe* or *Acknowledged* decision is discussed with at least one other team member, usually the reviewer of the Pull Request, before it is marked on SonarQube Cloud. In this way, the trade-offs we accept on quality are visible to the whole team instead of being hidden in the code.
