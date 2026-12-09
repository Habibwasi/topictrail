# TopicTrail – Evaluation design and task scripts

Written for BAC-18 (`docs/specs/BAC-18-test-plan/`, R-1 to R-9). The evaluation itself is BAC-65 (`docs/specs/BAC-65-self-evaluation/`): its `requirement.md` fixes the task mix, the privacy rules and the measures, and its `plan.md` step 3 fixes the mode table. This document doesn't change any of those numbers. It adds the task script templates each of us uses to write the tasks for our own archive (§1) and the argument for the design (§2 to §4), which the report's method section takes over.

Citation keys refer to `docs/report/References.bib`.

---

## 1. Task scripts

### 1.1 The three task types

Elsweiler and Ruthven (`elsweiler2007towards`) sort re-finding tasks into three kinds. We use their categories with the names FR-6 and BAC-65 use:

| Elsweiler and Ruthven | Our name | Code | What the searcher needs | Targets the owner records (BAC-65 R-6) |
|---|---|---|---|---|
| Item | Known-item | K | One particular item they remember | 1 |
| Lookup | Single-fact | S | One fact they came across; any item stating it would do, but the owner had one in mind | 1 |
| Multi-item | Multi-item | M | Everything they saw on a theme | The relevant items the owner found while writing the task, at most 10 |

Each person writes 12 tasks for their own archive (BAC-65 R-3, Decision 5): 4 of each type, 2 hot and 2 cold per type, in the order K, S, M, K, S, M, … (BAC-65 R-6 and `plan.md` step 3). The searcher has 3 minutes per task (R-8).

### 1.2 Templates

Each template has four parts: the **situation** the searcher imagines, the **cue** (what the owner remembers about the target, in their own words), the **completion rule** (when the searcher may stop), and **what the owner records** in their private sheet. Square brackets are the slots the owner fills in. Since BAC-65 Decision 5 the owner writes the tasks and later searches for them, so writer and searcher are the same person. The examples are invented and come from neither archive (R-4).

#### K – Known-item (Item)

| Part | Text |
|---|---|
| Situation | "You want to show someone a [video / article] you came across, but you don't remember what it was called." |
| Cue | "In it, [what happened or what was explained, in your own words]. You remember that [one detail that isn't in its title]." |
| Completion rule | "Stop when you have that [video / article] in front of you, or when you give up." |
| Owner records | The one target item. |

Example: *"You want to show someone a video you came across, but you don't remember what it was called. In it, someone fixed a bike's rear brake. You remember that they tightened the cable before touching the brake pads. Stop when you have that video in front of you, or when you give up."*

#### S – Single-fact (Lookup)

| Part | Text |
|---|---|
| Situation | "You need one fact that you saw in something you watched or read." |
| Cue | "[The question, in your own words, about a fact the item states]." |
| Completion rule | "Stop when you have an item open that states the answer, or when you give up." |
| Owner records | The one target item that states the fact. |

Example: *"You need one fact that you saw in something you watched or read. How long can cooked rice safely be kept in the fridge? Stop when you have an item open that states the answer, or when you give up."*

#### M – Multi-item (Multi-item)

| Part | Text |
|---|---|
| Situation | "You want to bring together what you have seen on one theme." |
| Cue | "Find everything you watched or read about [the theme, in your own words, broader than any one title]." |
| Completion rule | "Stop when you think you have found them all, or when you give up." |
| Owner records | The relevant items the owner found while writing the task, at most 10. The set can be incomplete (BAC-65 R-6). |

Example: *"You want to bring together what you have seen on one theme. Find everything you watched or read about keeping houseplants alive through the winter. Stop when you think you have found them all, or when you give up."*

### 1.3 Checklist for each task

Before hiding the target columns (BAC-65 R-3a), the owner checks every task against this list (R-3):

- [ ] No distinctive word from the target's title. Common words ("video", "how", "the") are fine; the topic word of the title is not, so the text doesn't favour KEYWORD (BAC-65 R-6).
- [ ] No site, channel, author or brand name.
- [ ] No time cue ("last week", "recently", "a while ago"). Hot and cold is what we measure (§3), and a cue would tell the searcher which one it is.
- [ ] Write the cue from what you remember of the item, then check it against the title. Don't start from the title and reword it.
- [ ] One task per target: no item is the target of two K or S tasks. An M task's targets may include an item that is also a K or S target.
- [ ] S asks for a fact the item states, not an opinion or a conclusion the owner drew.
- [ ] M names a theme that more than one item in the archive is about.
- [ ] Hot targets were captured 1 to 7 days before the writing day, cold targets earlier (BAC-65 R-6). Several captures of one page or video count as one target.
- [ ] The tasks and targets stay in the private sheet. Nothing from them goes into the repository, a pull request or chat (BAC-65 R-1, R-2).
- [ ] Afterwards, hide the target columns and wait at least one full day before the first search (BAC-65 R-3a).

---

## 2. Why our own archives and not a benchmark (R-6)

TopicTrail searches one person's own history. Whether it helps depends on the personal context of that history: which page *I* read, which video *I* half remember. Elsweiler and Ruthven (`elsweiler2007towards`) and Bendersky et al. (`bendersky2025searching`) agree that a shared test collection can't evaluate this kind of system, because it strips out exactly that context. Dumais et al.'s *Stuff I've Seen* (`dumais2003stuff`) evaluated personal re-finding the same way, on each user's own data. So each of us searches our own archive, with tasks taken from it.

Two problems come with that design, and the BAC-65 rules answer them:

- **Who writes the tasks.** Each of us writes the tasks for our own archive (BAC-65 R-3, Decision 5). The original plan swapped them, so that nobody would search for targets they had just picked. A swap needs both of us in one place to look at each other's archive, and sending tasks remotely would put archive content in chat or in the public repository, so it was dropped. The cost is a known bias: the searcher knows what they are looking for, so success, time and the first query are likely better than for a new user. Three things reduce it. At least one full day passes between writing and searching, the targets stay hidden during the session (BAC-65 R-3a), and the cue is written in the owner's own words without the title's words (§1.3). The bias affects all three modes alike: every task is written by the same rules, the searcher knows every target equally well, and the mode table spreads the modes evenly over each person's 12 tasks (§3). So the comparison between modes stays usable, and the absolute numbers are reported as an upper bound (BAC-65 R-16).
- **Privacy.** Bendersky et al. note that personal test collections are limited by consent and privacy in ways shared benchmarks are not. Our archives hold real browsing, and the repository is public. So nobody sees the other person's archive, tasks or targets. Each person writes and searches alone, the sheets stay local, and only counts and rates reach the repository (BAC-65 R-1 to R-4).

## 3. Counterbalancing the search modes (R-7)

### 3.1 What is compared

The factor under test is the search mode: KEYWORD, SEMANTIC or HYBRID (FR-5). Mode varies **within** each person: both of us use all three modes, so differences between people don't turn into differences between modes.

Each task is done in **one** mode only. Doing the same task again in a second mode would be helped by the first attempt: the searcher would already know the target and the words that found it. A simple before-and-after design (all tasks in one mode, then all in another) was rejected for the same reason, and because it puts all of one mode early and all of another late, so practice or tiredness would look like a mode effect.

### 3.2 The mode table

BAC-65 `plan.md` step 3 assigns a mode to each of the 12 positions, fixed before any task is written, so nobody chooses which task gets which mode (BAC-65 R-7):

| Position | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Type | K | S | M | K | S | M | K | S | M | K | S | M |
| Hot or cold | hot | hot | hot | cold | cold | cold | hot | hot | hot | cold | cold | cold |
| Habib | KW | SEM | HYB | SEM | HYB | KW | HYB | KW | SEM | KW | SEM | HYB |
| Samuel | SEM | HYB | KW | HYB | KW | SEM | KW | SEM | HYB | SEM | HYB | KW |

(Hot or cold follows BAC-65 `plan.md` step 3: within each type, the first and third task are hot, the second and fourth cold.)

How it is built:

- **Positions 1 to 9 form a 3 × 3 Latin square.** Read as three blocks of three (rows) by task type (columns), each mode appears once in every row and once in every column. Positions 10 to 12 repeat the first row, because 4 tasks per type don't divide by 3 modes.
- **The second table is the first shifted by one mode** (KW → SEM → HYB → KW). Where one of us searches a position in KW, the other uses SEM, and so on, so no mode is tied to one position across both of us.

### 3.3 Resulting counts

Tasks per mode:

| | KW | SEM | HYB |
|---|---|---|---|
| Habib | 4 | 4 | 4 |
| Samuel | 4 | 4 | 4 |
| Both | 8 | 8 | 8 |

Tasks per type and mode (both of us together, Habib + Samuel):

| Type | KW | SEM | HYB |
|---|---|---|---|
| K | 3 (2 + 1) | 3 (1 + 2) | 2 (1 + 1) |
| S | 2 (1 + 1) | 3 (2 + 1) | 3 (1 + 2) |
| M | 3 (1 + 2) | 2 (1 + 1) | 3 (2 + 1) |

Order and recency, for each person:

| | KW | SEM | HYB |
|---|---|---|---|
| In positions 1 to 6 | 2 | 2 | 2 |
| In positions 7 to 12 | 2 | 2 | 2 |
| Hot | 2 | 2 | 2 |
| Cold | 2 | 2 | 2 |

So each mode gets the same number of tasks, early and late, hot and cold. Every type meets every mode at least twice across the two of us. The cells of type × mode × hot or cold hold 0 or 1 task per person, too few to compare (§4).

### 3.4 The replay of the first query

The assigned-mode results (success, time, queries: BAC-65 R-8) compare *different* tasks across modes. To compare the modes on the *same* query, each task's first query is afterwards run in all three modes and the target ranks recorded (BAC-65 R-9, Decision 1). That gives up to 24 queries per mode instead of 8. Its bias: the searcher wrote the first query while looking at the assigned mode, which may favour that mode. So the replay results are also shown split by assigned and not assigned mode, and the report doesn't call the comparison bias-free.

## 4. Hot and cold tasks (R-8)

Elsweiler and Ruthven (`elsweiler2007towards`) found that recent ("hot") lookup tasks were rated significantly easier than older ("cold") ones. If recency matters that much, treating all tasks alike would hide a large effect. For TopicTrail it may matter for a second reason: an item captured in the last hours may not be embedded yet, so SEMANTIC can't find it.

So recency is a variable, not a constant:

- **Hot** targets were captured 1 to 7 days before the day the tasks are written; **cold** targets earlier. Items from the writing day itself are left out so their processing (embedding, topics) has finished (BAC-65 R-6).
- Every type and every mode gets as many hot as cold tasks (§3.3).
- The results are split by hot and cold where the counts allow, with counts only for the finer splits (BAC-65 R-13). With 2 hot and 2 cold tasks per type and person, a hot-and-cold difference per mode can't be tested; the report describes it and doesn't claim it.
- A hot target found by KEYWORD but never by SEMANTIC is listed as a limitation (BAC-65 R-16), because it may simply not have been embedded.

## 5. What was dropped, and what a real user study would need (R-9)

| Dropped | When and why | Where it went |
|---|---|---|
| Participant recruitment and consent outline (BAC-18 part 3) | 2026-11-10: we evaluate on our own archives, with no outside participants | Future work |
| Learning outcomes: recall and transfer (BAC-17 Track 2) | They need participants and prepared material (BAC-17 `validation.md` §6); Candan Şimşek et al. (`candansimsek2025chatgpt`) found no measurable learning advantage from AI summaries, so this can't be assumed | Future work. Summary quality (Track 1) is rated in BAC-65 R-11 and is never presented as a learning benefit (BAC-17 R-19) |

Two developers evaluating their own system on their own data is a feasibility check, not a user study (BAC-65 R-16). A real study would need:

- Outside participants, recruited with a stated number and selection, enough for a statistical test across the three modes.
- Informed consent, and a DPIA and ethics check before any data is collected (Linear BAC-62).
- A data processing agreement with Hugging Face before participants' content is summarized (AGENTS.md: there is none for the prototype, so summaries run only for the team's own self-testing).
- A capture period of a few weeks per participant before the tasks are written, as in BAC-65.
- Task writers who are not the participants, using the templates in §1, and an analysis plan fixed before the sessions.
