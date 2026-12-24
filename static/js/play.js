/* The interactive highlights on the home page: painting the cells, the UMAP of compounds,
   the map of talks and the strand of co-authors. Each is drawn only while it is on screen,
   and stands still when the visitor asks for less motion. */
(function () {
  "use strict";
  var DATA = JSON.parse(document.getElementById("play-data").textContent);
  var STILL = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var STAINS = (DATA.paint || []).map(function (p) { return p.color; });
  if (!STAINS.length) STAINS = ["#3A6BFF", "#19E68C", "#19C8FF", "#FF9A1F", "#FF2E63"];
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var rgb = function (hex) { return [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); }); };

  /* A stage keeps a canvas at the size of its box and calls draw(seconds) while visible. */
  function stage(id, options) {
    var tile = document.getElementById(id);
    if (!tile) return;
    var canvas = tile.querySelector("canvas"), ctx = canvas.getContext("2d");
    var s = { tile: tile, canvas: canvas, ctx: ctx, w: 0, h: 0, ratio: 1, px: -1e4, py: -1e4, inside: false, moved: 0 };
    var seen = false, running = false, started = false, last = 0, clock = 0;
    function size() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h || (w === s.w && h === s.h)) return;
      s.w = w; s.h = h; s.ratio = Math.min(2, Math.max(options.sharp || 1, window.devicePixelRatio || 1));
      canvas.width = Math.round(w * s.ratio); canvas.height = Math.round(h * s.ratio);
      if (started) { options.size(s); options.draw(s, clock, 0); }
    }
    function tick(now) {
      if (!seen) { running = false; return; }
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now; clock += dt;
      var again = options.draw(s, clock, dt);
      if (again === false) { running = false; return; }
      requestAnimationFrame(tick);
    }
    s.wake = function () { if (seen && started && !running) { running = true; last = 0; requestAnimationFrame(tick); } };
    new IntersectionObserver(function (entries) {
      seen = entries[entries.length - 1].isIntersecting;
      if (seen && !started) { size(); started = true; options.size(s); if (options.start) options.start(s); }
      s.wake();
    }, { threshold: 0.15 }).observe(tile);
    new ResizeObserver(function () { size(); s.wake(); }).observe(canvas);
    var point = function (event) {
      var box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
      s.moved = s.inside ? Math.hypot(x - s.px, y - s.py) : 0; s.lx = s.inside ? s.px : x; s.ly = s.inside ? s.py : y;
      s.px = x; s.py = y; s.inside = true;
      if (options.move && started) options.move(s, event);
      s.wake();
    };
    canvas.addEventListener("pointerdown", point); canvas.addEventListener("pointermove", point);
    canvas.addEventListener("pointerleave", function (event) {
      s.inside = false; s.px = s.py = -1e4;
      // A finger leaves the screen after every tap, so what was tapped stays chosen until the next tap.
      if (options.leave && event.pointerType !== "touch") options.leave(s);
      s.wake();
    });
    canvas.addEventListener("click", function (event) { if (options.click) options.click(s, event); });
    return s;
  }

  /* ---------------------------------------------------------------- paint */
  if (DATA.paint) (function () {
    var layers = [], masks = [], results = [], ready = false, brush = 0, chosen = -1, travel = 0, auto = 0, touched = false, dirty = [];
    var make = function (w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
    var buttons = Array.prototype.slice.call(document.querySelectorAll("#paint [data-brush]"));
    var images = null;
    function show() { buttons.forEach(function (b, i) { b.setAttribute("aria-pressed", String(i === brush)); }); }
    function prepare(s) {
      var W = s.canvas.width, H = s.canvas.height, side = Math.max(W, H);
      layers = images.map(function (image, i) {
        var c = make(W, H), x = c.getContext("2d");
        x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
        x.drawImage(image, (W - side) / 2, (H - side) / 2, side, side);
        x.globalCompositeOperation = "lighter"; x.globalAlpha = 0.75; x.drawImage(image, (W - side) / 2, (H - side) / 2, side, side);
        x.globalAlpha = 1; x.globalCompositeOperation = "multiply"; x.fillStyle = STAINS[i]; x.fillRect(0, 0, W, H);
        return c;
      });
      var old = masks;
      masks = layers.map(function (_, i) { var c = make(W >> 1, H >> 1); if (old[i]) c.getContext("2d").drawImage(old[i], 0, 0, c.width, c.height); return c; });
      results = layers.map(function () { return make(W, H); });
      dirty = [0, 1, 2, 3, 4]; ready = true;
    }
    function dab(s, x, y, r, i) {
      var c = masks[i].getContext("2d"), k = s.ratio / 2, g = c.createRadialGradient(x * k, y * k, 0, x * k, y * k, r * k);
      g.addColorStop(0, "rgba(255,255,255,0.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect((x - r) * k, (y - r) * k, 2 * r * k, 2 * r * k);
      if (dirty.indexOf(i) < 0) dirty.push(i);
    }
    function stroke(s, x0, y0, x1, y1) {
      var length = Math.hypot(x1 - x0, y1 - y0), r = Math.max(46, s.h * 0.2), n = Math.max(1, Math.ceil(length / (r * 0.25)));
      for (var j = 1; j <= n; j++) dab(s, x0 + (x1 - x0) * j / n, y0 + (y1 - y0) * j / n, r, brush);
      travel += length;
      if (chosen < 0 && travel > s.w * 0.9) { travel = 0; brush = (brush + 1) % 5; show(); }
    }
    function fill(i, on) { var c = masks[i].getContext("2d"); if (on) { c.fillStyle = "#fff"; c.fillRect(0, 0, 1e4, 1e4); } else c.clearRect(0, 0, 1e4, 1e4); if (dirty.indexOf(i) < 0) dirty.push(i); }
    var s = stage("paint", {
      size: function (s) { if (images) prepare(s); },
      start: function (s) {
        Promise.all(DATA.paint.map(function (p) { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = p.image; }); })).then(function (list) {
          images = list; prepare(s); show();
          if (STILL) { touched = true; layers.forEach(function (_, i) { fill(i, true); }); }
          s.wake();
        }, function () {});
      },
      move: function (s) { if (!ready) return; touched = true; stroke(s, s.lx, s.ly, s.px, s.py); },
      draw: function (s, t, dt) {
        if (!ready) return false;
        // Until the visitor takes over, the brush shows by itself what it does.
        if (!touched) {
          var at = function (a) { return [s.w * (0.5 + 0.44 * Math.sin(a * 1.31)), s.h * (0.46 + 0.4 * Math.sin(a * 2.17 + 1))]; };
          var p = at(auto), q = at(auto + dt * 0.95); auto += dt * 0.95; stroke(s, p[0], p[1], q[0], q[1]);
          if (auto > 26) touched = true;
        }
        var W = s.canvas.width, H = s.canvas.height;
        dirty.forEach(function (i) {
          var x = results[i].getContext("2d");
          x.globalCompositeOperation = "copy"; x.drawImage(masks[i], 0, 0, W, H);
          x.globalCompositeOperation = "source-in"; x.drawImage(layers[i], 0, 0);
        });
        if (dirty.length) {
          dirty = [];
          s.ctx.globalCompositeOperation = "copy"; s.ctx.fillStyle = "#000"; s.ctx.fillRect(0, 0, W, H);
          s.ctx.globalCompositeOperation = "lighter"; results.forEach(function (r) { s.ctx.drawImage(r, 0, 0); });
        }
        return !touched;
      }
    });
    buttons.forEach(function (b, i) { b.addEventListener("click", function () { if (!ready) return; chosen = chosen === i ? -1 : i; brush = i; touched = true; show(); }); });
    document.querySelector("#paint [data-all]").addEventListener("click", function () { if (!ready) return; touched = true; masks.forEach(function (_, i) { fill(i, true); }); s.wake(); });
    document.querySelector("#paint [data-clear]").addEventListener("click", function () { if (!ready) return; touched = true; chosen = -1; masks.forEach(function (_, i) { fill(i, false); }); s.wake(); });
  })();

  /* ----------------------------------------- the UMAP of the JUMP compounds
     static/data/jump-umap.bin holds one 32-bit number per compound, 10 bits for each of
     x, y and z, and after those one byte per compound for the calculated logP.
     scripts/jump_umap.py makes the file from the public list of compounds. */
  (function () {
    var tile = document.getElementById("dots"); if (!tile) return;
    var canvas = tile.querySelector("canvas"), label = tile.querySelector("[data-dots-count]"), total = label.textContent;
    var gl = canvas.getContext("webgl", { alpha: false, antialias: false }); if (!gl) return;
    var seen = false, loading = false, running = false, count = 0, at = {}, born = 0, last = 0, turn = 0.6, tilt = -0.25, spin = 0, held = false, over = false, near = 0, x0 = 0, y0 = 0;
    var VERTEX = "attribute vec3 p;attribute float c;uniform vec2 turn;uniform float born,aspect,dot,near;varying vec3 tint;varying float glow;" +
      "vec3 ramp(float t){vec3 a=vec3(.20,.40,1.),b=vec3(.08,.80,1.),d=vec3(.10,.92,.55),e=vec3(1.,.62,.12),f=vec3(1.,.20,.42);t*=4.;return t<1.?mix(a,b,t):t<2.?mix(b,d,t-1.):t<3.?mix(d,e,t-2.):mix(e,f,t-3.);}" +
      // The points fly in from a shell around the map, each from its own direction.
      "void main(){vec3 s=normalize(fract(sin(vec3(dot2(p,1.),dot2(p,2.),dot2(p,3.)))*43758.5)-.5)*2.6;float k=clamp(born*1.6-fract(p.x*37.+p.y*17.)*.6,0.,1.);k=1.-pow(1.-k,4.);vec3 q=mix(s,p,k);" +
      "float a=turn.x,b=turn.y;q=vec3(q.x*cos(a)+q.z*sin(a),q.y,q.z*cos(a)-q.x*sin(a));q=vec3(q.x,q.y*cos(b)-q.z*sin(b),q.y*sin(b)+q.z*cos(b));" +
      "float z=2.9-near-q.z,f=2.3/z;gl_Position=vec4(q.x*f*min(1.,1./aspect)+0.,q.y*f*min(1.,aspect)+.24,-q.z*.3,1.);gl_PointSize=max(1.,dot*f);tint=ramp(c);glow=clamp(.74+q.z*.75,.16,1.2)*(.35+.65*k);}";
    VERTEX = VERTEX.replace("void main(){", "float dot2(vec3 v,float n){return dot(v,vec3(12.9898*n,78.233,37.719+n));}void main(){").replace(/uniform float born,aspect,dot,near/, "uniform float born,aspect,size,near").replace("max(1.,dot*f)", "max(1.,size*f)");
    var FRAGMENT = "precision mediump float;varying vec3 tint;varying float glow;void main(){vec2 d=gl_PointCoord-.5;if(dot(d,d)>.25)discard;gl_FragColor=vec4(tint*glow,1.);}";
    function setup(bytes) {
      var shader = function (type, text) { var o = gl.createShader(type); gl.shaderSource(o, text); gl.compileShader(o); return o; };
      var program = gl.createProgram(); gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
      gl.useProgram(program);
      count = bytes.byteLength / 5; var packed = new Uint32Array(bytes, 0, count), xyz = new Float32Array(count * 3);
      for (var i = 0; i < count; i++) { var v = packed[i]; xyz[i * 3] = (v & 1023) / 511.5 - 1; xyz[i * 3 + 1] = (v >> 10 & 1023) / 511.5 - 1; xyz[i * 3 + 2] = (v >> 20 & 1023) / 511.5 - 1; }
      var put = function (name, data, size, type, scaled) { var place = gl.getAttribLocation(program, name); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(place); gl.vertexAttribPointer(place, size, type, scaled, 0, 0); };
      put("p", xyz, 3, gl.FLOAT, false); put("c", new Uint8Array(bytes, count * 4, count), 1, gl.UNSIGNED_BYTE, true);
      ["turn", "born", "aspect", "size", "near"].forEach(function (n) { at[n] = gl.getUniformLocation(program, n); });
      gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1);
      if (STILL) born = 1;
      return true;
    }
    function draw(now) {
      if (!seen || !count) { running = false; return; }
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      born = Math.min(1, born + dt / 3.2); near += ((over ? 0.55 : 0) - near) * Math.min(1, dt * 3);
      if (!held) { turn += (spin + (STILL ? 0 : 0.22)) * dt; spin *= Math.exp(-dt * 2.2); }
      if (label.textContent !== total) label.textContent = born === 1 ? total : Math.round(parseInt(total.replace(/\D/g, ""), 10) * (1 - Math.pow(1 - born, 3))).toLocaleString("en-US");
      var ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(at.turn, turn, tilt); gl.uniform1f(at.born, born); gl.uniform1f(at.aspect, w / h); gl.uniform1f(at.size, 1.35 * ratio); gl.uniform1f(at.near, near);
      gl.drawArrays(gl.POINTS, 0, count);
      if (STILL && !held && Math.abs(spin) < 0.01) { running = false; return; }
      requestAnimationFrame(draw);
    }
    function wake() { if (seen && count && !running) { running = true; last = 0; requestAnimationFrame(draw); } }
    function load() {
      loading = true; var here = document.getElementById("umap-data");
      (here ? Promise.resolve(Uint8Array.from(atob(here.textContent), function (c) { return c.charCodeAt(0); }).buffer) : fetch(tile.dataset.points).then(function (r) { if (!r.ok) throw r; return r.arrayBuffer(); }))
        .then(function (bytes) { if (setup(bytes)) { if (!STILL) label.textContent = "0"; wake(); } }, function () {});
    }
    new IntersectionObserver(function (entries) { seen = entries[entries.length - 1].isIntersecting; if (seen && !loading) load(); wake(); }, { threshold: 0.1 }).observe(tile);
    new ResizeObserver(wake).observe(canvas);
    canvas.addEventListener("pointerdown", function (e) { held = true; x0 = e.clientX; y0 = e.clientY; spin = 0; canvas.setPointerCapture(e.pointerId); wake(); });
    canvas.addEventListener("pointermove", function (e) {
      if (!held) return; var dx = e.clientX - x0, dy = e.clientY - y0; x0 = e.clientX; y0 = e.clientY;
      turn += dx * 0.009; tilt = clamp(tilt + dy * 0.009, -1.5, 1.5); spin = clamp(dx * 0.4, -6, 6); wake();
    });
    ["pointerup", "pointercancel"].forEach(function (n) { canvas.addEventListener(n, function () { held = false; wake(); }); });
    canvas.addEventListener("pointerenter", function (e) { if (e.pointerType !== "touch") { over = true; wake(); } });
    canvas.addEventListener("pointerleave", function () { over = false; });
  })();

  /* ---------------------------------------------------------------- the map */
  (function () {
    var land = DATA.land, places = DATA.places, note = document.querySelector("[data-map-note]"), base, now = 0, step = 0, over = -1, shown = -1;
    if (!places.length) return;
    var spot = function (s, p) { return [(p.at[1] - land.west) / (land.east - land.west) * s.w, (land.north - p.at[0]) / (land.north - land.south) * s.h]; };
    function tell(i) {
      if (i === shown) return; shown = i;
      var p = places[i], talk = p.talks[p.talks.length - 1], more = p.talks.length - 1;
      note.textContent = "";
      var name = document.createElement("strong"); name.textContent = p.name;
      // On a phone the map is wider than the screen, so it slides along to the city.
      var strip = note.parentNode.querySelector(".map-scroll");
      if (strip.scrollWidth > strip.clientWidth && over < 0) strip.scrollTo({ left: (p.at[1] - land.west) / (land.east - land.west) * strip.scrollWidth - strip.clientWidth / 2, behavior: STILL ? "auto" : "smooth" });
      note.append(name, " " + talk.date + ". " + talk.title + (more ? ", and " + more + " more" : ""));
    }
    stage("map", {
      size: function (s) {
        base = document.createElement("canvas"); base.width = s.canvas.width; base.height = s.canvas.height;
        var x = base.getContext("2d"), cw = base.width / land.cols, ch = base.height / land.rows, r = Math.min(cw, ch) * 0.3;
        x.fillStyle = "#36424c";
        land.land.forEach(function (row, j) { for (var i = 0; i < row.length; i++) if (row[i] === "1") { x.beginPath(); x.arc((i + 0.5) * cw, (j + 0.5) * ch, r, 0, 7); x.fill(); } });
      },
      start: function () { tell(0); },
      move: function (s, event) {
        var best = event.pointerType === "touch" ? 28 : 18; over = -1;
        places.forEach(function (p, i) { var q = spot(s, p), d = Math.hypot(q[0] - s.px, q[1] - s.py); if (d < best) { best = d; over = i; } });
        if (over >= 0) tell(over);
      },
      leave: function () { over = -1; },
      draw: function (s, t, dt) {
        var x = s.ctx, k = s.ratio;
        x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, s.canvas.width, s.canvas.height); x.drawImage(base, 0, 0); x.setTransform(k, 0, 0, k, 0, 0);
        if (!STILL && over < 0) { step += dt / 2.6; if (step >= 1) { step = 0; now = (now + 1) % places.length; } }
        var focus = over >= 0 ? over : now;
        // The path through the cities in the order I went to them.
        if (!STILL) for (var j = Math.max(1, now - 5); j <= now; j++) {
          var a = spot(s, places[j - 1]), b = spot(s, places[j]), grow = j === now ? clamp(step * 2.4, 0, 1) : 1, lift = Math.min(90, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.35);
          x.strokeStyle = STAINS[j % 5]; x.globalAlpha = 1 - (now - j) * 0.17; x.lineWidth = 1.6; x.beginPath(); x.moveTo(a[0], a[1]);
          for (var e = 1; e <= 40 * grow; e++) { var u = e / 40; x.lineTo(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - lift * 4 * u * (1 - u)); }
          x.stroke();
        }
        x.globalAlpha = 1;
        if (over < 0 && (STILL || step > 0.3 || now === 0)) tell(now);
        places.forEach(function (p, i) {
          var q = spot(s, p), size = 2.1 + Math.sqrt(p.talks.length) * 1.1, next = p.talks.some(function (v) { return v.upcoming; });
          x.fillStyle = next ? "#19E68C" : "#fff"; x.beginPath(); x.arc(q[0], q[1], size, 0, 7); x.fill();
          if (i === focus) { x.strokeStyle = "#fff"; x.lineWidth = 1.4; x.beginPath(); x.arc(q[0], q[1], size + 5 + (STILL ? 0 : 2 * Math.sin(t * 5)), 0, 7); x.stroke(); }
        });
        return !STILL || over >= 0;
      }
    });
  })();

  /* ------------------------------------------------------------ co-authors
     A DNA strand. Each dot is a person and each rung joins two of them. The strand runs from the
     people I wrote with first to the newest. A larger dot means more papers together. */
  (function () {
    var note = document.querySelector("[data-net-note]"), tags = [], hover = -1, set = null, spin = 0, speed = 1, dragged = 0, again = false, touch = false;
    var INK = ["#2f5be0", "#0b8f5a", "#0d86ad", "#c9690a", "#d91d50"], TURN = 2.5;
    var idle = window.matchMedia("(hover: none)").matches ? "Tap a dot to see who it is, and again for our latest paper." : "Point at a dot to see who it is. Drag to turn the strand.";
    var people = DATA.people.map(function (name) { return { name: name, papers: [] }; });
    DATA.papers.slice().reverse().sort(function (a, b) { return a.year - b.year; }).forEach(function (p, order) {
      if (p.people.length && tags.indexOf(p.tag) < 0) tags.push(p.tag);
      p.people.forEach(function (k) { if (!people[k].papers.length) people[k].first = order; people[k].papers.push(p); });
    });
    people.sort(function (a, b) { return a.first - b.first; });
    people.forEach(function (o) {
      var count = {}, best = o.papers[0].tag; o.papers.forEach(function (p) { count[p.tag] = (count[p.tag] || 0) + 1; if (count[p.tag] > count[best]) best = p.tag; });
      o.ink = INK[tags.indexOf(best) % 5]; o.r = 1.7 + Math.sqrt(o.papers.length) * 1.15;
    });
    var pairs = Math.ceil(people.length / 2);
    function together(i) { var on = {}; people.forEach(function (o, n) { if (o.papers.some(function (p) { return people[i].papers.indexOf(p) >= 0; })) on[n] = 1; }); return on; }
    // Where strand 0 or 1 is at rung u. The narrow tile on a phone has the strand in two rows.
    function at(s, u, strand, t) {
      var rows = s.w < 520 ? 2 : 1, each = pairs / rows, row = clamp(Math.floor(u / each), 0, rows - 1), f = (u - row * each) / (each - 1);
      var top = s.w < 520 ? 118 : 84, room = (s.h - top - 62) / rows, tall = Math.min(room / 2 - 16, 136), turns = s.w < 520 ? 1.75 : 2.6;
      var turn = f * turns * 6.2832 + spin + strand * TURN;
      return { x: 26 + f * (s.w - 52), y: top + room * (row + 0.5) + Math.cos(turn) * tall + (STILL ? 0 : Math.sin(f * 5 + t * 0.7) * 11), z: Math.sin(turn), up: Math.cos(turn) < 0, row: row };
    }
    function choose(i, narrow) {
      if (i === hover) return; hover = i; set = i < 0 ? null : together(i);
      var o = people[i], n = o && o.papers.length, last = o && o.papers[n - 1];
      note.textContent = !o ? idle : narrow ? o.name + ", " + n + (n === 1 ? " paper" : " papers together") + ". Tap again to see " + (n === 1 ? "it." : "the latest.") : o.name + ", " + n + (n === 1 ? " paper: " : " papers together, the latest: ") + last.title + ", " + last.year;
    }
    stage("net", {
      size: function () {},
      start: function () { note.textContent = idle; },
      move: function (s, event) {
        touch = event.pointerType === "touch";
        if (event.type === "pointerdown") dragged = 0;
        if (event.buttons && !touch) { var dx = s.px - s.lx; dragged += Math.abs(dx); if (dragged > 4) { spin -= dx * 0.012; s.canvas.style.cursor = "grabbing"; return; } }
        var best = touch ? 24 : 13, found = -1;
        people.forEach(function (o, i) { if (o.x === undefined) return; var d = Math.hypot(o.x - s.px, o.y - s.py) - o.z * 1.5; if (d < best) { best = d; found = i; } });
        if (event.type === "pointerdown") again = found === hover;
        choose(found, s.w < 520); s.canvas.style.cursor = found >= 0 ? "pointer" : "grab";
      },
      leave: function () { choose(-1); },
      // A click opens the latest paper we wrote together. A finger first shows the name, and a second tap opens the paper.
      click: function () { if (hover < 0 || dragged > 4 || (touch && !again)) return; var list = people[hover].papers; document.dispatchEvent(new CustomEvent("paper", { detail: list[list.length - 1].id })); },
      draw: function (s, t, dt) {
        var x = s.ctx, parts = [], i, k;
        speed += ((s.inside || hover >= 0 ? 0 : 1) - speed) * Math.min(1, dt * 5); if (!STILL) spin -= dt * 0.55 * speed;
        x.setTransform(s.ratio, 0, 0, s.ratio, 0, 0); x.clearRect(0, 0, s.w, s.h); x.lineCap = "round";
        for (i = 0; i < pairs; i++) for (k = 0; k < 2; k++) {
          var o = people[i * 2 + k], q = at(s, i, k, t); if (!o) continue;
          o.x = q.x; o.y = q.y; o.z = q.z; o.up = q.up; o.row = q.row;
          parts.push({ z: q.z, dot: i * 2 + k });
          if (i + 1 < pairs) { var e = at(s, i + 1, k, t); if (e.row === q.row) parts.push({ z: (q.z + e.z) / 2 - 0.02, a: q, b: e }); }
        }
        for (i = 0; i < pairs; i++) if (people[i * 2 + 1]) parts.push({ z: (people[i * 2].z + people[i * 2 + 1].z) / 2 - 0.05, rung: i });
        parts.sort(function (a, b) { return a.z - b.z; }).forEach(function (p) {
          var near = (p.z + 1) / 2;
          if (p.dot !== undefined) {
            var o = people[p.dot], on = !set || set[p.dot];
            x.globalAlpha = on ? 0.45 + near * 0.55 : 0.12; x.fillStyle = o.ink; x.beginPath(); x.arc(o.x, o.y, o.r * (0.72 + near * 0.42) + (p.dot === hover ? 2.5 : 0), 0, 7); x.fill();
            if (p.dot === hover) { x.globalAlpha = 1; x.strokeStyle = "#14202b"; x.lineWidth = 1.5; x.stroke(); }
          } else if (p.rung !== undefined) {
            var a = people[p.rung * 2], b = people[p.rung * 2 + 1], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; x.lineWidth = 1 + near * 0.8;
            [a, b].forEach(function (o, n) { x.globalAlpha = !set || set[p.rung * 2 + n] ? 0.22 + near * 0.3 : 0.06; x.strokeStyle = o.ink; x.beginPath(); x.moveTo(o.x, o.y); x.lineTo(mx, my); x.stroke(); });
          } else {
            x.globalAlpha = (set ? 0.5 : 1) * (0.16 + near * 0.4); x.strokeStyle = "#5b7083"; x.lineWidth = 1.4 + near * 2.4; x.beginPath(); x.moveTo(p.a.x, p.a.y); x.lineTo(p.b.x, p.b.y); x.stroke();
          }
        });
        // Names of the people I have written with most, while they are at the front.
        x.font = "550 11px Archivo, sans-serif"; x.textAlign = "center"; x.lineWidth = 3; x.strokeStyle = "#f3f6f8"; x.fillStyle = "#14202b";
        var used = [];
        people.map(function (o, i) { return i; }).filter(function (i) { return set ? i === hover : people[i].papers.length > 5; }).sort(function (a, b) { return people[b].papers.length - people[a].papers.length; }).forEach(function (i) {
          var o = people[i], name = i === hover ? o.name : o.name.split(" ").pop(), half = x.measureText(name).width / 2 + 3, tx = clamp(o.x, half + 4, s.w - half - 4), ty = o.up ? o.y - o.r - 6 : o.y + o.r + 14;
          var seen = i === hover ? 1 : clamp(o.z * 2.5, 0, 1); if (!seen || used.some(function (r) { return Math.abs(r[0] - tx) < r[1] + half && Math.abs(r[2] - ty) < 13; })) return;
          used.push([tx, half, ty]); x.globalAlpha = seen; x.strokeText(name, tx, ty); x.fillText(name, tx, ty);
        });
        x.globalAlpha = 1;
        return !STILL;
      }
    });
  })();

  /* Numbers count up once, when they come into view. */
  if (!STILL) document.querySelectorAll("[data-count]").forEach(function (el) {
    var end = parseInt(el.dataset.count.replace(/\D/g, ""), 10);
    new IntersectionObserver(function (entries, watch) {
      if (!entries[0].isIntersecting) return; watch.disconnect(); var t0 = performance.now();
      (function run(now) { var u = clamp((now - t0) / 1400, 0, 1); el.textContent = Math.round(end * (1 - Math.pow(1 - u, 4))).toLocaleString("en-US"); if (u < 1) requestAnimationFrame(run); })(t0);
    }).observe(el);
  });
})();
