# Lab panels

In **Labs → Add lab result**, set **Blood drawn** once. Under **More measurements**, tap each marker you want to add. Enter the values and units from your lab report and leave missing results blank. Save once for each draw, even when two draws have the same timestamp.

Tap a reading to correct its value, unit, or test method, or to delete that reading. Changing its time moves just that result to a separate draw. Filter by marker to copy the visible rows or see a trend across draws. A trend needs at least two different times on the same axis.

See the same example draw in [English](./screenshots/lab-panel-en.png) or [简体中文](./screenshots/lab-panel-zh-cn.png). The screenshots use synthetic data.

| Marker | Measurement                  | Entry units   |
| ------ | ---------------------------- | ------------- |
| E2     | Estradiol                    | pmol/L, pg/mL |
| T      | Testosterone                 | ng/dL, nmol/L |
| P4     | Progesterone                 | ng/mL, nmol/L |
| PRL    | Prolactin                    | ng/mL, mIU/L  |
| FSH    | Follicle-stimulating hormone | IU/L, mIU/mL  |
| LH     | Luteinizing hormone          | IU/L, mIU/mL  |
| SHBG   | Sex hormone-binding globulin | nmol/L        |

PDFs start with E2 and T selected. Choose any other measurements to include them. Tables retain the entered values and units. Measured graphs use pg/mL for E2 and ng/dL for T. For the other five markers, each unit gets its own graph. These five measurements do not affect predictions, calibration, hormone alerts or widget values. A measured SHBG value does not change the model's binding parameters.

## Backups and web compatibility

Keep a complete MiaoTracker backup before moving data between apps. Both tracker modes support panels.

When importing a flat file without separate mode sections, MiaoTracker keeps tagged readings together in the mode named by the file. If the file has no recognized mode, it uses the active mode. Older, untagged readings still follow their units. An untagged result without a unit is read as estradiol in pmol/L.

| Destination                                                                                                        | What survives                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MiaoTracker with lab panels                                                                                        | Complete and records-only JSON preserve marker, value, unit, draw time, draw ID, result ID, optional test method and edit stamp.                                           |
| [Oyama v1.6.0](https://github.com/SmirnovaOyama/Oyama-s-HRT-Tracker/tree/cb6692315ba279b0db71e570659d10cfaa20b346) | The web importers retain E2 and T IDs, values, units, times, supported test methods and edit stamps. Re-exporting loses the draw grouping and the five additional markers. |
| Older records imported into MiaoTracker                                                                            | Untagged pg/mL and pmol/L entries retain their E2 meaning. Untagged ng/dL and nmol/L entries retain their T meaning. Equal timestamps alone do not group old records.      |

Each saved result has its own ID. Results from one save share `drawId` and `timeH`. The app stores all results together locally. Export places E2 and T in `modes.<mode>.labResults` and the other markers in `modes.<mode>.panelResults`. The older flat records-only mirror includes only E2 and T. This prevents a web reader that identifies testosterone by unit from interpreting SHBG or progesterone as testosterone. Import joins the arrays before checking IDs, record limits, and deletions.
