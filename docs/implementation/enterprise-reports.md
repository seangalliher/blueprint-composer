# Enterprise reporting for Home

The first reporting source for #118 is the local invoice improvement journal.
The Home study uses fictional reporting data. The domain function
`enterpriseReports` is ready for integration and does not query a tenant.

Supply one scoped process entry and its journal per adoption, with inclusive
start and end timestamps in milliseconds. Report only companies that have
eligible samples as reporting. Missing coverage must stay visible when
comparing this count to all companies in the directory.

* Each affected company counts once per theme, even when several processes
  or samples need attention. The same company can appear in multiple themes.
* Follow the company, process, journal reference and stage to open the source.
  Preserve the environment, workflow and time range on each observation.
* Operator reports describe samples. Show the count, population and unknown
  verdicts beside the readings. Never pool overlapping samples or present
  a count of successful workflows as savings.
* Simulations and expired samples are excluded. Revision conflicts, future
  events and samples spanning the period boundary cannot supply readings.
  Keep those items available for evidence review.
* Theme counts describe evidence in the period. They do not establish root
  causes, unresolved incidents or missed targets. A route difference means
  the recorded path differed from replay. A repeat alone is insufficient.

The study's 24-hour target requires explicit start and review events plus a
defined case population. The current journal cannot infer those milestones
from the first and last recorded step. Keep this example in sample mode.
