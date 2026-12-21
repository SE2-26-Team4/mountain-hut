# RETROSPECTIVE (Team 4)

The retrospective includes the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done: 5 vs 5
- Total points committed vs done: 28 vs 28
- Nr of hours planned vs spent (as a team): 80h 00m vs 78h 18m

**Definition of Done**

A story is done ONLY if it fits the Definition of Done:

- Unit Tests passing
- Integration tests passing
- End-to-End tests performed and passing
- Code review completed by another team member
- Code committed to the version control system (Git) and pushed to the shared repository (GitHub)
- The relevant documentation is up to date
- The story meets its acceptance criteria
- Code merged into `main` through a pull request
- The pull request passed both automated checks, and each new SonarQube Cloud issue was reviewed and given a decision

### Detailed statistics

| Story                            | # Tasks | Points | Hours est. | Hours actual |
| -------------------------------- | ------: | -----: | ---------: | -----------: |
| _#0_                             |      16 |      - |    29h 35m |      29h 45m |
| MH-14 — Receive Updates          |      19 |      5 |    11h 35m |      11h 40m |
| MH-15 — Cancel a reservation     |      11 |      3 |     7h 25m |       6h 41m |
| MH-16 — Join a waiting list      |      20 |     13 |    18h 00m |      17h 50m |
| MH-17 — Close a slot             |      11 |      5 |     8h 45m |       8h 05m |
| MH-18 — Handle affected bookings |       9 |      2 |     4h 40m |       4h 17m |

> Technical tasks correspond to story `#0`, and story points are not applicable in this case

- Hours per task per person (average, standard deviation)

  > $n = 86$ = total number of tasks<br>
  > $h_i$ = hours per person for task $i$<br>
  > $\mu$ = average of the corresponding $h_i$ values<br>
  > $s$ = sample standard deviation of those values

  As in the previous sprints, the hours for the three tasks assigned to all five members (Sprint Planning, Daily Scrum and Sprint Retrospective) are assumed to be team totals and divided equally by five. These tasks were estimated at 18h 45m and took 18h 30m.

  - **Hours estimated (average)**

    $\mu = \frac{\sum_{i=1}^{n} h_i}{n} = \frac{80 - 18.75 + (18.75 / 5)}{86}\text{h} = \frac{65}{86}\text{h} \approx 0.756\text{h} \approx 45\text{m}$

  - **Hours estimated (standard deviation)**

    $s = \sqrt{\frac{\sum_{i=1}^{n}(h_i-\mu)^2}{n-1}} = \sqrt{\frac{\sum_{i=1}^{86}\left(h_i-\frac{65}{86}\right)^2}{85}} \approx 0.523\text{h} \approx 31\text{m}$

  - **Hours spent (average)**

    $\mu = \frac{\sum_{i=1}^{n} h_i}{n} = \frac{78.3 - 18.5 + (18.5 / 5)}{86}\text{h} = \frac{63.5}{86}\text{h} \approx 0.738\text{h} \approx 44\text{m}$

  - **Hours spent (standard deviation)**

    $s = \sqrt{\frac{\sum_{i=1}^{n}(h_i-\mu)^2}{n-1}} = \sqrt{\frac{\sum_{i=1}^{86}\left(h_i-\frac{63.5}{86}\right)^2}{85}} \approx 0.545\text{h} \approx 33\text{m}$

- Total task estimation error ratio:

  $r = \frac{\text{Total hours estimated}}{\text{Total hours spent}} - 1 = \frac{80}{78 + 18/60} - 1 \approx +0.0217$

  _The ratio is positive because we planned 80h and spent 78h 18m, finishing 1h 42m under the estimate._

## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated: Not tracked separately. Testing was included in the corresponding development tasks.
  - Total hours spent: Not tracked separately. Testing was included in the corresponding development tasks.
  - Nr of automated unit test cases: 472 (391 backend and 81 frontend). The full suites include 1215 backend tests and 619 frontend tests.
  - Coverage:
    - Backend: unit tests alone cover 38.27% of statements, 41.05% of branches, 37.93% of functions, and 38.66% of lines. Unit and integration tests combined cover 100% of statements, branches, functions, and lines.
    - Frontend: unit tests alone cover 6.99% of statements, 5.92% of branches, 6.22% of functions, and 6.96% of lines. Unit and integration tests combined cover 98.17% of statements, 93.08% of branches, 98.96% of functions, and 98.94% of lines.
- Integration testing:
  - Total hours estimated: Not tracked separately. Testing was included in the corresponding development tasks.
  - Total hours spent: Not tracked separately. Testing was included in the corresponding development tasks.
- E2E testing:
  - Total hours estimated: 3h 45m
  - Total hours spent: 3h 10m
- Code review:
  - Total hours estimated: 15h 20m
  - Total hours spent: 15h 18m
- Technical Debt management:
  - Strategy adopted (summary): We kept the strategy defined in Sprint 3: SonarQube Cloud analyzes every pull request and `main`, each new issue is reviewed and given a decision, and fixes are prioritized by effort and impact. As planned in Sprint 3, the fixes selected for this sprint were grouped in a _Chore - Technical Debt Repayment_ task. On the first day of the sprint, this task fixed the three Dockerfile findings deferred from Sprint 3. Dependencies are now installed with `npm ci --ignore-scripts` in both build stages, `sqlite3` is rebuilt explicitly, and the container runs as the non-root `node` user with write access to `/app/data`. Release 2 was then built from the updated Dockerfile. All 40 pull requests merged during the sprint passed the quality gate.
  - Total hours estimated at sprint planning: 40m for the Technical Debt Repayment task.
  - Total hours spent: 40m.
  - SonarQube Cloud on `main` after the final fixes (latest analysis on 21 December): the quality gate passed with 0 new issues, 0 accepted issues and 0 security hotspots. On new code, coverage was 97.5% and duplication was 0.4%.

  


## ASSESSMENT

- What caused your errors in estimation (if any)?
  - **Final backend review.** The final backend review took 2h 35m instead of the estimated 2h. During the review, we found possible race conditions when a meal slot was closed while booking confirmations or waiting list offers were being processed for the same slot. We fixed them by running these operations one at a time for each slot, and we added integration tests for the new behavior.
  - **Waiting list fixes.** MH-16 was the largest story of the sprint (13 points). The E2E tests found issues in the offer selection, seat hold and expiry logic, and fixing them took 2h instead of 1h 30m. The fix for the waiting list API, emails and frontend took 1h 15m instead of 1h. Other fixes were faster than expected: for example, the meal slot closure fix took 30m instead of 1h. In total, the seven fix tasks took 5h 15m, exactly as estimated.
  - **Overestimated tasks.** Some tasks took less time than planned. The five E2E tests took 3h 10m instead of 3h 45m, the final review for MH-14 took 40m instead of 1h, and four of the backend and API tasks for the waiting list took 15–20m less than estimated.
  - **Total hours spent.** We estimated 80h and spent 78h 18m, finishing 1h 42m under the estimate. As in Sprint 3, the differences between individual tasks partly balanced each other out.

- What lessons did you learn (both positive and negative) in this sprint?
  - **Positive:**
    - We completed all five user stories (28 points) and all the tasks we had planned, including the publication of Release 2 on Docker Hub and its verification.
    - The E2E tests and the final reviews were worth the time. They found problems in the waiting list and in the slot closure that the reviews of individual tasks had not found, and we fixed them before the release.
  - **Negative:**
    - Our calendar planned the main development of all five stories in the first three days of the sprint (9–11 December), with 51h 55m of work in the first week and 28h 05m in the second. Many tasks depended on each other, especially in MH-16, where the eight development tasks had to be completed in order because each one built on the previous one. The last feature was merged on 18 December instead of 11 December, and we completed the fixes, the final reviews and Release 2 on 19–20 December, a weekend we had planned to keep free. We learned that a long chain of dependent tasks must be spread over more days and needs a quick review at each step.

- Which improvement goals set in the previous retrospective were you able to achieve?
  1. **Coordinate work within the two-story limit — partially achieved.** During Sprint Planning, we wrote in each task description which files and functions it reused from earlier tasks, and we ordered the calendar story by story. During the sprint, development mostly moved through the stories two at a time: MH-14 and MH-15 first, then MH-15 and MH-16, MH-16 and MH-17, and finally MH-17 and MH-18. However, our plan to complete the main development by 11 December was too optimistic, and the chain of dependent tasks in MH-16 delayed the stories that followed.
  2. **Reduce the wait for reviews — partially achieved.** Fewer pull requests waited more than a day before being merged: 5 of 39 (13%), compared with 9 of 56 (16%) in Sprint 3. The average time between opening a pull request and merging it dropped from 11h 04m to 9h 32m. However, 13 pull requests (33%) still waited more than 12 hours, compared with 25% in Sprint 3. Most of them belonged to the dependent tasks of MH-16 and MH-17, where each wait also delayed the next task. These figures exclude the Sprint 4 README pull request, which stayed open until the last day of the sprint.

- Which ones you were not able to achieve? Why?

  We did not fully achieve either goal. In the first week, every team member had more than 8h of planned work, for a total of 11h 55m over the 8h limit across the team, so reviewers were often busy with their own development tasks when a pull request was ready. As a result, several pull requests were merged only the following day. Because many tasks depended on the previous one, each wait delayed the following tasks and the rest of the calendar.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

  Sprint 4 was the last sprint of the project, so these are the goals we would apply in a next sprint or project.

  1. **Spread dependent tasks over the sprint.** During Sprint Planning, plan each chain of dependent tasks over several days instead of placing all the development in the first days, and balance the planned hours between the two weeks. Start the largest story first, and agree on the API format at the beginning so that backend and frontend tasks can proceed in parallel.

  2. **Review blocking pull requests on the same day.** In the calendar, mark the tasks that another task depends on. When one of these pull requests is opened, the reviewer reviews it on the same day. At each Daily Scrum, go through the open pull requests and reassign a review if the reviewer is busy.

- One thing you are proud of as a Team

  We are proud that we kept improving the quality of our code and managing technical debt until the end of the project. We fixed the Dockerfile issues deferred from Sprint 3 on the first day of the sprint, every pull request passed the SonarQube Cloud quality gate, and the final reviews helped us identify and fix issues in both the frontend and the backend before Release 2.