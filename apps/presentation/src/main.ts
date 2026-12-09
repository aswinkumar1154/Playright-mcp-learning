import "./style.css";
import { initAssistant } from "./assistant";
import { studio } from "./api";
import { h } from "./dom";
import * as W from "./widgets";

const slides = Array.from(document.querySelectorAll<HTMLElement>(".slide"));
const progress = document.getElementById("progress")!;
const counter = document.getElementById("counter")!;
const titleEl = document.getElementById("slide-title")!;
const overview = document.getElementById("overview")!;
const help = document.getElementById("help")!;
const toastEl = document.getElementById("toast")!;
const laser = document.getElementById("laser")!;
let index = 0;

const toast: W.Toast = (msg) => {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  window.setTimeout(() => toastEl.classList.remove("show"), 2200);
};

// ---------------------------------------------------------------- navigation
const fragments = (s: HTMLElement) => Array.from(s.querySelectorAll<HTMLElement>(".fragment"));

function show(n: number, revealAll = false) {
  index = Math.max(0, Math.min(slides.length - 1, n));
  slides.forEach((s, i) => {
    s.classList.toggle("active", i === index);
    s.setAttribute("aria-hidden", String(i !== index));
  });
  const slide = slides[index];
  fragments(slide).forEach((f) => f.classList.toggle("visible", revealAll));
  counter.textContent = `${index + 1} / ${slides.length}`;
  titleEl.textContent = slide.dataset.title ?? "";
  progress.style.width = `${((index + 1) / slides.length) * 100}%`;
  history.replaceState(null, "", `#${index + 1}`);
  slide.dispatchEvent(new CustomEvent("slide:enter"));
  slide.querySelector<HTMLElement>("h1, h2")?.focus({ preventScroll: true });
}

function next() {
  const hidden = fragments(slides[index]).find((f) => !f.classList.contains("visible"));
  if (hidden) hidden.classList.add("visible");
  else show(index + 1);
}

function prev() {
  const visible = fragments(slides[index]).filter((f) => f.classList.contains("visible"));
  if (visible.length) visible[visible.length - 1].classList.remove("visible");
  else show(index - 1, true);
}

const goTo = (title: string) => {
  const i = slides.findIndex((s) => s.dataset.title === title);
  if (i >= 0) show(i, true);
};

// ---------------------------------------------------------------- overview grid
function toggleOverview(on = overview.hidden) {
  overview.hidden = !on;
  if (!on) return;
  overview.replaceChildren(
    h("h2", {}, "All slides"),
    h(
      "div",
      { class: "ov-grid" },
      ...slides.map((s, i) =>
        h(
          "button",
          { class: `ov-card ${i === index ? "current" : ""}`, onclick: () => (toggleOverview(false), show(i, true)) },
          h("span", { class: "ov-num" }, String(i + 1)),
          h("strong", {}, s.dataset.title ?? ""),
          s.querySelector(".live-k") ? h("span", { class: "chip live" }, "live") : null
        )
      )
    )
  );
  overview.querySelector<HTMLElement>(".current")?.focus();
}

// ---------------------------------------------------------------- timer
let elapsed = 0;
let running = false;
const timerEl = document.getElementById("timer")!;
window.setInterval(() => {
  if (!running) return;
  elapsed++;
  timerEl.textContent = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
}, 1000);
timerEl.addEventListener("click", () => (running = !running));

// ---------------------------------------------------------------- laser pointer
let laserOn = false;
document.addEventListener("mousemove", (e) => {
  if (!laserOn) return;
  laser.style.transform = `translate(${e.clientX - 9}px, ${e.clientY - 9}px)`;
});
function toggleLaser() {
  laserOn = !laserOn;
  laser.classList.toggle("on", laserOn);
  document.body.classList.toggle("laser-mode", laserOn);
}

// ---------------------------------------------------------------- live status
const statusEl = document.getElementById("live-status")!;
async function refreshStatus() {
  try {
    const health = (await fetch("/health").then((r) => r.json())) as { status: string; database: string };
    const prov = await studio<{ selected: string }>("/ai/providers");
    statusEl.className = `live-status ${health.status === "ok" ? "ok" : "warn"}`;
    statusEl.textContent = `● Studio ${health.status} · DB ${health.database} · AI ${prov.selected}`;
  } catch {
    statusEl.className = "live-status off";
    statusEl.textContent = "○ Studio offline — live slides disabled (npm run dev:all)";
  }
}
refreshStatus();
window.setInterval(refreshStatus, 15000);

// ---------------------------------------------------------------- counters
for (const s of slides) {
  s.addEventListener("slide:enter", () => {
    s.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
      const target = Number(el.dataset.count);
      const suffix = el.dataset.suffix ?? "";
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / 900);
        el.textContent = `${Math.round(target * (1 - Math.pow(1 - p, 3)))}${suffix}`;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  });
}

// ---------------------------------------------------------------- copy-to-clipboard blocks
document.querySelectorAll<HTMLElement>("pre.copy").forEach((pre) => {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pre.innerText);
      toast("Copied to clipboard");
    } catch {
      toast("Copy not permitted by the browser");
    }
  };
  pre.addEventListener("click", copy);
  pre.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), copy()));
});

// ---------------------------------------------------------------- widgets
const WIDGETS: Record<string, (el: HTMLElement) => void> = {
  glossary: W.glossary,
  architecture: W.architecture,
  "mode-a": (el) => W.modeA(el, toast),
  recorder: (el) => W.recorder(el, toast),
  explorer: W.explorer,
  pipeline: W.pipeline,
  confidence: W.confidence,
  healing: (el) => W.healing(el, toast),
  quiz: W.quiz,
  providers: W.providers,
  dashboard: W.dashboard,
  tour: W.tour
};
document.querySelectorAll<HTMLElement>("[data-widget]").forEach((el) => WIDGETS[el.dataset.widget!]?.(el));
slides.forEach((s) => s.querySelector<HTMLElement>("h1, h2")?.setAttribute("tabindex", "-1"));

const assistant = initAssistant({ goTo, slideTitles: () => slides.map((s) => s.dataset.title ?? "") });

// ---------------------------------------------------------------- controls
document.getElementById("next")!.addEventListener("click", next);
document.getElementById("prev")!.addEventListener("click", prev);
document.getElementById("overview-btn")!.addEventListener("click", () => toggleOverview());
document.getElementById("help-btn")!.addEventListener("click", () => (help.hidden = false));
document.getElementById("help-close")!.addEventListener("click", () => (help.hidden = true));
const notesBtn = document.getElementById("notes-btn")!;
const toggleNotes = () => notesBtn.setAttribute("aria-pressed", String(document.body.classList.toggle("show-notes")));
notesBtn.addEventListener("click", toggleNotes);

document.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (e.target as HTMLElement).isContentEditable) {
    if (e.key === "Escape") (e.target as HTMLElement).blur();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k === "Escape") {
    overview.hidden = true;
    help.hidden = true;
    assistant.open(false);
    if (laserOn) toggleLaser();
    return;
  }
  if (["ArrowRight", "PageDown", " "].includes(k)) {
    if (k === " " && tag === "BUTTON") return;
    e.preventDefault();
    next();
  } else if (["ArrowLeft", "PageUp"].includes(k)) {
    e.preventDefault();
    prev();
  } else if (k === "Home") show(0);
  else if (k === "End") show(slides.length - 1);
  else if (k === "o" || k === "O") toggleOverview();
  else if (k === "n" || k === "N") toggleNotes();
  else if (k === "a" || k === "A") {
    e.preventDefault();
    assistant.open();
  } else if (k === "l" || k === "L") toggleLaser();
  else if (k === "t" || k === "T") running = !running;
  else if (k === "r" || k === "R") {
    elapsed = 0;
    timerEl.textContent = "00:00";
  } else if (k === "f" || k === "F") {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => toast("Full screen not available"));
  } else if (k === "p" || k === "P") window.print();
  else if (k === "?") help.hidden = !help.hidden;
});

let touchX: number | null = null;
document.getElementById("deck")!.addEventListener("touchstart", (e) => (touchX = e.touches[0].clientX), { passive: true });
document.getElementById("deck")!.addEventListener("touchend", (e) => {
  if (touchX === null) return;
  const d = e.changedTouches[0].clientX - touchX;
  if (Math.abs(d) > 60) (d < 0 ? next : prev)();
  touchX = null;
});

show((parseInt(location.hash.slice(1), 10) || 1) - 1, true);
