/* The interactive highlights on the home page: painting the cells, the UMAP of compounds,
   the map of talks and the graph of co-authors. Each is drawn only while it is on screen,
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
     A graph in three dimensions. Large balls are papers, small ones are people, and a line joins
     each paper to its authors. It turns by itself, stops under the pointer, and can be dragged. */
  (function () {
    var papers = DATA.papers.filter(function (p) { return p.people.length; }), people = DATA.people, note = document.querySelector("[data-net-note]"), nodes = [], links = [], tags = [], balls = {};
    var hover = -1, set = null, turn = 0.5, tilt = 0.24, push = 0, speed = 1, dragged = 0, again = false, touch = false, grow = STILL ? 1 : 0;
    papers.forEach(function (p) { if (tags.indexOf(p.tag) < 0) tags.push(p.tag); });
    var INK = ["#2f5be0", "#0b8f5a", "#0d86ad", "#e07a12", "#d91d50"], DARK = "#33475a", FLAT = 0.58;
    var idle = window.matchMedia("(hover: none)").matches ? "Tap a ball to see who or what it is." : "Point at a ball to see who or what it is. Drag to turn the graph.";
    function layout() {
      // Papers pull their authors close and all balls push each other apart. The start is fixed, so the shape is the same every time.
      var P = papers.length, i, j, on = function (n, of, r) { var h = 1 - 2 * (n + 0.5) / of, q = Math.sqrt(1 - h * h), a = n * 2.39996; return [Math.cos(a) * q * r, h * r * FLAT, Math.sin(a) * q * r]; };
      papers.forEach(function (p, n) { var q = on(n, P, 90); nodes.push({ paper: p, ink: INK[tags.indexOf(p.tag) % 5], x: q[0], y: q[1], z: q[2], n: 0 }); });
      people.forEach(function (name) { nodes.push({ person: name, ink: DARK, x: 0, y: 0, z: 0, n: 0 }); });
      papers.forEach(function (p, n) { p.people.forEach(function (k) { var o = nodes[P + k]; links.push([n, P + k]); o.x += nodes[n].x; o.y += nodes[n].y; o.z += nodes[n].z; o.n++; }); });
      nodes.forEach(function (o, n) { if (o.person) { var q = on((n * 37) % people.length, people.length, 24); o.x = o.x / o.n + q[0]; o.y = o.y / o.n + q[1]; o.z = o.z / o.n + q[2]; } o.vx = o.vy = o.vz = 0; });
      for (var it = 0; it < 220; it++) {
        var heat = 1 - it / 220;
        for (i = 0; i < nodes.length; i++) for (j = i + 1; j < nodes.length; j++) {
          var a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz + 1; if (d2 > 14000) continue;
          var f = (a.paper && b.paper ? 620 : 110) / d2 * heat; a.vx += dx * f; a.vy += dy * f; a.vz += dz * f; b.vx -= dx * f; b.vy -= dy * f; b.vz -= dz * f;
        }
        links.forEach(function (l) { var a = nodes[l[0]], b = nodes[l[1]], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, f = (d - 24) / d * 0.14 * heat / Math.sqrt(b.n); a.vx += dx * f * 0.4; a.vy += dy * f * 0.4; a.vz += dz * f * 0.4; b.vx -= dx * f; b.vy -= dy * f; b.vz -= dz * f; });
        nodes.forEach(function (o) { o.vx -= o.x * 0.012 * heat; o.vy -= o.y * 0.03 * heat; o.vz -= o.z * 0.012 * heat; ["x", "y", "z"].forEach(function (k) { o[k] += clamp(o["v" + k], -8, 8); o["v" + k] *= 0.6; }); });
      }
      var wide = Math.max.apply(0, nodes.map(function (o) { return Math.hypot(o.x, o.z); })), high = Math.max.apply(0, nodes.map(function (o) { return Math.abs(o.y); }));
      nodes.forEach(function (o) { o.x /= wide; o.z /= wide; o.y /= high; });
    }
    // Each color is painted once as a lit ball and then stamped at every size.
    function ball(ink) {
      if (balls[ink]) return balls[ink];
      var c = document.createElement("canvas"), x = c.getContext("2d"), v = rgb(ink), mix = function (to, k) { return "rgb(" + v.map(function (a) { return Math.round(a + (to - a) * k); }).join() + ")"; };
      c.width = c.height = 96; var g = x.createRadialGradient(34, 30, 2, 48, 48, 47);
      g.addColorStop(0, mix(255, 0.85)); g.addColorStop(0.22, mix(255, 0.38)); g.addColorStop(0.6, ink); g.addColorStop(1, mix(0, 0.42));
      x.fillStyle = g; x.beginPath(); x.arc(48, 48, 47, 0, 7); x.fill(); return (balls[ink] = c);
    }
    function near(i) { var on = {}; on[i] = 1; links.forEach(function (l) { if (l[0] === i) on[l[1]] = 1; if (l[1] === i) on[l[0]] = 1; }); return on; }
    function choose(i, narrow) {
      if (i === hover) return; hover = i; set = i < 0 ? null : near(i); var o = nodes[i];
      note.textContent = !o ? idle : o.paper ? (narrow && o.paper.title.length > 70 ? o.paper.title.slice(0, 66).replace(/\s+\S*$/, "") + "..." : o.paper.title) + ", " + o.paper.year : o.person + ", " + o.n + (o.n === 1 ? " paper" : " papers") + " together";
    }
    stage("net", {
      size: function () { if (!nodes.length) layout(); },
      start: function () { note.textContent = idle; },
      move: function (s, event) {
        touch = event.pointerType === "touch"; if (event.type === "pointerdown") dragged = 0;
        if (event.buttons && !touch) { var dx = s.px - s.lx, dy = s.py - s.ly; dragged += Math.hypot(dx, dy); if (dragged > 4) { turn += dx * 0.008; push = clamp(dx * 0.3, -4, 4); tilt = clamp(tilt + dy * 0.006, -0.75, 0.75); choose(-1); s.canvas.style.cursor = "grabbing"; return; } }
        var best = 1e9, found = -1;
        nodes.forEach(function (o, i) { if (o.sx === undefined) return; var d = Math.hypot(o.sx - s.px, o.sy - s.py) - o.sr; if (d > (touch ? 14 : 5)) return; d = Math.max(d, 0) - o.k * 9; if (d < best) { best = d; found = i; } });
        if (event.type === "pointerdown") again = found === hover;
        choose(found, s.w < 520); s.canvas.style.cursor = found < 0 ? "grab" : nodes[found].paper ? "pointer" : "default";
      },
      leave: function () { choose(-1); },
      // A click opens the paper. A finger first shows the title, and a second tap opens the paper.
      click: function () { if (hover < 0 || !nodes[hover].paper || dragged > 4 || (touch && !again)) return; document.dispatchEvent(new CustomEvent("paper", { detail: nodes[hover].paper.id })); },
      draw: function (s, t, dt) {
        var x = s.ctx, top = s.w < 520 ? 104 : 74, cx = s.w / 2, cy = top + (s.h - top - 50) / 2, rx = s.w / 2 - 26, ry = (s.h - top - 50) / 2, far = 3.4;
        speed += ((hover >= 0 || dragged > 4 && s.inside ? 0 : 1) - speed) * Math.min(1, dt * 4); push *= Math.pow(0.05, dt);
        if (!STILL) turn += dt * (0.2 * speed + push * (speed > 0.05 ? 1 : 0)); grow = Math.min(1, grow + dt / 1.6);
        var ca = Math.cos(turn), sa = Math.sin(turn), lean = tilt + (STILL ? 0 : Math.sin(t * 0.35) * 0.07 * speed), cb = Math.cos(lean), sb = Math.sin(lean), e = 1 - Math.pow(1 - grow, 4), unit = Math.min(s.w / 660, 1.15);
        nodes.forEach(function (o) {
          var X = (o.x * ca + o.z * sa) * e, Z = (o.z * ca - o.x * sa) * e, Y = o.y * FLAT * e, y = Y * cb - Z * sb, z = Z * cb + Y * sb, k = far / (far - z);
          o.k = k; o.z3 = z; o.near = clamp((z + 1) / 2, 0, 1); o.sx = cx + X * k * rx * 0.86; o.sy = cy + y * k * ry / FLAT * 0.86;
          o.sr = (o.paper ? 6.6 + Math.sqrt(o.paper.people.length) * 0.75 : 2 + Math.sqrt(o.n) * 1.15) * k * k * Math.max(0.72, unit);
        });
        x.setTransform(s.ratio, 0, 0, s.ratio, 0, 0); x.clearRect(0, 0, s.w, s.h);
        // Soft shadows on the ground under the graph.
        nodes.forEach(function (o) { x.globalAlpha = 0.05 * o.near; x.fillStyle = "#14202b"; x.beginPath(); x.ellipse(o.sx, cy + ry * 0.93 + o.z3 * sb * ry * 0.3 + o.z3 * ry * 0.1, o.sr * 1.5, o.sr * 0.45, 0, 0, 7); x.fill(); });
        var parts = links.map(function (l) { return { z: (nodes[l[0]].z3 + nodes[l[1]].z3) / 2 - 0.03, l: l }; }).concat(nodes.map(function (o, i) { return { z: o.z3, i: i }; })).sort(function (a, b) { return a.z - b.z; });
        parts.forEach(function (p) {
          if (p.l) {
            var a = nodes[p.l[0]], b = nodes[p.l[1]], on = set && (p.l[0] === hover || p.l[1] === hover), depth = clamp((p.z + 1) / 2, 0, 1);
            x.globalAlpha = set ? (on ? 0.95 : 0.07) : 0.1 + depth * depth * 0.55; x.strokeStyle = a.ink; x.lineWidth = (on ? 1.4 : 0.5) + depth * 1.1;
            x.beginPath(); x.moveTo(a.sx, a.sy); x.lineTo(b.sx, b.sy); x.stroke();
          } else {
            var o = nodes[p.i], r = o.sr * (p.i === hover ? 1.35 : 1);
            // Whatever is far away fades into the background, as in mist.
            x.globalAlpha = 1; x.fillStyle = "#f3f6f8"; if (o.paper) { x.beginPath(); x.arc(o.sx, o.sy, r + 1.2, 0, 7); x.fill(); }
            x.globalAlpha = set && !set[p.i] ? 0.14 : 0.3 + 0.7 * Math.pow(o.near, 0.8); x.drawImage(ball(o.ink), o.sx - r, o.sy - r, r * 2, r * 2);
            if (p.i === hover) { x.globalAlpha = 1; x.strokeStyle = o.ink; x.lineWidth = 1.5; x.beginPath(); x.arc(o.sx, o.sy, r + 4, 0, 7); x.stroke(); }
          }
        });
        x.font = "550 11px Archivo, sans-serif"; x.textAlign = "center"; x.lineWidth = 3; x.lineJoin = "round"; x.strokeStyle = "#f3f6f8"; x.fillStyle = "#14202b";
        var used = [], few = set && Object.keys(set).length < 14;
        nodes.map(function (o, i) { return i; }).filter(function (i) { return nodes[i].person && (set ? set[i] && (i === hover || few) : nodes[i].n > 5); }).sort(function (a, b) { return (b === hover) - (a === hover) || nodes[b].n - nodes[a].n; }).forEach(function (i) {
          var o = nodes[i], name = i === hover ? o.person : o.person.split(" ").pop(), half = x.measureText(name).width / 2 + 3, tx = clamp(o.sx, half + 4, s.w - half - 4), ty = o.sy - o.sr - 5, seen = set ? 1 : clamp((o.near - 0.4) * 5, 0, 1) * e;
          if (!seen || used.some(function (r) { return Math.abs(r[0] - tx) < r[1] + half && Math.abs(r[2] - ty) < 13; })) return;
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
