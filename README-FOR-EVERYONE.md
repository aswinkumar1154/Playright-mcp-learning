# The AI E2E Automation Studio — explained for everyone

This guide assumes **no programming or testing background**. It explains what the Studio is, why it exists, how it
works, and gives step-by-step instructions to install it, start it, and try every feature. Technical readers can
jump to [README.md](README.md) and the documents in [docs/](docs/).

A slide presentation of the same material is in [docs/presentation/index.html](docs/presentation/index.html) —
double-click it to open it in any browser (no internet needed). Use the arrow keys to move between slides.

---

## Contents

1. [The problem in plain words](#1-the-problem-in-plain-words)
2. [What the Studio does — the one-sentence version](#2-what-the-studio-does--the-one-sentence-version)
3. [Words you will see (glossary)](#3-words-you-will-see-glossary)
4. [The big picture](#4-the-big-picture)
5. [The three ways to create a test](#5-the-three-ways-to-create-a-test)
6. [What happens when a test runs](#6-what-happens-when-a-test-runs)
7. ["Self-healing" — what happens when a button changes](#7-self-healing--what-happens-when-a-button-changes)
8. [Why you can trust the results](#8-why-you-can-trust-the-results)
9. [Privacy and safety](#9-privacy-and-safety)
10. [Installing it — step by step](#10-installing-it--step-by-step)
11. [Starting and stopping it](#11-starting-and-stopping-it)
12. [A guided tour of every screen](#12-a-guided-tour-of-every-screen)
13. [Try it yourself: five hands-on exercises](#13-try-it-yourself-five-hands-on-exercises)
14. [Understanding a test result](#14-understanding-a-test-result)
15. [When something goes wrong](#15-when-something-goes-wrong)
16. [What is finished and what is not](#16-what-is-finished-and-what-is-not)
17. [Frequently asked questions](#17-frequently-asked-questions)

---

## 1. The problem in plain words

Every time a company changes its website, someone must check that nothing broke: can customers still log in,
search, add items to a basket and pay? Doing this by hand is slow and boring, so teams write **automated tests** —
small programs that click through the website like a person and check the results.

Writing those programs is a specialist skill. Many testers know *what* should be checked but cannot write the code.
And when a developer renames a button, many automated tests break even though the website still works.

## 2. What the Studio does — the one-sentence version

> **You describe, record, or let an assistant discover what to test; the Studio turns that into a checked,
> approved test, runs it in a real browser, and shows you honest results with evidence.**

It does this on your own computer. Nothing is sent to the internet unless you deliberately switch that on.

## 3. Words you will see (glossary)

| Word | Meaning in everyday language |
| --- | --- |
| **Test** | A written check, e.g. "if I order 2 laptops at $1299, the total must be $2598". |
| **Scenario** | One situation to test, e.g. "a customer types the wrong password". |
| **Spec (specification)** | The Studio's standard written form of a test — a precise checklist the computer can follow. |
| **Step** | One line of a spec: "open the login page", "type the email", "click Sign in". |
| **Assertion / checkpoint** | A step that *checks* something: "the page must show *Order confirmed*". Without these, a test proves nothing. |
| **Run** | Executing one or more tests. Each run gets an ID like `run-20261031211028-e073ac`. |
| **Engine** | The part that actually opens the browser and follows the steps. There is exactly one. |
| **Playwright** | A widely used, free tool from Microsoft that controls web browsers. The engine is built on it. |
| **Demo Shop** | A small practice online shop included with the Studio, so there is always something safe to test. |
| **API** | The "back door" a website uses to fetch and save data. Tests can check it directly. |
| **Database** | Where the shop permanently stores products and orders (here: PostgreSQL). |
| **Locator** | How a test finds something on the page, e.g. "the button called *Place order*". |
| **Approval** | A person confirms a test is correct before it is allowed to run. |
| **Mock AI** | A built-in, predictable "assistant" that needs no internet. Same question → same answer, every time. |
| **Draft** | A test that has been written but not yet approved. Drafts cannot run. |

## 4. The big picture

```
   You describe it        You click through it       The assistant explores
   (Mode A)               (Mode B)                   (Mode C)
        │                        │                          │
        └────────────┬───────────┴──────────────┬───────────┘
                     ▼                          │
          One standard test format  ◄───────────┘
          (checked automatically: anything unclear or unsafe is refused)
                     │
                     ▼
          A person reviews and approves
                     │
                     ▼
          One engine runs it in a real browser
          ── checks the screen, the API and the database separately ──
                     │
                     ▼
          Honest results + evidence (screenshots, recordings, reports)
```

The key idea: **three ways in, one way through.** However a test is created, it ends up in the same format, goes
through the same safety checks, is run by the same engine and is reported in the same way.

## 5. The three ways to create a test

### Mode A — "Describe a feature"

*For people who know what should happen but don't want to click through it.*

1. You type something like: *"As a registered customer, log in, search for a product, add it to the cart and check
   the total. Also check wrong passwords, empty searches, stock limits and that orders are saved."*
2. The assistant suggests a list of scenarios — normal cases ("positive"), mistakes ("negative"), edge cases
   ("boundary", e.g. ordering 0 or 11 items) and repeat checks ("regression").
3. Each suggestion is automatically checked. Anything vague, unsafe or incomplete is **refused** and listed.
4. You read each scenario, change wording or values if needed, then press **Approve** or **Reject**.
5. You press **Run**. Real results appear within seconds.

The default assistant is the **mock**: predictable and offline. Optionally a local AI model on your own computer,
or (if explicitly enabled) an online AI service, can be used instead. Either way, its suggestions face exactly the
same checks and still need your approval.

### Mode B — "Record and replay"

*For people who prefer to show rather than describe.*

1. Press **Start recording**. A browser window opens on the Demo Shop.
2. Use the shop normally: log in, add a product, open the cart.
3. To say "this must be true", click **Assert text** (or *Assert visible* / *Assert value*) in the small floating
   toolbar, then click the thing on the page — e.g. the total `$59.98`.
4. Press **Stop recording**. You see a **timeline** of what you did.
5. Tidy it up: untick steps you don't want, reorder, add notes, change values.
6. Press **Convert and validate**, then **Approve** and **Replay**.

What the recorder is careful about:
* It records **what** you clicked by name ("the *Sign in* button"), not *where* on the screen, so the test still
  works if the layout moves.
* It **never records passwords**. Password fields are replaced by a safe reference to a password stored on the
  server.
* Simply *seeing* something on screen is not treated as proof — only the checkpoints you add become checks.

### Mode C — "Agentic exploration"

*For discovering what could be tested.*

1. Set limits: how many pages, how many actions, how deep, how many seconds.
2. Press **Start exploration**. An automatic browser visits the shop and looks around.
3. It is **read-only**: it will not log in, add to cart, place orders or change anything. Those buttons are listed
   as "blocked".
4. It only tries harmless things, such as a search, to see what the page says.
5. It proposes scenarios **based only on what it actually saw**, with screenshots as evidence, for example
   "the *Add 4K Monitor to cart* button stays disabled because it is out of stock".
6. You pick the ones you agree with, approve them, and run them.

## 6. What happens when a test runs

1. You choose approved tests and press **Run**.
2. The Studio double-checks: are they approved? still valid? pointed at an allowed website? not already running?
3. It starts the **one engine**, which opens a real Chrome-type browser (invisible) and follows each step.
4. For an order test it checks **three things independently**:
   * **The screen** — "Order confirmed, total $2598.00" is visible.
   * **The API** — asking the shop's back door for that order returns quantity 2 and total 2598.
   * **The database** — looking directly in the stored data finds the same order with the same numbers.
5. Anything the test created (like that order) is labelled with the run's ID and **removed afterwards**, so tests
   don't pile up junk or interfere with each other.
6. You get results per test and per step, plus a full report, screenshots and a "trace" (a replayable recording of
   what the browser did) for failures.

## 7. "Self-healing" — what happens when a button changes

Imagine developers rename the **Place order** button to **Complete purchase**. Most automated tests would simply
break. The Studio handles it in a careful, human-controlled way:

1. **First**, the test fails with the label **Needs review** — it does *not* pretend to pass.
2. The Studio looks at the page and finds the most likely replacement. It explains why with a score, e.g.:
   same type of control ✓, same place on the page (the checkout form) ✓, same kind of button ✓, different text ✗
   → confidence 0.68.
3. **A person decides.** On the *Locator intelligence* screen you press **Approve as alternative** (or Reject).
4. **Next run**, if the original button can't be found, the approved alternative is tried. The result says
   **Passed after approved repair** and shows exactly what was substituted — never just "Passed".
5. The test's actual checks (e.g. "total must be $2598") are **never changed** automatically.
6. Every decision is recorded and can be **rolled back**.

The Studio includes a safe switch (**Fault injection: locator-drift**) to demonstrate this without changing any
real code.

## 8. Why you can trust the results

* **No fake numbers.** Every figure on every dashboard comes from runs that really happened and are stored in the
  database.
* **Failures stay failures.** A wrong price shows as *Failed* with a diagnosis such as "application defect", plus a
  screenshot and trace.
* **Different kinds of trouble are told apart:** a real bug in the shop, a button that can't be found, a button
  that matches twice, something that was too slow, bad test data, the API or database being down, or the
  computer/browser itself failing.
* **"Didn't run" is not "failed".** If the browser couldn't even start, you see *Infrastructure error*, not a
  test failure.
* **AI suggestions can't sneak through.** Every suggestion is checked against strict rules and starts as a draft
  that a person must approve.
* **No unreviewed code is executed.** The engine only follows the checked steps using built-in, trusted actions.

## 9. Privacy and safety

* Runs entirely on **your computer**. The services only listen to your own machine (`127.0.0.1`), not the network.
* The **default AI needs no internet**. An online AI service is off by default and clearly labelled "sends data
  externally" if someone turns it on.
* Tests may only visit **allowed websites** (by default only your own computer). Anything else is blocked.
* Passwords and keys are kept on the server and appear as `[REDACTED]` in reports.
* The exploring assistant is read-only, has strict limits, and ignores instructions written inside web pages.
* Nothing is uploaded: reports, screenshots and recordings stay in the `artifacts` folder.
* This is a demonstration tool. It has no user login of its own and has not been assessed for production use.

## 10. Installing it — step by step

You need a Windows, macOS or Linux computer. These steps assume Windows and PowerShell.

1. **Install Node.js** (version 22 or newer) from <https://nodejs.org> — choose the "LTS" installer and accept the
   defaults. Node.js is the program that runs the Studio.
2. **Open PowerShell**: press the Windows key, type *PowerShell*, press Enter.
3. **Go to the project folder**:
   ```powershell
   cd C:\GitLab\demoproject
   ```
4. **Install the building blocks** (one time, a few minutes):
   ```powershell
   npm ci
   ```
5. **Install the test browser** (one time):
   ```powershell
   npx playwright install chromium
   ```

You do **not** need Docker or a separate database installation — a real database is included and starts with one
command. (Docker is supported as an option; see the technical README.)

## 11. Starting and stopping it

**Start everything with one command:**

```powershell
npm run dev:all
```

Wait until you see `Studio API listening on http://127.0.0.1:3000`. Then open in your browser:

* **The Studio:** <http://127.0.0.1:5173>
* **The Demo Shop:** <http://127.0.0.1:5173/shop/>

Demo Shop logins (practice only): `customer@demo.local` or `qa@demo.local`, password `demo-password-123`.

**Stop:** click in the PowerShell window and press **Ctrl + C**.

If you closed the window instead of pressing Ctrl + C, the database may still be running. Stop it with:

```powershell
npm run db:local:stop
```

**Start fresh** (deletes the practice data only):

```powershell
npm run db:local:reset
```

Prefer three separate windows? Run `npm run db:local`, `npm run start:api` and `npm run dev:web`, one per window.

## 12. A guided tour of every screen

First, type your name in the **Reviewer** box at the top right. Approvals are recorded under that name.

| Screen | What it is for |
| --- | --- |
| **Overview** | Home page. How many tests each mode has created, how many are approved, results so far, recent runs, things needing attention. |
| **Feature-to-test designer** | Mode A. Describe a feature, generate scenarios, review, edit, approve or reject, run. Also shows past plans. |
| **Record and replay** | Mode B. Start/stop recording, edit the timeline, add checkpoints, convert, approve, replay. |
| **Agentic exploration** | Mode C. Set limits, explore, inspect evidence and screenshots, add proposals to the repository. |
| **Test repository** | Every test from every mode. Filter by mode or approval, search, open details: versions, approval history, run history, the generated code, and export. |
| **Execution center** | Pick approved tests and run them. Options: keep test data, record video on failure, fault injection. Open any run for step-by-step results. |
| **API testing** | Send a single request to the shop's API and see the reply; list and run API tests. |
| **Test data & database** | The practice products, the test data files (CSV/JSON), and safe pre-written database checks you can try. |
| **Locator intelligence** | Repair suggestions with their reasoning; approve/reject; list of known page elements; version history and roll back. |
| **Reports & history** | Results grouped by creation mode and the full list of runs, with links to reports. |
| **AI providers** | Which assistant is active (mock / local / online), whether each is available, and whether it sends data outside. |
| **Settings** | Read-only view of allowed websites, folders and options, plus an audit trail of who did what. |

## 13. Try it yourself: five hands-on exercises

> Before starting: the Studio is running, and you've typed your name in **Reviewer**.

### Exercise 1 — Generate and run tests from a sentence (5 minutes)

1. Open **Feature-to-test designer**. Leave the example text as it is.
2. Click **Generate test plan**. About 14 scenarios appear on the left.
3. Click *"Order placed in UI is persisted with correct total"*. Read the objective and the steps. Notice the green
   rows — those are the checks.
4. Click **Approve**. Approve two or three more.
5. Scroll down and click **Run approved scenarios**.
6. Watch the run page. When it says **Completed**, expand a test to see each step, what was checked and the result.
7. Click **Playwright HTML report** to see the full technical report.

### Exercise 2 — Edit a scenario and see the safety checks (3 minutes)

1. In the designer, open any scenario. Change its name and click **Save changes** — it becomes version 2 and goes
   back to *Draft* (edited tests must be re-approved).
2. In **Steps JSON**, delete everything and type `[]`, then **Save changes**. You will get an error: the Studio
   refuses a test with no steps or no checks.
3. Click **Reject** on a scenario you don't want. It can no longer run.

### Exercise 3 — Watch self-healing (5 minutes)

1. Make sure you have run *"Order placed in UI…"* successfully once (Exercise 1).
2. Go to **Execution center**, tick that test, set **Fault injection** to *locator-drift*, click **Run selected**.
3. The result is **Needs review**. Open it to read the diagnosis.
4. Go to **Locator intelligence**. Read the proposal and its scores. Click **Approve as alternative**.
5. Run it again with *locator-drift*. The result is **Passed after approved repair**, with a note showing the
   substitution.
6. Run once more **without** drift: plain **Passed**.
7. In **Locator intelligence**, click **History** on `shop-cart/place-order` and **Roll back to v1** to reset.

### Exercise 4 — Record a test (5 minutes)

1. Open **Record and replay**, start page *Sign in*, click **Start recording**. A browser window opens.
2. In that window: type `customer@demo.local` and the password, click **Sign in**.
3. In the floating toolbar click **Assert text**, then click your name at the top of the shop.
4. Set the Wireless Mouse quantity to 2, click **Add to cart**, then click **Cart (2)**.
5. Click **Assert text**, then click the total **$59.98**.
6. Back in the Studio, click **Stop recording**. Look at the timeline — the password row says "not recorded".
7. Write an expected outcome (e.g. "Cart total is $59.98"), click **Convert and validate**, then **Approve**, then
   **Replay through shared engine**.

### Exercise 5 — Let the assistant explore (3 minutes)

1. Open **Agentic exploration**, keep the defaults, click **Start exploration**.
2. After about 10 seconds, open **Observed evidence**: pages visited, buttons it refused to press, what the search
   returned, screenshots.
3. Click **Add to repository** on *"'Add 4K Monitor to cart' stays disabled"*.
4. Follow the link, click **Approve**, then **Run this spec**. It passes, marked "C · Agent".

## 14. Understanding a test result

| Label | Meaning |
| --- | --- |
| **Passed** | Every step and every check succeeded on the first try. |
| **Passed on retry** | It failed first, then passed when tried again. Worth investigating — may be unreliable. |
| **Passed after approved repair** | It passed only because a person-approved replacement for a page element was used. |
| **Failed** | A check did not match, or something broke. Read the diagnosis. |
| **Needs review** | An element couldn't be found and a repair has been suggested. A person must decide. |
| **Infrastructure error** | The test couldn't run properly (browser, network, server). Not a verdict on the shop. |
| **Skipped / Not run** | The test or step didn't execute (e.g. an earlier step failed). Never counted as passed. |

Diagnosis categories you may see: *application defect* (probably a real bug), *locator failure* (element not
found), *ambiguous locator* (matched more than one thing), *synchronization* (too slow), *invalid test data*,
*API failure*, *database failure*, *infrastructure*, *policy violation* (tried something not allowed).

Each run also has: the **HTML report** (open in browser), a **JSON summary** (machine-readable), an **engine log**,
and, for failures, **screenshots** and **traces**.

## 15. When something goes wrong

| What you see | What to do |
| --- | --- |
| The Studio page won't load | Check the PowerShell window is still running `npm run dev:all`; start it again. |
| Red "Request failed" boxes everywhere | The database isn't running. Stop with Ctrl + C, run `npm run db:local:stop`, then `npm run dev:all`. |
| "Approve" button is greyed out | Type your name in **Reviewer** (top right), or save your edits first. |
| "Run" button is greyed out | Only approved tests can run. Approve at least one. |
| A run shows **Infrastructure error** | Open **Engine log**. If it mentions a missing browser, run `npx playwright install chromium`. |
| Drift test shows **Failed** with no suggestion | Run it once normally first, so the Studio knows what the button looked like. |
| "already executing some of these specs" | Wait for the current run to finish. |
| A message about "WIN1252" encoding | Run `npm run db:local:reset` (deletes the practice data). |
| "Port already in use" | Another copy is running. Close other PowerShell windows or restart the computer. |

## 16. What is finished and what is not

**Finished and tested:** the Demo Shop, all three creation modes, approvals and versions, the single engine,
screen + API + database checks, test-data cleanup, self-healing with approval and roll-back, CSV/JSON test data,
reports and evidence, exported test code, and every Studio screen. 54 + 39 automated checks pass.

**Built but not yet tried live on this computer:** using a real local AI model (Ollama) or an online AI service,
and running everything inside Docker.

**Not built (on purpose, for now):** user accounts for the Studio itself, testing public practice websites,
shopping carts with several different products.

Full details: [BUILD_STATUS.md](BUILD_STATUS.md).

## 17. Frequently asked questions

**Do I need to know how to code?**
No. Modes A, B and C are driven entirely from the screens. Code is generated for engineers who want it, but you
never need to read it.

**Does it use ChatGPT or send my data to the internet?**
Not by default. The built-in assistant is offline. An online service can only be used if an administrator
deliberately enables and configures it, and the screen warns you.

**Can the AI write a test that does something dangerous?**
No. Its suggestions must pass strict rules (only known, safe step types; only allowed websites; no database
commands; must contain real checks), and a person must approve every test before it can run.

**Will the tests mess up the shop's data?**
Anything a test creates is labelled with that test's ID and deleted afterwards. You can choose **Keep test data**
if you want to inspect it.

**What if the website changes?**
Tests that can't find an element will say so and suggest a fix. You decide whether to accept it. The expected
results are never changed automatically.

**Can it test our real website?**
The design supports adding more "targets", but this version is deliberately limited to the included Demo Shop and
to your own computer. Pointing it at other systems would need configuration and a safety review.

**Where are the results stored?**
In the local database and in the `artifacts` folder inside the project. Nothing is uploaded.
