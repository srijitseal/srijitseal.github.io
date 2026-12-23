/* The live Cell Painting viewer.
   Each field has five greyscale images, one per stain. The page colours them
   and adds them up on the graphics card, so a stain can be switched off and on.
   Without WebGL the finished picture stays in place as a normal image. */
(function () {
  "use strict";
  var source = document.getElementById("cell-data");
  if (!source) return;
  var DATA = JSON.parse(source.textContent);
  var CHANNELS = DATA.channels;
  var root = document.documentElement;
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  var VERTEX = "attribute vec2 p; varying vec2 v; void main() { v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }";
  var FRAGMENT = [
    "precision mediump float;",
    "varying vec2 v;",
    "uniform sampler2D t0, t1, t2, t3, t4;",
    "uniform vec3 c0, c1, c2, c3, c4;",
    "uniform float w0, w1, w2, w3, w4;",
    "uniform float shoulder;",
    "uniform vec3 lens;",
    "uniform float zoom;",
    "void main() {",
    "  float d = distance(v, lens.xy);",
    "  float inside = step(d, lens.z) * step(0.0001, lens.z);",
    "  vec2 uv = mix(v, lens.xy + (v - lens.xy) / zoom, inside);",
    "  vec3 a = c0 * (texture2D(t0, uv).r * w0) + c1 * (texture2D(t1, uv).r * w1) + c2 * (texture2D(t2, uv).r * w2)",
    "         + c3 * (texture2D(t3, uv).r * w3) + c4 * (texture2D(t4, uv).r * w4);",
    "  float m = max(a.r, max(a.g, a.b));",
    "  vec3 o = m > 0.0001 ? a * ((1.0 - exp(-shoulder * m)) / m) : vec3(0.0);",
    "  float ring = inside * smoothstep(lens.z - 0.0045, lens.z - 0.0015, d);",
    "  gl_FragColor = vec4(mix(o, vec3(1.0), ring * 0.8), 1.0);",
    "}"
  ].join("\n");

  function hexToRgb(hex) {
    var n = parseInt(hex.replace("#", ""), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.decoding = "async";
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error("Could not load " + url)); };
      image.src = url;
    });
  }

  function Viewer(element) {
    this.element = element;
    this.canvas = element.querySelector(".viewer-canvas");
    this.still = element.querySelector(".viewer-still");
    this.fieldId = element.getAttribute("data-field");
    this.hasLens = element.hasAttribute("data-lens") && finePointer;
    this.on = CHANNELS.map(function () { return true; });
    this.current = CHANNELS.map(function () { return 0; });
    this.lens = [0.5, 0.5, 0];
    this.lensTarget = 0;
    this.textures = [];
    this.frame = 0;
    this.ready = false;
    this.listeners = [];
  }

  Viewer.prototype.target = function (index) {
    return this.on[index] ? CHANNELS[index].gain * DATA.strength : 0;
  };

  Viewer.prototype.start = function () {
    var options = { alpha: false, antialias: false, powerPreference: "low-power" };
    var gl = this.canvas.getContext("webgl2", options);
    this.isWebGL2 = !!gl;
    if (!gl) gl = this.canvas.getContext("webgl", options) || this.canvas.getContext("experimental-webgl", options);
    if (!gl) return false;
    this.gl = gl;
    var program = gl.createProgram();
    var shaders = [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]];
    for (var i = 0; i < shaders.length; i += 1) {
      var shader = gl.createShader(shaders[i][0]);
      gl.shaderSource(shader, shaders[i][1]);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return false;
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    var buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var position = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    this.uniforms = { weights: [], shoulder: gl.getUniformLocation(program, "shoulder"), lens: gl.getUniformLocation(program, "lens"), zoom: gl.getUniformLocation(program, "zoom") };
    for (var c = 0; c < CHANNELS.length; c += 1) {
      gl.uniform1i(gl.getUniformLocation(program, "t" + c), c);
      var rgb = hexToRgb(CHANNELS[c].color);
      gl.uniform3f(gl.getUniformLocation(program, "c" + c), rgb[0], rgb[1], rgb[2]);
      this.uniforms.weights.push(gl.getUniformLocation(program, "w" + c));
    }
    gl.uniform1f(this.uniforms.shoulder, DATA.shoulder);
    gl.uniform1f(this.uniforms.zoom, 2.6);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    var self = this;
    this.canvas.addEventListener("webglcontextlost", function (event) {
      event.preventDefault();
      self.ready = false;
      self.element.classList.remove("live");
      root.classList.remove("cells-intro");
    });
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(function () { self.resize(); self.draw(); }).observe(this.canvas);
    }
    if (this.hasLens) {
      this.canvas.addEventListener("pointermove", function (event) {
        var box = self.canvas.getBoundingClientRect();
        self.lens[0] = (event.clientX - box.left) / box.width;
        self.lens[1] = 1 - (event.clientY - box.top) / box.height;
        self.lensTarget = 0.13;
        self.animate();
      });
      this.canvas.addEventListener("pointerleave", function () { self.lensTarget = 0; self.animate(); });
    }
    return true;
  };

  Viewer.prototype.resize = function () {
    var box = this.canvas.getBoundingClientRect();
    var ratio = Math.min(window.devicePixelRatio || 1, 2);
    var size = Math.max(64, Math.min(1620, Math.round(Math.max(box.width, box.height) * ratio)));
    if (this.canvas.width !== size) { this.canvas.width = size; this.canvas.height = size; }
    this.gl.viewport(0, 0, size, size);
  };

  Viewer.prototype.upload = function (images) {
    var gl = this.gl;
    var old = this.textures;
    this.textures = images.map(function (image, index) {
      var texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (this.isWebGL2) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      return texture;
    }, this);
    old.forEach(function (texture) { gl.deleteTexture(texture); });
  };

  // Load the five stains of one field and show them.
  Viewer.prototype.load = function (fieldId) {
    var self = this;
    var field = DATA.fields[fieldId];
    if (!field) return Promise.reject(new Error("Unknown field " + fieldId));
    this.pending = fieldId;
    return Promise.all(CHANNELS.map(function (channel) { return loadImage(field.images[channel.id]); })).then(function (images) {
      if (self.pending !== fieldId) return;
      self.fieldId = fieldId;
      self.still.src = field.still;
      self.upload(images);
      self.ready = true;
      self.resize();
      self.draw();
      self.element.classList.add("live");
    });
  };

  Viewer.prototype.draw = function () {
    if (!this.ready) return;
    var gl = this.gl;
    for (var i = 0; i < CHANNELS.length; i += 1) gl.uniform1f(this.uniforms.weights[i], this.current[i]);
    gl.uniform3f(this.uniforms.lens, this.lens[0], this.lens[1], this.lens[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  // Ease the stain weights and the lens towards their targets, then stop.
  Viewer.prototype.animate = function () {
    if (this.frame) return;
    var self = this;
    var last = 0;
    function step(now) {
      // The first frame has no earlier frame to measure from, so assume one screen refresh.
      var dt = last ? Math.max(1, Math.min(64, now - last)) : 16;
      last = now;
      var k = reducedMotion ? 1 : 1 - Math.exp(-dt / 110);
      var moving = false;
      for (var i = 0; i < CHANNELS.length; i += 1) {
        var goal = self.target(i);
        var diff = goal - self.current[i];
        if (Math.abs(diff) > 0.002) { self.current[i] += diff * k; moving = true; } else { self.current[i] = goal; }
      }
      var lensDiff = self.lensTarget - self.lens[2];
      if (Math.abs(lensDiff) > 0.0008) { self.lens[2] += lensDiff * (reducedMotion ? 1 : 1 - Math.exp(-dt / 70)); moving = true; } else { self.lens[2] = self.lensTarget; }
      self.draw();
      self.frame = moving ? requestAnimationFrame(step) : 0;
    }
    this.frame = requestAnimationFrame(step);
  };

  Viewer.prototype.setChannel = function (index, on) {
    this.on[index] = on;
    this.animate();
  };

  Viewer.prototype.showAll = function () {
    for (var i = 0; i < CHANNELS.length; i += 1) this.current[i] = this.target(i);
    this.draw();
  };

  // Switch the stains on one after another, nuclei first.
  Viewer.prototype.intro = function () {
    var self = this;
    var saved = this.on.slice();
    this.on = CHANNELS.map(function () { return false; });
    this.current = CHANNELS.map(function () { return 0; });
    this.draw();
    CHANNELS.forEach(function (channel, index) {
      window.setTimeout(function () {
        if (saved[index]) { self.on[index] = true; self.animate(); }
      }, 250 + index * 420);
    });
  };

  function describe(field) {
    var where = "Plate " + field.plate + ", well " + field.well + ", site " + field.site + ".";
    if (field.role !== "Compound") {
      return DATA.cellLine + " cells, " + field.compound + " control. The cells received " + field.compound + " and no compound. " + where;
    }
    var targets = field.targets && field.targets.length ? " Annotated targets in the JUMP-Target-1 metadata: " + field.targets.join(", ") + "." : "";
    return DATA.cellLine + " cells treated with " + field.compound + "." + targets + " " + where;
  }

  function connect(viewer) {
    var id = viewer.element.id;
    var first = document.querySelector('[data-readout-for="' + id + '"]');
    if (first) first.textContent = describe(DATA.fields[viewer.fieldId]);
    var stains = document.querySelector('[data-stains-for="' + id + '"]');
    if (stains) {
      stains.hidden = false;
      stains.addEventListener("click", function (event) {
        var button = event.target.closest("button[data-channel]");
        if (!button) return;
        var index = CHANNELS.findIndex(function (channel) { return channel.id === button.getAttribute("data-channel"); });
        var on = button.getAttribute("aria-pressed") !== "true";
        button.setAttribute("aria-pressed", String(on));
        viewer.setChannel(index, on);
      });
    }
    var picker = document.querySelector('[data-fields-for="' + id + '"]');
    var readout = document.querySelector('[data-readout-for="' + id + '"]');
    if (picker) {
      picker.hidden = false;
      picker.addEventListener("click", function (event) {
        var button = event.target.closest("button[data-field]");
        if (!button || button.getAttribute("aria-pressed") === "true") return;
        var fieldId = button.getAttribute("data-field");
        picker.querySelectorAll("button[data-field]").forEach(function (other) { other.setAttribute("aria-pressed", String(other === button)); });
        button.classList.add("loading");
        viewer.load(fieldId).then(function () {
          button.classList.remove("loading");
          if (readout) readout.textContent = describe(DATA.fields[fieldId]);
        }).catch(function () { button.classList.remove("loading"); });
      });
    }
  }

  function boot(element) {
    var viewer = new Viewer(element);
    var isHero = !!element.closest(".hero");
    var playIntro = isHero && root.classList.contains("cells-intro");
    function giveUp() { root.classList.remove("cells-intro"); }
    if (!viewer.start()) { giveUp(); return; }
    element.classList.add("booted");
    connect(viewer);
    var safety = window.setTimeout(giveUp, 4000);
    viewer.load(viewer.fieldId).then(function () {
      window.clearTimeout(safety);
      if (playIntro && root.classList.contains("cells-intro")) viewer.intro(); else viewer.showAll();
      // Keep the class until the canvas has faded in, then let the still image
      // return as the fallback underneath.
      window.setTimeout(giveUp, 600);
    }).catch(function () { window.clearTimeout(safety); giveUp(); });
  }

  var elements = Array.prototype.slice.call(document.querySelectorAll("[data-viewer]"));
  elements.forEach(function (element) {
    if (element.closest(".hero") || typeof IntersectionObserver !== "function") { boot(element); return; }
    var observer = new IntersectionObserver(function (entries) {
      if (entries.some(function (entry) { return entry.isIntersecting; })) { observer.disconnect(); boot(element); }
    }, { rootMargin: "0px" });
    observer.observe(element);
  });
})();
