/* Guess the treatment: two real pictures, one of treated cells and one of the control.
   Each picture is a quarter of a field of view, turned at random, so that a round does
   not look the same twice. Nothing in the pictures is changed. */
(function () {
  "use strict";
  var DATA = JSON.parse(document.getElementById("game-data").textContent), box = document.querySelector("[data-game]");
  if (!DATA.control.length || !DATA.treated.length) return;
  var pair = box.querySelector("[data-pair]"), answer = box.querySelector("[data-answer]"), score = box.querySelector("[data-score]"), ask = box.querySelector("[data-ask]");
  var question = ask.textContent, order, round, right, cut, control, done;
  var any = function (n) { return Math.floor(Math.random() * n); };
  var shuffle = function (list) { list = list.slice(); for (var i = list.length - 1; i > 0; i--) { var j = any(i + 1), t = list[i]; list[i] = list[j]; list[j] = t; } return list; };
  var el = function (tag, name, text) { var e = document.createElement(tag); if (name) e.className = name; if (text) e.textContent = text; return e; };

  function card(field, corner, treated) {
    var button = el("button", "guess"), view = el("span", "view"), art = el("i"), tag = el("span", "tag", treated ? field.name : "Control, " + field.name);
    button.type = "button"; button.setAttribute("aria-label", "Picture " + (pair.children.length + 1));
    art.style.backgroundImage = 'url("' + field.image + '")';
    art.style.backgroundPosition = (corner % 2 ? "100%" : "0") + " " + (corner > 1 ? "100%" : "0");
    art.style.transform = "rotate(" + 90 * any(4) + "deg) scaleX(" + (any(2) ? -1 : 1) + ")";
    view.append(art); button.append(view, tag);
    button.dataset.treated = treated ? "yes" : "";
    button.addEventListener("click", function () { choose(button); });
    return button;
  }
  function tell() { score.textContent = "Round " + (round + 1) + " of " + order.length + (round || done ? ", " + right + " right" : ""); }
  function next() {
    done = false; answer.textContent = ""; ask.textContent = question; pair.textContent = "";
    // The control pictures come from one field, so its four quarters take turns.
    var field = order[round], cards = [[field, field.corners[any(field.corners.length)], true], [control, cut[round % cut.length], false]];
    shuffle(cards).forEach(function (c) { pair.append(card(c[0], c[1], c[2])); });
    if (order[round + 1]) new Image().src = order[round + 1].image;
    tell();
  }
  function choose(button) {
    if (done) return; done = true;
    var ok = !!button.dataset.treated, field = order[round]; if (ok) right += 1;
    Array.prototype.forEach.call(pair.children, function (b) { b.classList.add("open", b.dataset.treated ? "yes" : "no"); if (b === button) b.classList.add("mine"); b.setAttribute("aria-disabled", "true"); });
    tell();
    var last = round + 1 === order.length, text = el("p");
    text.append(el("strong", "", ok ? "Right. " : "Not this one. "), "The treated cells had " + field.name + (field.targets.length ? ", annotated to act on " + field.targets.join(", ") : "") + ".");
    var go = el("button", "button", last ? "See the result" : "Next pair"); go.type = "button";
    go.addEventListener("click", function () { if (last) finish(); else { round += 1; next(); pair.firstChild.focus({ preventScroll: true }); } });
    answer.append(text, go); go.focus({ preventScroll: true });
  }
  function finish() {
    var n = order.length; pair.textContent = ""; answer.textContent = ""; score.textContent = "";
    ask.textContent = right === n ? "You got all " + n + " right." : "You got " + right + " of " + n + " right. Guessing would give about " + n / 2 + ".";
    var p = el("p"), link = el("a", "", "Counting cells can accurately predict small-molecule bioactivity benchmarks");
    link.href = "https://www.nature.com/articles/s41467-026-68725-5"; link.rel = "noopener";
    p.append("Did you count the cells? In one of my papers, the number of cells alone was often enough to predict what a compound does in standard benchmarks. ", link, ".");
    var again = el("button", "button", "Play again"); again.type = "button"; again.addEventListener("click", start);
    answer.append(p, again); again.focus({ preventScroll: true });
  }
  function start() { order = shuffle(DATA.treated); control = DATA.control[any(DATA.control.length)]; cut = shuffle(control.corners); round = right = 0; next(); }
  start();
})();
