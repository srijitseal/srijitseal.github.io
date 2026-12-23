/* Behaviour of the pages. Everything is readable without it. */
(function () {
  "use strict";
  var all = function (selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); };

  // Talks: a talk counts as upcoming until its end date has passed. The page
  // is built once a week at least, and this keeps the label right in between.
  var today = new Date();
  var stamp = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  all(".talk[data-end]").forEach(function (talk) {
    var done = talk.getAttribute("data-explicit") === "completed" || talk.getAttribute("data-end") < stamp;
    talk.querySelector("[data-status-label]").textContent = done ? "" : "Upcoming";
  });

  // Long lists show their first entries and a button for the rest.
  all("[data-limit]").forEach(function (list) {
    var items = all(":scope > li", list), limit = +list.dataset.limit;
    if (items.length <= limit + 1) return;
    items.slice(limit).forEach(function (item) { item.classList.add("later"); });
    list.classList.add("clipped");
    var button = document.createElement("button");
    button.type = "button"; button.className = "more";
    var label = function () { button.textContent = list.classList.contains("clipped") ? "Show all " + items.length + " " + list.dataset.noun : "Show fewer"; };
    label();
    button.addEventListener("click", function () {
      list.classList.toggle("clipped"); label();
      if (list.classList.contains("clipped")) list.closest("section").scrollIntoView();
    });
    list.after(button);
    list.moreButton = button;
  });

  // Publications: search, topic and year.
  var form = document.querySelector("[data-filters]"), list = document.getElementById("pub-list");
  if (form && list) {
    var status = document.querySelector("[data-status]"), pubs = all(".pub", list);
    var apply = function () {
      var words = form.elements.q.value.toLowerCase().split(/\s+/).filter(Boolean);
      var topic = form.elements.topic.value, year = form.elements.year.value, shown = 0;
      var active = !!(words.length || topic || year);
      pubs.forEach(function (item) {
        var ok = (!topic || item.dataset.tags.split(" ").indexOf(topic) !== -1) && (!year || item.dataset.year === year)
          && words.every(function (word) { return item.dataset.search.indexOf(word) !== -1; });
        item.hidden = !ok; if (ok) shown += 1;
      });
      list.classList.toggle("searching", active);
      if (list.moreButton) list.moreButton.hidden = active;
      status.hidden = !active;
      status.textContent = shown ? shown + " of " + pubs.length + " publications" : "No publications match. Try another word, topic or year.";
    };
    form.addEventListener("input", apply);
    form.addEventListener("submit", function (event) { event.preventDefault(); });
    // Links from the previous site: /?paper=PKSmart goes to that paper, and ?q=, ?topic= and ?year= set the search.
    var params = new URLSearchParams(location.search), set = false;
    ["q", "topic", "year"].forEach(function (key) { if (params.get(key)) { form.elements[key].value = params.get(key); set = true; } });
    if (set) apply();
    var goTo = function (id) {
      var paper = document.getElementById(id);
      if (!paper || !paper.classList.contains("pub")) return false;
      form.reset(); apply();
      list.classList.remove("clipped"); if (list.moreButton) list.moreButton.hidden = true;
      all(".is-target", list).forEach(function (other) { other.classList.remove("is-target"); });
      paper.classList.add("is-target"); paper.scrollIntoView({ block: "center" });
      return true;
    };
    document.addEventListener("paper", function (event) { goTo(event.detail); });
    if (params.get("paper")) {
      window.addEventListener("load", function () { goTo(params.get("paper")); });
    } else if (set) window.addEventListener("load", function () { document.getElementById("publications").scrollIntoView(); });
  }

  // Copy buttons for citations and the media kit.
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-copy]");
    if (!button) return;
    var label = button.dataset.label || (button.dataset.label = button.textContent);
    navigator.clipboard.writeText(button.dataset.copy).then(function () {
      button.textContent = "Copied";
      setTimeout(function () { button.textContent = label; }, 1400);
    }, function () { window.prompt("Copy the text", button.dataset.copy); });
  });

  // The figure of a paper follows the pointer while it is over the title.
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches && document.querySelector("[data-fig]")) {
    var peek = document.createElement("div"), picture = new Image(), x = 0, y = 0, px = 0, py = 0, frame = 0, still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    peek.className = "peek"; peek.setAttribute("aria-hidden", "true"); picture.alt = ""; peek.appendChild(picture); document.body.appendChild(peek);
    picture.onload = function () { if (peek.dataset.want) peek.classList.add("on"); };
    var place = function () {
      frame = 0;
      px += (x - px) * (still ? 1 : 0.2); py += (y - py) * (still ? 1 : 0.2);
      peek.style.transform = "translate(" + px.toFixed(1) + "px," + py.toFixed(1) + "px)";
      if (Math.abs(x - px) + Math.abs(y - py) > 0.4) frame = requestAnimationFrame(place);
    };
    document.addEventListener("pointermove", function (event) {
      var link = event.target.closest && event.target.closest("[data-fig] > a, [data-fig] .what a");
      var fig = link ? link.closest("[data-fig]").dataset.fig : "";
      if (fig !== (peek.dataset.want || "")) {
        peek.dataset.want = fig; peek.classList.remove("on");
        if (fig) { if (picture.getAttribute("src") === fig) peek.classList.add("on"); else picture.src = fig; }
      }
      if (!fig) return;
      var box = peek.getBoundingClientRect();
      x = Math.min(event.clientX + 22, innerWidth - 300); y = Math.min(event.clientY + 20, innerHeight - box.height - 12);
      if (!peek.classList.contains("on")) { px = x; py = y; }
      if (!frame) frame = requestAnimationFrame(place);
    }, { passive: true });
    window.addEventListener("scroll", function () { peek.dataset.want = ""; peek.classList.remove("on"); }, { passive: true });
  }

  // The close-up of the cells, opened from the globe.
  var closer = document.getElementById("closer");
  if (closer) {
    closer.addEventListener("field", function (event) {
      var viewer = document.getElementById("lab-viewer"), id = event.detail;
      var button = closer.querySelector('button[data-field="' + id + '"]');
      if (viewer.classList.contains("booted")) { button.click(); return; }
      viewer.setAttribute("data-field", id);
      all("button[data-field]", closer).forEach(function (other) { other.setAttribute("aria-pressed", String(other === button)); });
    });
    closer.addEventListener("click", function (event) { if (event.target === closer) closer.close(); });
  }

  // Search over the whole site, opened with the button, with "/" or with Command or Control and K.
  var palette = document.getElementById("palette");
  if (palette) {
    var root = document.body.dataset.root || "", input = palette.querySelector("input"), results = palette.querySelector("ul"), index = null, chosen = 0, found = [];
    var mac = /Mac|iPhone|iPad/.test(navigator.platform);
    var key = document.querySelector("[data-find] kbd"); if (key) key.textContent = mac ? "⌘K" : "Ctrl K";
    var plain = function (value) { return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); };
    var load = function () {
      if (index) return Promise.resolve();
      var here = document.getElementById("search-data");
      return (here ? Promise.resolve(JSON.parse(here.textContent)) : fetch(root + "search.json").then(function (r) { return r.json(); })).then(function (items) {
        index = items.map(function (item) { item.find = plain([item.k, item.t, item.s, item.x].join(" ")); item.head = plain(item.t); return item; });
      });
    };
    var draw = function () {
      var words = plain(input.value).split(/\s+/).filter(Boolean);
      found = (index || []).filter(function (item) { return words.length ? words.every(function (w) { return item.find.indexOf(w) >= 0; }) : item.k === "Page" || item.k === "Tool"; });
      if (words.length) found = found.map(function (item, n) { return { item: item, n: n, score: words.reduce(function (sum, w) { return sum + (item.head.indexOf(w) === 0 ? 3 : item.head.indexOf(w) > 0 ? 2 : 0); }, item.k === "Page" ? 2 : 0) }; }).sort(function (a, b) { return b.score - a.score || a.n - b.n; }).map(function (x) { return x.item; });
      if (!words.length || "surprise me with a random paper".indexOf(words.join(" ")) >= 0) found.unshift({ k: "Try", t: "Surprise me with a random paper", random: true });
      found = found.slice(0, 40); chosen = 0; results.textContent = "";
      found.forEach(function (item, n) {
        var li = document.createElement("li"), a = document.createElement("a"), kind = document.createElement("span"), text = document.createElement("span");
        li.setAttribute("role", "option"); li.id = "found-" + n; kind.className = "kind"; kind.textContent = item.k; text.textContent = item.t;
        if (item.s) { var small = document.createElement("small"); small.textContent = item.s; text.appendChild(small); }
        a.tabIndex = -1; a.href = item.random ? "#publications" : /^(https?:|mailto:|#)/.test(item.u) ? item.u : root + item.u; a.append(kind, text); li.appendChild(a); results.appendChild(li);
        a.addEventListener("click", function (event) {
          var paper = item.random ? index.filter(function (x) { return x.k === "Paper"; }) : null;
          if (paper) item = paper[Math.floor(Math.random() * paper.length)];
          var id = item.k === "Paper" && /paper=(.+)$/.exec(item.u || "");
          palette.close();
          if (id && document.getElementById("pub-list")) { event.preventDefault(); document.dispatchEvent(new CustomEvent("paper", { detail: id[1] })); }
          else if (paper) { event.preventDefault(); location.href = root + item.u; }
        });
        li.addEventListener("pointermove", function () { if (chosen !== n) { chosen = n; mark(); } });
      });
      if (!found.length) { var none = document.createElement("li"); none.className = "none"; none.textContent = "Nothing found. Try a shorter word."; results.appendChild(none); }
      mark();
    };
    var mark = function (scroll) {
      all('[role="option"]', results).forEach(function (li, n) { li.setAttribute("aria-selected", String(n === chosen)); if (scroll && n === chosen) li.scrollIntoView({ block: "nearest" }); });
      input.setAttribute("aria-activedescendant", found.length ? "found-" + chosen : "");
    };
    var open = function () { if (palette.open) return; palette.showModal(); input.value = ""; load().then(draw, function () { results.textContent = "The search could not be loaded."; }); };
    all("[data-find]").forEach(function (b) { b.addEventListener("click", open); });
    input.addEventListener("input", draw);
    input.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (found.length) { chosen = (chosen + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length; mark(true); } }
      if (event.key === "Enter") { event.preventDefault(); var a = results.querySelector('[aria-selected="true"] a'); if (a) a.click(); }
    });
    palette.addEventListener("click", function (event) { if (event.target === palette) palette.close(); });
    document.addEventListener("keydown", function (event) {
      var typing = /INPUT|SELECT|TEXTAREA/.test(event.target.tagName);
      if ((event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing)) { event.preventDefault(); if (palette.open) palette.close(); else open(); }
    });
  }

  // The timeline on the CV page: the line fills in with the scroll, and a dot says what it is.
  var path = document.querySelector("[data-path]");
  if (path) {
    var steps = all(".year", path), rail = path.querySelector(".rail"), fill = rail.querySelector("i");
    path.classList.add("live");
    var follow = function () {
      var line = innerHeight * 0.72, box = rail.getBoundingClientRect();
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) line = innerHeight;
      fill.style.transform = "scaleY(" + Math.max(0, Math.min(1, (line - box.top) / box.height)) + ")";
      steps.forEach(function (step) { if (step.getBoundingClientRect().top + 18 < line) step.classList.add("on"); });
    };
    addEventListener("scroll", follow, { passive: true }); addEventListener("resize", follow); follow();
    all("summary", path).forEach(function (summary) {
      var sum = summary.querySelector("[data-sum]"), count = sum.textContent;
      all("b", summary).forEach(function (dot, n) { dot.style.transitionDelay = Math.min(n * 22, 700) + "ms"; });
      summary.addEventListener("pointerover", function (event) { if (event.pointerType !== "touch") sum.textContent = event.target.dataset.t || count; });
      summary.addEventListener("pointerleave", function () { sum.textContent = count; });
    });
  }

  // The skyline: point at a landmark, or tap it, to see what it is and which city it is in.
  var skyline = document.querySelector(".skyline");
  if (skyline) {
    var label = skyline.querySelector(".skyline-label"), current = null;
    var name = function (mark) {
      if (mark === current) return;
      if (current) current.classList.remove("on");
      current = mark; label.hidden = !mark;
      if (!mark) return;
      mark.classList.add("on");
      var strong = document.createElement("strong"); strong.textContent = mark.dataset.name;
      label.replaceChildren(strong, mark.dataset.city);
      var area = skyline.getBoundingClientRect(), box = mark.querySelector(".hit").getBoundingClientRect();
      var x = box.left - area.left + (box.width - label.offsetWidth) / 2;
      label.style.left = Math.max(0, Math.min(area.width - label.offsetWidth, x)) + "px";
      label.style.top = box.top - area.top - label.offsetHeight - 6 + "px";
    };
    skyline.addEventListener("pointerover", function (event) { name(event.target.closest("g")); });
    skyline.addEventListener("pointerleave", function (event) { if (event.pointerType !== "touch") name(null); });
    document.addEventListener("pointerdown", function (event) { if (!skyline.contains(event.target)) name(null); });
  }

  // A link to something inside a folded or shortened part opens that part first.
  function reveal() {
    var target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!target) return;
    var fold = target.closest("details"); if (fold) fold.open = true;
    if (target.classList.contains("later")) { target.parentNode.classList.remove("clipped"); target.scrollIntoView(); }
  }
  window.addEventListener("hashchange", reveal); reveal();
})();
