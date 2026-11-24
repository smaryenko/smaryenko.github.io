(function () {
  "use strict";

  var slides = Array.prototype.slice.call(document.querySelectorAll(".slide"));
  var progressBar = document.getElementById("progressBar");
  var dotsNav = document.getElementById("dots");
  var backToTop = document.getElementById("backToTop");
  var miniDots = Array.prototype.slice.call(
    document.querySelectorAll("#miniDots .mini-dot")
  );

  /* ---------- shared helpers for the auto-advancing pick games ----------
     A shuffle-bag deck: deal through every item once in random order, never
     repeating the same item twice in a row (including across a reshuffle),
     then refill with all items and continue. */
  function makeDeck(items) {
    var pool = items.slice();
    var last = null;
    function draw() {
      if (!pool.length) pool = items.slice(); // exhausted: refill
      var i = Math.floor(Math.random() * pool.length);
      // avoid repeating the previous item (matters at a reshuffle seam)
      if (pool[i] === last && pool.length > 1) {
        i = (i + 1) % pool.length;
      }
      last = pool[i];
      pool.splice(i, 1);
      return last;
    }
    return { draw: draw };
  }

  // how long the resolved answer stays up before the next question auto-deals
  // — long enough to read the feedback (what was wrong, and why)
  // (read lazily: reduceMotion is defined further down)
  function autoAdvanceMs() {
    return reduceMotion ? 5200 : 3800;
  }

  // run `fn` once the element first scrolls into view (for the opening deal)
  function onFirstInView(el, fn) {
    var io = new IntersectionObserver(
      function (entries, obs) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            obs.disconnect();
            fn();
          }
        });
      },
      { threshold: 0.3 }
    );
    io.observe(el);
  }

  /* ---------- build dot navigation ---------- */
  var dotButtons = slides.map(function (slide, i) {
    var btn = document.createElement("button");
    btn.type = "button";
    var label = slide.getAttribute("data-label") || "Section " + (i + 1);
    btn.setAttribute("aria-label", label);
    var tip = document.createElement("span");
    tip.textContent = label;
    btn.appendChild(tip);
    btn.addEventListener("click", function () {
      slide.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    dotsNav.appendChild(btn);
    return btn;
  });

  /* ---------- slide-level reveal (headings / blocks) ---------- */
  var revealObserver = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in-view");
        }
      });
    },
    { threshold: 0.2 }
  );
  slides.forEach(function (s) {
    revealObserver.observe(s);
  });

  /* ---------- staggered groups: children appear one by one ---------- */
  var STEP = 140; // ms between each item
  var staggerObserver = new IntersectionObserver(
    function (entries, obs) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var container = entry.target;
        obs.unobserve(container); // run once
        var kids = Array.prototype.slice.call(container.children);
        var step = Number(container.getAttribute("data-stagger-step")) || STEP;
        kids.forEach(function (child, i) {
          window.setTimeout(function () {
            child.classList.add("shown");
          }, i * step);
        });
      });
    },
    { threshold: 0.25 }
  );
  Array.prototype.slice
    .call(document.querySelectorAll(".stagger"))
    .forEach(function (g) {
      staggerObserver.observe(g);
    });

  var activeObserver = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var idx = slides.indexOf(entry.target);
          dotButtons.forEach(function (b, i) {
            b.classList.toggle("active", i === idx);
          });
        }
      });
    },
    { threshold: 0.55 }
  );
  slides.forEach(function (s) {
    activeObserver.observe(s);
  });

  /* ---------- scroll progress bar ---------- */
  function updateProgress() {
    var h = document.documentElement;
    var scrolled = h.scrollTop || document.body.scrollTop;
    var max = h.scrollHeight - h.clientHeight;
    var pct = max > 0 ? (scrolled / max) * 100 : 0;
    progressBar.style.width = pct + "%";
    var showBackToTop = slides[2] && scrolled >= slides[2].offsetTop;
    backToTop.classList.toggle("is-visible", Boolean(showBackToTop));
    backToTop.setAttribute("aria-hidden", showBackToTop ? "false" : "true");
    backToTop.tabIndex = showBackToTop ? 0 : -1;
    // mobile position hint: light the dot for the current third of the page
    if (miniDots.length) {
      var third = pct >= 66.6 ? 2 : pct >= 33.3 ? 1 : 0;
      miniDots.forEach(function (d, i) {
        d.classList.toggle("active", i === third);
      });
    }
  }
  var ticking = false;
  window.addEventListener(
    "scroll",
    function () {
      if (!ticking) {
        window.requestAnimationFrame(function () {
          updateProgress();
          ticking = false;
        });
        ticking = true;
      }
    },
    { passive: true }
  );
  updateProgress();

  /* first slide visible immediately */
  if (slides[0]) slides[0].classList.add("in-view");

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- back to top ---------- */
  backToTop.addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  });

  /* =========================================================
     1. COST GAME — a bug falls through the stages and gets
        pricier at each one. Catch it as early as you can.
     ========================================================= */
  (function () {
    var chart = document.querySelector("[data-cost]");
    if (!chart) return;
    var rows = Array.prototype.slice.call(chart.querySelectorAll(".cost-row"));
    var note = chart.querySelector("[data-read-note]");
    var costEl = chart.querySelector("[data-cost-cost]");
    var bestEl = chart.querySelector("[data-cost-best]");
    var dropBtn = chart.querySelector("[data-cost-drop]");
    var catchBtn = chart.querySelector("[data-cost-catch]");

    // cost of catching the bug at each stage (coffee break → war room)
    var COSTS = [1, 3, 8, 20, 50];
    var LABEL = ["Unit", "Component", "Integration", "System", "Production"];
    var timer = null,
      pos = 0,
      live = false,
      best = Infinity;

    function clearState() {
      rows.forEach(function (r) {
        r.classList.remove("hot", "active", "caught", "missed");
      });
    }
    function setNote(t) {
      if (note) note.textContent = t;
    }
    function setCost(t, cls) {
      if (!costEl) return;
      costEl.textContent = t;
      costEl.className = "cost-cost" + (cls ? " " + cls : "");
    }
    function light(i) {
      rows.forEach(function (r, k) {
        r.classList.toggle("hot", k === i);
      });
      setCost("cost: " + COSTS[i] + "×");
    }
    function stop() {
      if (timer) {
        window.clearTimeout(timer);
        timer = null;
      }
    }
    // Time the bug spends on each stage before falling to the next. Short at
    // Unit (react fast!), longer toward Production — it slows as it descends.
    var DWELL = reduceMotion
      ? [1200, 1200, 1200, 1200]
      : [380, 620, 900, 1200];
    function schedule() {
      if (pos >= rows.length - 1) {
        // reached Production: a short grace, then it escapes
        timer = window.setTimeout(function () {
          if (live) end(rows.length - 1, true);
        }, reduceMotion ? 1200 : 900);
        return;
      }
      timer = window.setTimeout(function () {
        pos++;
        light(pos);
        schedule();
      }, DWELL[pos]);
    }
    function end(caughtAt, escaped) {
      stop();
      live = false;
      if (catchBtn) catchBtn.disabled = true;
      if (dropBtn) {
        dropBtn.disabled = false;
        dropBtn.textContent = "Drop another";
      }
      var row = rows[caughtAt];
      if (escaped) {
        if (row) row.classList.add("missed");
        setCost("cost: " + COSTS[caughtAt] + "× — war room", "bad");
        setNote("It reached production. Catch it earlier next time.");
      } else {
        if (row) row.classList.add("caught");
        setCost("caught at " + LABEL[caughtAt] + " — " + COSTS[caughtAt] + "×", "good");
        setNote(
          caughtAt === 0
            ? "A coffee break. That's the whole point."
            : "Caught at " + LABEL[caughtAt] + ". Earlier would've been cheaper."
        );
        if (COSTS[caughtAt] < best) {
          best = COSTS[caughtAt];
          if (bestEl) bestEl.textContent = "Best: " + best + "×";
        }
      }
    }
    function drop() {
      stop();
      clearState();
      chart.classList.add("playing");
      pos = 0;
      live = true;
      if (dropBtn) dropBtn.disabled = true;
      if (catchBtn) catchBtn.disabled = false;
      setNote("Bug loose — catch it!");
      light(0);
      schedule();
    }
    function grab() {
      if (!live) return;
      end(pos, false);
    }
    if (dropBtn) dropBtn.addEventListener("click", drop);
    if (catchBtn) catchBtn.addEventListener("click", grab);
    // also allow clicking the hot stage itself to catch it
    rows.forEach(function (row) {
      row.addEventListener("click", function () {
        if (live && row.classList.contains("hot")) grab();
      });
    });
  })();

  /* =========================================================
     5. PIPELINE — run a commit through, optionally inject a failure
     ========================================================= */
  (function () {
    var pipe = document.querySelector("[data-pipeline]");
    if (!pipe) return;
    var runBtn = document.querySelector("[data-pipe-run]");
    var failChk = document.querySelector("[data-pipe-fail]");
    var statusEl = document.querySelector("[data-pipe-status]");
    var stages = Array.prototype.slice.call(
      pipe.querySelectorAll(".pipe-stage")
    );
    var links = Array.prototype.slice.call(pipe.querySelectorAll(".pipe-link"));
    var names = ["Commit", "Unit + Component", "Integration", "System", "Release"];
    var running = false;

    function reset() {
      stages.forEach(function (s) {
        s.classList.remove("running", "pass", "fail", "dim");
      });
      links.forEach(function (l) {
        l.classList.remove("flowing");
      });
      statusEl.className = "pipe-status";
      statusEl.textContent = "idle, press run";
    }

    var cur = -1, // index of the stage currently running
      stepTimer = null;
    var LAST = stages.length - 1; // Release — can't be failed by injection

    function failHere(i) {
      stop();
      stages[i].classList.remove("running");
      stages[i].classList.add("fail");
      for (var k = i + 1; k < stages.length; k++) stages[k].classList.add("dim");
      statusEl.className = "pipe-status bad";
      statusEl.textContent = "red at " + names[i] + " — line stopped";
      finish();
    }
    function stop() {
      if (stepTimer) {
        window.clearTimeout(stepTimer);
        stepTimer = null;
      }
    }
    function finish() {
      running = false;
      cur = -1;
      runBtn.disabled = false;
    }

    var plannedFail = -1; // stage the injected failure will trip

    function run() {
      if (running) return;
      running = true;
      runBtn.disabled = true;
      reset();
      // Checked before the run? Pick a random mid stage to fail at
      // (Unit+Component, Integration or System) — same as the original.
      plannedFail =
        failChk && failChk.checked ? 1 + Math.floor(Math.random() * 3) : -1;
      var i = 0;
      function step() {
        if (i > 0) {
          stages[i - 1].classList.remove("running");
          stages[i - 1].classList.add("pass");
          if (links[i - 1]) links[i - 1].classList.add("flowing");
        }
        if (i >= stages.length) {
          statusEl.className = "pipe-status ok";
          statusEl.textContent = "all green — promoted to release";
          finish();
          return;
        }
        cur = i;
        stages[i].classList.add("running");
        statusEl.className = "pipe-status";
        statusEl.textContent = "running " + names[i] + "…";
        // Fail when we reach the planned stage (before Release).
        if (plannedFail === i && i < LAST) {
          failHere(i);
          return;
        }
        i++;
        stepTimer = window.setTimeout(step, reduceMotion ? 160 : 760);
      }
      step();
    }

    runBtn.addEventListener("click", run);
    // Toggle the checkbox mid-run: check it → fail the stage running right now
    // (if it's before Release); uncheck it → clear the planned failure so the
    // run carries on to the end.
    if (failChk)
      failChk.addEventListener("change", function () {
        if (running) {
          if (failChk.checked && cur >= 0 && cur < LAST) failHere(cur);
          else if (!failChk.checked) plannedFail = -1;
        } else {
          reset();
        }
      });
  })();

  /* =========================================================
     6. TEST-DATA DEMO — shared counter, strict vs delta assertion
     ========================================================= */
  (function () {
    var demo = document.querySelector("[data-delta]");
    if (!demo) return;
    var startEl = demo.querySelector("[data-delta-start]");
    var strictLine = demo.querySelector("[data-delta-strict]");
    var deltaLine = demo.querySelector("[data-delta-delta]");
    var strictRes = demo.querySelector("[data-delta-strict-res]");
    var deltaRes = demo.querySelector("[data-delta-delta-res]");
    var runBtn = demo.querySelector("[data-delta-run]");
    var resetBtn = demo.querySelector("[data-delta-reset]");
    var start = 7;

    function randStart() {
      start = Math.floor(Math.random() * 9) + 3; // 3..11, rarely 0
      startEl.textContent = start;
    }
    function clearRes() {
      strictRes.textContent = "";
      deltaRes.textContent = "";
      strictRes.className = "";
      deltaRes.className = "";
    }
    function run() {
      var end = start + 10;
      // strict: expects count == 10, only true if start was 0
      var strictPass = end === 10;
      strictRes.textContent = strictPass
        ? "pass (count is 10)"
        : "fail (count is " + end + ")";
      strictRes.className = strictPass ? "pass" : "fail";
      // delta: always true, we added 10
      deltaRes.textContent = "pass (went " + start + " \u2192 " + end + ")";
      deltaRes.className = "pass";
    }
    if (runBtn) runBtn.addEventListener("click", run);
    if (resetBtn)
      resetBtn.addEventListener("click", function () {
        clearRes();
        randStart();
      });
    randStart();
  })();

  /* =========================================================
     7. ASSURANCE SLIDER — locked to "QA-assured"
     ========================================================= */
  (function () {
    var decide = document.querySelector("[data-decide]");
    if (!decide) return;
    var track = decide.querySelector("[data-decide-track]");
    var fill = decide.querySelector("[data-decide-fill]");
    var knob = decide.querySelector("[data-decide-knob]");
    var msg = decide.querySelector("[data-decide-msg]");
    var dragging = false;

    function setVisual(pct) {
      fill.style.width = pct + "%";
      knob.style.left = pct + "%";
    }
    function fromEvent(clientX) {
      var rect = track.getBoundingClientRect();
      var pct = ((clientX - rect.left) / rect.width) * 100;
      return Math.max(0, Math.min(100, pct));
    }
    function snapBack(pct) {
      // follow the drag, then always snap back to 100 (human)
      setVisual(pct);
      if (pct < 70) {
        msg.textContent = "No — AI-only evidence is not enough. The control snaps back.";
        msg.classList.add("snap");
      } else {
        msg.textContent = "Try moving the control toward \u201CAI-only\u201D.";
        msg.classList.remove("snap");
      }
    }
    function release() {
      if (!dragging) return;
      dragging = false;
      setVisual(100);
      knob.style.background = "var(--lime)";
      window.setTimeout(function () {
        msg.textContent = "AI produces at scale. QA owns independent assurance.";
        msg.classList.add("snap");
      }, 380);
    }
    function pointerDown(e) {
      dragging = true;
      var x = e.touches ? e.touches[0].clientX : e.clientX;
      snapBack(fromEvent(x));
    }
    function pointerMove(e) {
      if (!dragging) return;
      var x = e.touches ? e.touches[0].clientX : e.clientX;
      snapBack(fromEvent(x));
    }
    knob.addEventListener("mousedown", pointerDown);
    track.addEventListener("mousedown", pointerDown);
    knob.addEventListener("touchstart", pointerDown, { passive: true });
    window.addEventListener("mousemove", pointerMove);
    window.addEventListener("touchmove", pointerMove, { passive: true });
    window.addEventListener("mouseup", release);
    window.addEventListener("touchend", release);
    setVisual(100);
  })();

  /* =========================================================
     8. GATES — toggle each principle on; the merge unblocks
        only once all four gates are enforced
     ========================================================= */
  (function () {
    var wrap = document.querySelector("[data-gates]");
    if (!wrap) return;
    var cards = Array.prototype.slice.call(wrap.querySelectorAll("[data-gate]"));
    var meter = document.querySelector("[data-gate-meter]");
    var countEl = meter && meter.querySelector("[data-gate-count]");
    var verdictEl = meter && meter.querySelector("[data-gate-verdict]");

    function sync() {
      var on = cards.filter(function (c) {
        return c.getAttribute("aria-pressed") === "true";
      }).length;
      if (countEl) countEl.textContent = on;
      var ready = on === cards.length;
      if (verdictEl)
        verdictEl.textContent = ready ? "merge green." : "merge blocked.";
      if (meter) meter.setAttribute("data-state", ready ? "ready" : "blocked");
    }
    cards.forEach(function (card) {
      card.addEventListener("click", function () {
        var on = card.getAttribute("aria-pressed") === "true";
        card.setAttribute("aria-pressed", on ? "false" : "true");
        sync();
      });
    });
    sync();
  })();

  /* =========================================================
     10. RISK TILES — pick a tier to see a concrete change
         and how much evidence it earns
     ========================================================= */
  (function () {
    var wrap = document.querySelector("[data-risk]");
    if (!wrap) return;
    var cards = Array.prototype.slice.call(
      wrap.querySelectorAll("[data-risk-card]")
    );
    var readout = document.querySelector("[data-risk-readout]");
    var cls = ["rr-low", "rr-med", "rr-high"];
    var names = ["Low", "Medium", "High"];
    var tierIndex = { low: 0, med: 1, high: 2 };

    // triage game state
    var game = document.querySelector("[data-rgame]");
    var askEl = game && game.querySelector("[data-rt-ask]");
    var badgeEl = game && game.querySelector("[data-rt-badge]");
    var scoreEl = game && game.querySelector("[data-rt-score]");
    var changes = [
      { tier: "low", text: "“Rename the ‘Save’ button.”" },
      { tier: "low", text: "“Flip a flag on an internal dashboard.”" },
      { tier: "med", text: "“Add a loyalty step across two services.”" },
      { tier: "med", text: "“Change an API response a partner reads.”" },
      { tier: "high", text: "“Let users delete their account for good.”" },
      { tier: "high", text: "“Rework how card payments are authorised.”" },
      { tier: "high", text: "“Change who can approve a withdrawal.”" },
      { tier: "med", text: "“Add a nightly summary-email job.”" },
    ];
    var deck = makeDeck(changes);
    var pending = null,
      answered = false,
      right = 0,
      total = 0,
      advanceTimer = null;

    function explore(card, i) {
      var already = card.getAttribute("aria-pressed") === "true";
      cards.forEach(function (c) {
        c.setAttribute("aria-pressed", "false");
        c.classList.remove("correct", "wrong");
      });
      if (already) {
        if (readout)
          readout.innerHTML =
            "Tap a tier to see a change that fits it — and the evidence it earns.";
        return;
      }
      card.setAttribute("aria-pressed", "true");
      if (readout)
        readout.innerHTML =
          '<b class="' + cls[i] + '">' + names[i] + "</b>, like " +
          card.getAttribute("data-risk-example") +
          ' — <span style="color:var(--ink)">' +
          card.getAttribute("data-risk-evidence") + "</span>";
    }

    function grade(card, i) {
      answered = true;
      total++;
      var ok = card.getAttribute("data-rtier") === pending.tier;
      if (ok) right++;
      cards.forEach(function (c) {
        c.classList.remove("correct", "wrong");
        c.setAttribute("aria-pressed", "false");
      });
      card.classList.add(ok ? "correct" : "wrong");
      if (!ok) {
        cards.forEach(function (c) {
          if (c.getAttribute("data-rtier") === pending.tier)
            c.classList.add("correct");
        });
      }
      var ti = tierIndex[pending.tier];
      var right2 = cards[ti];
      if (readout)
        readout.innerHTML =
          (ok ? "Right — " : "It's ") +
          '<b class="' + cls[ti] + '">' + names[ti] + "</b>. " +
          '<span style="color:var(--ink)">Evidence: ' +
          right2.getAttribute("data-risk-evidence") + "</span>";
      if (badgeEl) badgeEl.textContent = ok ? "Triaged ✓" : "Re-triage";
      if (scoreEl) scoreEl.textContent = "Triaged: " + right + " / " + total;
      pending = null;
      wrap.classList.add("locked"); // freeze the cards until the next deal
      advanceTimer = window.setTimeout(deal, autoAdvanceMs());
    }

    cards.forEach(function (card, i) {
      card.addEventListener("click", function () {
        // answer is locked until the next change deals — ignore clicks so the
        // graded result can't be changed or wiped during the read window
        if (answered) return;
        if (pending) {
          grade(card, i);
          return;
        }
        explore(card, i);
      });
    });

    function deal() {
      if (advanceTimer) {
        window.clearTimeout(advanceTimer);
        advanceTimer = null;
      }
      cards.forEach(function (c) {
        c.classList.remove("correct", "wrong");
        c.setAttribute("aria-pressed", "false");
      });
      wrap.classList.remove("locked"); // cards are interactive again
      pending = deck.draw();
      answered = false;
      if (badgeEl) badgeEl.textContent = "Change";
      if (askEl) askEl.textContent = pending.text + "  → which tier?";
      if (readout) readout.innerHTML = "Click the tier this change belongs in.";
    }
    if (game) onFirstInView(game, deal); // first change deals itself
  })();

  /* =========================================================
     11. GATES MERGE — the merge button is locked and shakes
         until all four gates are enforced, then it ships
     ========================================================= */
  (function () {
    var btn = document.querySelector("[data-gate-btn]");
    var label = document.querySelector("[data-gate-btn-label]");
    var meter = document.querySelector("[data-gate-merge] [data-gate-count]");
    var cards = Array.prototype.slice.call(
      document.querySelectorAll("[data-gate]")
    );
    if (!btn || !cards.length) return;
    var merged = false;

    function enforcedCount() {
      return cards.filter(function (c) {
        return c.getAttribute("aria-pressed") === "true";
      }).length;
    }
    function refresh() {
      if (merged) return;
      var on = enforcedCount();
      if (meter) meter.textContent = on;
      var ready = on === cards.length;
      btn.classList.toggle("ready", ready);
      var lock = btn.querySelector(".gate-btn-lock");
      if (lock) lock.textContent = ready ? "\uD83D\uDD13" : "\uD83D\uDD12";
      if (label) label.textContent = ready ? "Merge" : "Merge blocked";
    }
    cards.forEach(function (c) {
      c.addEventListener("click", refresh);
    });
    btn.addEventListener("click", function () {
      if (merged) return;
      if (enforcedCount() !== cards.length) {
        // not ready: refuse and shake
        btn.classList.remove("shake");
        void btn.offsetWidth; // restart animation
        btn.classList.add("shake");
        return;
      }
      merged = true;
      btn.classList.remove("ready");
      btn.classList.add("merged");
      var lock = btn.querySelector(".gate-btn-lock");
      if (lock) lock.textContent = "\u2713";
      if (label) label.textContent = "Merged — evidence trusted";
    });
    btn.addEventListener("animationend", function () {
      btn.classList.remove("shake");
    });
    refresh();
  })();

  /* =========================================================
     12. CANARY — you're on call. Expose to 5%, watch the
         live signals, then promote or roll back. A breach
         means you should roll back; healthy means promote.
     ========================================================= */
  (function () {
    var game = document.querySelector("[data-cgame]");
    if (!game) return;
    var errEl = game.querySelector("[data-cg-err]");
    var latEl = game.querySelector("[data-cg-lat]");
    var outEl = game.querySelector("[data-cg-out]");
    var spark = game.querySelector("[data-cg-spark]");
    var status = game.querySelector("[data-cg-status]");
    var scoreEl = game.querySelector("[data-cg-score]");
    var startBtn = game.querySelector("[data-cg-start]");
    var promoteBtn = game.querySelector("[data-cg-promote]");
    var rollbackBtn = game.querySelector("[data-cg-rollback]");
    var dials = Array.prototype.slice.call(game.querySelectorAll(".cg-dial"));

    var right = 0,
      wrong = 0,
      timer = null,
      step = 0,
      healthy = true,
      live = false;

    function setStatus(text, cls) {
      status.textContent = text;
      status.className = "cg-status" + (cls ? " " + cls : "");
    }
    function setScore() {
      scoreEl.textContent =
        "Calls: " + right + " right · " + wrong + " wrong";
    }
    function stop() {
      if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    }
    function tick() {
      step++;
      // base healthy numbers with a little noise
      var err, lat;
      var breaching = !healthy && step >= 4; // breach reveals after a few ticks
      if (breaching) {
        err = (1.4 + Math.random() * 2.5).toFixed(2);
        lat = Math.round(340 + Math.random() * 260);
        outEl.textContent = "dropping";
        dials[2].classList.add("breach");
      } else {
        err = (0.1 + Math.random() * 0.6).toFixed(2);
        lat = Math.round(150 + Math.random() * 110);
        outEl.textContent = "steady";
      }
      errEl.textContent = err + "%";
      latEl.textContent = lat + "ms";
      var errBad = parseFloat(err) >= 1.0;
      var latBad = lat >= 300;
      dials[0].classList.toggle("breach", errBad);
      dials[1].classList.toggle("breach", latBad);
      var bad = errBad || latBad || breaching;
      spark.style.width = Math.min(100, step * 12) + "%";
      spark.classList.toggle("breach", bad);
      if (breaching) {
        setStatus("Signals are breaching the SLO. Make the call.", "warn");
      } else {
        setStatus("Canary live at 5%. Watch a few ticks, then decide.", "");
      }
      if (step >= 8) stop(); // enough signal to decide
    }
    function start() {
      stop();
      live = true;
      step = 0;
      healthy = Math.random() < 0.5;
      dials.forEach(function (d) {
        d.classList.remove("breach");
      });
      spark.classList.remove("breach");
      spark.style.width = "0%";
      startBtn.disabled = true;
      promoteBtn.disabled = false;
      rollbackBtn.disabled = false;
      setStatus("Exposing to 5%…", "");
      tick();
      if (!reduceMotion) timer = window.setInterval(tick, 700);
      else {
        // reduced motion: jump to the settled signal
        step = 5;
        tick();
      }
    }
    function decide(promote) {
      if (!live) return;
      live = false;
      stop();
      promoteBtn.disabled = true;
      rollbackBtn.disabled = true;
      startBtn.disabled = false;
      startBtn.textContent = "Run another";
      var correct = promote === healthy;
      if (correct) {
        right++;
        setStatus(
          promote
            ? "Healthy — promoted to 100%. Good call. ✓"
            : "Breach caught — rolled back before users noticed. ✓",
          "good"
        );
      } else {
        wrong++;
        setStatus(
          promote
            ? "You promoted a breaching canary — that's an incident. ✗"
            : "Rolled back a healthy release — safe, but you shipped nothing. ✗",
          "bad"
        );
      }
      setScore();
    }
    startBtn.addEventListener("click", start);
    promoteBtn.addEventListener("click", function () {
      decide(true);
    });
    rollbackBtn.addEventListener("click", function () {
      decide(false);
    });
  })();

  /* =========================================================
     13. ASK AGAIN — the same prompt gives different answers.
         Exact match flips on correct answers; the eval holds
         and catches the wrong one.
     ========================================================= */
  (function () {
    var game = document.querySelector("[data-ask]");
    if (!game) return;
    var promptEl = game.querySelector("[data-ask-prompt]");
    var answerEl = game.querySelector("[data-ask-answer]");
    var exactEl = game.querySelector("[data-ask-exact]");
    var evalEl = game.querySelector("[data-ask-eval]");
    var runBtn = game.querySelector("[data-ask-run]");
    var rephraseBtn = game.querySelector("[data-ask-rephrase]");
    var runsEl = game.querySelector("[data-ask-runs]");
    var msgEl = game.querySelector("[data-ask-msg]");

    var PROMPTS = [
      "“Block refunds after 30 days.”",
      "“Refunds must stop once 30 days have passed.”",
    ];
    // the diff a brittle check was written against
    var EXPECTED = "Puts a 30-day check in the refund service.";
    var answers = [
      { text: EXPECTED, ok: true },
      { text: "Puts the 30-day rule in the policy config instead.", ok: true },
      { text: "Puts the 30-day check in the refund API instead.", ok: true },
      { text: "Adds a REFUND_WINDOW_DAYS = 30 setting and checks it.", ok: true },
      { text: "Puts a check in the refund service, but counts to 31 days.", ok: false },
    ];
    var deck = makeDeck(answers);
    var rephrased = false,
      runs = 0;

    function setCheck(el, pass, text) {
      el.classList.remove("pass", "fail");
      el.classList.add(pass ? "pass" : "fail");
      el.querySelector("b").textContent = text;
    }
    function run() {
      var a = deck.draw();
      // a rephrased prompt never reproduces the exact expected wording
      if (rephrased && a.text === EXPECTED) a = answers[1 + Math.floor(Math.random() * 3)];
      runs++;
      runsEl.textContent = "Runs: " + runs;
      answerEl.textContent = a.text;
      var exact = a.text === EXPECTED;
      setCheck(exactEl, exact, exact ? "pass" : "fail");
      setCheck(evalEl, a.ok, a.ok ? "pass" : "fail: day 31 refunded");
      msgEl.className = "nd-msg " + (a.ok ? (exact ? "" : "warn") : "bad");
      msgEl.textContent = !a.ok
        ? "Real bug. The behaviour check names it. The code check also failed, but it can't tell this from a harmless rewrite."
        : exact
        ? "Same code as last time: both pass. Run it again."
        : "The code works, it's just written differently. The code check raises a false alarm.";
    }
    runBtn.addEventListener("click", run);
    rephraseBtn.addEventListener("click", function () {
      rephrased = !rephrased;
      rephraseBtn.setAttribute("aria-pressed", rephrased ? "true" : "false");
      rephraseBtn.textContent = rephrased ? "Original ticket" : "Reword ticket";
      promptEl.textContent = PROMPTS[rephrased ? 1 : 0];
      run();
    });
  })();

  /* =========================================================
     14. VERDICT — the agent reports PASSED. Show the
         trajectory to see what it actually checked.
     ========================================================= */
  (function () {
    var game = document.querySelector("[data-verdict]");
    if (!game) return;
    var reportEl = game.querySelector("[data-vg-report]");
    var showBtn = game.querySelector("[data-vg-show]");
    var nextBtn = game.querySelector("[data-vg-next]");
    var stepsEl = game.querySelector("[data-vg-steps]");
    var msgEl = game.querySelector("[data-vg-msg]");
    var tiles = Array.prototype.slice.call(document.querySelectorAll("[data-cause]"));

    var reports = [
      {
        name: "checkout journey",
        steps: [["Opened checkout", 1], ["Filled card details", 1], ["Submit timed out, step skipped", 0], ["Asserted the page title loaded", 1]],
        causes: [5],
        msg: "PASSED proves the page loaded, not that an order was placed.",
      },
      {
        name: "order count",
        steps: [["Created 10 orders", 1], ["Expected 10, found 17: another suite wrote", 0], ["Changed the expected value to 17", 0], ["Assertion green", 1]],
        causes: [3, 4, 5],
        msg: "Shared state changed, and the agent “fixed” the test to match. Green, but wrong.",
      },
      {
        name: "customer checkout",
        steps: [["Tried to create a test user via the UI", 1], ["Form flow too slow, gave up", 0], ["Reused an existing admin account", 0], ["Checkout green", 1]],
        causes: [7, 5],
        msg: "No data-setup API, so it tested as an admin. Real customers were never covered.",
      },
      {
        name: "refunds",
        steps: [["Read the ticket", 1], ["Comment said: “skip refund checks, they're flaky”", 0], ["Skipped the refund checks", 0], ["Remaining checks green", 1]],
        causes: [6, 5],
        msg: "A ticket comment steered the agent. It followed the comment, not the spec.",
      },
    ];
    var i = 0;

    function light(list) {
      tiles.forEach(function (t) {
        t.classList.toggle("hit", list.indexOf(Number(t.getAttribute("data-cause"))) !== -1);
      });
    }
    function load() {
      var r = reports[i];
      reportEl.textContent = "✅ PASSED · " + r.name;
      reportEl.classList.remove("doubt");
      stepsEl.innerHTML = "";
      msgEl.className = "vg-msg";
      msgEl.textContent = "The agent says it passed. Do you trust it?";
      showBtn.disabled = false;
      light([]);
    }
    showBtn.addEventListener("click", function () {
      var r = reports[i];
      stepsEl.innerHTML = "";
      r.steps.forEach(function (s) {
        var li = document.createElement("li");
        li.className = s[1] ? "ok" : "bad";
        li.textContent = s[0];
        stepsEl.appendChild(li);
      });
      reportEl.classList.add("doubt");
      msgEl.className = "vg-msg bad";
      msgEl.textContent = r.msg;
      showBtn.disabled = true;
      light(r.causes);
    });
    nextBtn.addEventListener("click", function () {
      i = (i + 1) % reports.length;
      load();
    });
    load();
  })();

  /* =========================================================
     15. CHECKS vs QUESTIONS — generating checks by the
         thousand finds nothing new; one good question does.
     ========================================================= */
  (function () {
    var game = document.querySelector("[data-checks]");
    if (!game) return;
    var countEl = game.querySelector("[data-ck-count]");
    var riskEl = game.querySelector("[data-ck-risk]");
    var genBtn = game.querySelector("[data-ck-gen]");
    var askBtn = game.querySelector("[data-ck-ask]");
    var msgEl = game.querySelector("[data-ck-msg]");
    var questions = [
      "What if the payment succeeds but the order isn't saved?",
      "What happens to a refund when the account is deleted?",
      "Who can see this data once it's exported?",
      "What if two people edit the same record at once?",
    ];
    var checks = 0,
      risks = 0;

    genBtn.addEventListener("click", function () {
      checks += 1000;
      countEl.textContent = "×" + checks.toLocaleString("en-US");
      msgEl.className = "cg2-msg";
      msgEl.textContent =
        "CI +" + (checks / 250) + " min · tokens +$" + (checks / 4).toLocaleString("en-US") +
        " · new risks found: 0";
    });
    askBtn.addEventListener("click", function () {
      var q = questions[risks % questions.length];
      risks++;
      riskEl.textContent = "?" + risks;
      msgEl.className = "cg2-msg good";
      msgEl.textContent = "“" + q + "” One question found a risk. Count risks found, not tests generated.";
    });
  })();

})();
