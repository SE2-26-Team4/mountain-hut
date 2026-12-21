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

| Story                          | # Tasks | Points | Hours est. | Hours actual |
| ------------------------------ | ------: | -----: | ---------: | -----------: |
| _#0_                           |      16 |      - |    29h 35m |      31h 00m |
| MH-14 — Receive Updates        |      19 |      5 |    11h 35m |      11h 40m |
| MH-15 — Cancel a reservation   |      11 |      3 |     7h 25m |       6h 41m |
| MH-16 — Join a waiting list    |      20 |     13 |    10h 00m |       9h 50m |
| MH-17 — Close a slot           |      11 |      5 |     8h 45m |       8h 05m |
| MH-18 — Handle affected bookings   |       9 |      2 |     4h 40m |      4h 17m |

> Technical tasks correspond to story `#0`, and story points are not applicable in this case

- Hours per task per person (average, standard deviation)

  > $n = 81$ = total number of tasks<br>
  > $h_i$ = hours per person for task $i$<br>
  > $\mu$ = average of the corresponding $h_i$ values<br>
  > $s$ = sample standard deviation of those values

  As in Sprint 2, the hours for the four tasks assigned to all five members are assumed to be team totals and divided equally by five.

  - **Hours estimated (average)**

    $\mu = \frac{\sum_{i=1}^{n} h_i}{n} = \frac{80 - 18.75 + (18.75 / 5)}{81}\text{h} = \frac{65}{81}\text{h} \approx 0.802\text{h} \approx 48\text{m}$

  - **Hours estimated (standard deviation)**

    $s = \sqrt{\frac{\sum_{i=1}^{n}(h_i-\mu)^2}{n-1}} = \sqrt{\frac{\sum_{i=1}^{81}\left(h_i-\frac{65}{81}\right)^2}{80}} \approx 0.548\text{h} \approx 33\text{m}$

  - **Hours spent (average)**

    $\mu = \frac{\sum_{i=1}^{n} h_i}{n} = \frac{79.2 - (1105 / 60) + (1105 / 60) / 5}{81}\text{h} = \frac{64 + 28/60}{81}\text{h} \approx 0.796\text{h} \approx 48\text{m}$

  - **Hours spent (standard deviation)**

    $s = \sqrt{\frac{\sum_{i=1}^{n}(h_i-\mu)^2}{n-1}} = \sqrt{\frac{\sum_{i=1}^{81}\left(h_i-\frac{64 + 28/60}{81}\right)^2}{80}} \approx 0.528\text{h} \approx 32\text{m}$

- Total task estimation error ratio:

  $r = \frac{\text{Total hours estimated}}{\text{Total hours spent}} - 1 = \frac{80}{79 + 12/60} - 1 \approx +0.0101$

  _The ratio is positive because we planned 80h and spent 79h 12m, finishing 48m under the estimate._

## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated: Not tracked separately. Testing was included in the corresponding development tasks.
  - Total hours spent: Not tracked separately. Testing was included in the corresponding development tasks.
  - Nr of automated unit test cases: 419 (342 backend and 77 frontend). The full suites include 1000 backend tests and 526 frontend tests.
  - Coverage:
    - Backend: unit tests alone cover 34.49% of statements, 37.29% of branches, 30.80% of functions, and 34.98% of lines. Unit and integration tests combined cover 100% of statements, branches, functions, and lines.
    - Frontend: unit tests alone cover 7.73% of statements, 6.98% of branches, 6.52% of functions, and 7.70% of lines. Unit and integration tests combined cover 98.79% of statements, 93.91% of branches, 99.34% of functions, and 99.33% of lines.
- Integration testing:
  - Total hours estimated: Not tracked separately. Testing was included in the corresponding development tasks.
  - Total hours spent: Not tracked separately. Testing was included in the corresponding development tasks.
- E2E testing:
  - Total hours estimated: 4h
  - Total hours spent: 3h 45m
- Code review:
  - Total hours estimated: 16h 45m
  - Total hours spent: 17h 22m
- Technical Debt management:
  - Strategy adopted (summary): Review SonarQube Cloud findings and prioritize them by effort and impact. Fix issues within the scope of the current task and track deferred work. The final backend and frontend reviews included fixes for the corresponding findings. The team decided to address the remaining Dockerfile issues during the next sprint, before the next release, when the Dockerfile will be changed for the release work anyway.
  - Total hours estimated at sprint planning: 2h 30m for the Technical Debt Strategy and Tracking task. A separate estimate for the fixes included in the final reviews is not available.
  - Total hours spent: 2h 10m for the strategy and tracking task, plus 30m on backend fixes and 1h on frontend fixes during the final reviews, for 3h 40m of identified work. The 1h 30m for fixes is already included in the code review total above.
  - SonarQube Cloud on `main` after the final fixes (latest analysis on 7 December): Security rating C, Reliability rating A, Maintainability rating A, and 1.1% duplicated lines overall. The quality gate passed; on new code, duplication was 0.4% and coverage was 98.1%.

  


## ASSESSMENT

- What caused your errors in estimation (if any)?
  - **Final reviews.** The final frontend review took 1h 30m instead of the estimated 2h. The frontend needed no major changes apart from addressing SonarQube Cloud findings. The final backend review took 2h 25m instead of 2h, as some changes were needed to address issues identified during the review.
  - **Individual task differences.** Some tasks took more or less time than estimated. For example, frontend table reassignment integration took 1h 30m instead of 1h, while the public meal details end-to-end test took 40m instead of 1h.
  - **Total hours spent.** We estimated 80h and spent 79h 12m, finishing 48m under the estimate. The differences between individual tasks partly balanced each other out.

- What lessons did you learn (both positive and negative) in this sprint?
  - **Positive:**
    - We completed all the tasks we had planned and addressed frontend and backend SonarQube Cloud findings during the final reviews. This helped us improve code quality while keeping the work within the sprint.
    - When work slowed down, we reorganized as a team and completed the planned tasks within the available time.
  - **Negative:**
    - Keeping at most two user stories in progress at the same time created a bottleneck. We did not coordinate the available work as well as we could have, and this slowed us down. We learned that limiting work in progress also requires planning how team members can contribute while those stories are being completed.

- Which improvement goals set in the previous retrospective were you able to achieve? 
  1. **Agree on important changes before starting work — achieved.** We discussed important changes as a team and agreed on how to proceed before implementing them.
  2. **Follow the sprint calendar more closely — partially achieved.** We reorganized and finished the planned work on time, but the limit of two user stories in progress caused a bottleneck and made coordination more difficult.

- Which ones you were not able to achieve? Why?

  We did not fully achieve the calendar goal. When two user stories were already in progress, we were unsure how to distribute the remaining work without exceeding the limit. After reorganizing, we were able to continue and finish the planned tasks.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

  1. **Coordinate work within the two-story limit.** During Sprint Planning, identify task dependencies and work that can be done while two stories are in progress. At each Daily Scrum, check for bottlenecks and agree on how to redistribute work.

  2. **Reduce the wait for reviews.** Feature branches cannot be merged until their reviews are complete. When a feature is ready for review, notify the assigned reviewer and prioritize the review so the feature can be merged sooner.

- One thing you are proud of as a Team

  We are proud that we improved the quality of our code and addressed technical debt during the sprint. Reviewing SonarQube Cloud findings helped us identify and fix issues in both the frontend and the backend.