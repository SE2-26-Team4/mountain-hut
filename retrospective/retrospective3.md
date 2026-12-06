# RETROSPECTIVE (Team 4)

The retrospective includes the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done: 4 vs 4
- Total points committed vs done: 33 vs 33
- Nr of hours planned vs spent (as a team): 80h 00m vs 79h 12m

**Definition of Done**

A story is done ONLY if it fits the Definition of Done:

- Unit Tests passing
- Integration tests passing
- End-to-End tests performed and passing
- Code review completed by another team member
- Code committed to the version control system (Git) and pushed to the shared repository (GitHub)
- The relevant documentation is up to date
- The story meets its acceptance criteria

### Detailed statistics

| Story                          | # Tasks | Points | Hours est. | Hours actual |
| ------------------------------ | ------: | -----: | ---------: | -----------: |
| _#0_                           |      12 |      - |    29h 45m |      28h 45m |
| MH-10 — Define menus           |      18 |      5 |    13h 40m |      13h 50m |
| MH-11 — View meal details      |      12 |      2 |     7h 15m |       6h 25m |
| MH-12 — Monitor occupancy      |      12 |      5 |     8h 55m |       8h 30m |
| MH-13 — Change a reservation   |      27 |     21 |    20h 25m |      21h 42m |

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
  - Nr of automated unit test cases: 419 (344 backend and 75 frontend).
  - Coverage:
    - Backend: unit tests alone cover 34.92% of statements, 37.59% of branches, 31.69% of functions, and 35.43% of lines. Unit and integration tests combined cover 100% of statements, branches, functions, and lines.
    - Frontend: unit tests alone cover 6.88% of statements, 6.42% of branches, 6.11% of functions, and 6.83% of lines. Unit and integration tests combined cover 98.88% of statements, 93.95% of branches, 99.34% of functions, and 99.32% of lines.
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
  - Strategy adopted (summary): Review SonarQube Cloud findings and prioritize them by effort and impact. Fix issues within the scope of the current task and track deferred work. The final backend and frontend reviews included fixes for the corresponding findings; the team intends to address the remaining Dockerfile issues in the next sprint before the release.
  - Total hours estimated at sprint planning: 2h 30m for the Technical Debt Strategy and Tracking task. A separate estimate for the fixes included in the final reviews is not available.
  - Total hours spent: 2h 10m for the strategy and tracking task, plus 30m on backend fixes and 1h on frontend fixes during the final reviews, for 3h 40m of identified work. The 1h 30m for fixes is already included in the code review total above.

The frontend test suite passed on a second run after one test failed on the first run.
  


## ASSESSMENT

- What caused your errors in estimation (if any)?

- What lessons did you learn (both positive and negative) in this sprint?

- Which improvement goals set in the previous retrospective were you able to achieve? 
  
- Which ones you were not able to achieve? Why?

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

> Propose one or two

- One thing you are proud of as a Team!!