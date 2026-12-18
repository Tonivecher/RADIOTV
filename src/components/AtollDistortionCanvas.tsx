import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { getReactiveAudioState } from '../audio/reactiveTelemetry';
import { leaseWebGLContext } from '../utils/webglLifetime';

interface AtollDistortionCanvasProps {
  active: boolean;
  channelKey: string;
  imageSrc?: string;
  className?: string;
}

const VERTEX_SHADER = `
  attribute vec2 position;
  attribute vec2 aTexCoord;
  varying vec2 vTexCoord;
  void main() {
    vTexCoord = aTexCoord;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

/**
 * Exact Atoll Digital liquid sinusoidal displacement + RGB chromatic aberration formula
 * (`extracted_atoll/shaders/distortion.js` & `reusable_modules/distortion-hover.js`).
 */
const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 vTexCoord;
  uniform sampler2D uTexture;
  uniform float uTime;
  uniform float uStrength;
  uniform vec2 uMouse;
  uniform bool uHover;

  void main() {
    vec2 uv = vTexCoord;

    if (uHover) {
      vec2 pos = uv;
      vec2 mouseDirection = pos - uMouse;
      float dist = length(mouseDirection);
      float angle = atan(mouseDirection.y, mouseDirection.x);
      vec2 safeDir = dist > 0.0001 ? (mouseDirection / dist) : vec2(1.0, 0.0);

      // Sinusoidal ripple displacement (exact Atoll formula)
      float wave = sin(dist * 15.0 - angle * 1.0 + uTime * 1.4) * 0.02;
      float effect = uStrength * smoothstep(0.45, 0.1, dist);

      vec2 offset = safeDir * wave * effect;
      vec2 distortedPos = clamp(pos + offset, 0.002, 0.998);

      // Chromatic Aberration (RGB split)
      vec2 rgbDirection = safeDir;
      float rgbAmount = 0.02 * effect;

      float r = texture2D(uTexture, clamp(distortedPos + rgbDirection * rgbAmount, 0.002, 0.998)).r;
      float g = texture2D(uTexture, distortedPos).g;
      float b = texture2D(uTexture, clamp(distortedPos - rgbDirection * rgbAmount, 0.002, 0.998)).b;

      gl_FragColor = vec4(r, g, b, 1.0);
    } else {
      gl_FragColor = texture2D(uTexture, uv);
    }
  }
`;

const PALETTES: Record<string, { dark: string; mid: string; glow: string; line: string }> = {
  'ch-main': {
    dark: '#1c1713',
    mid: '#3b2c1f',
    glow: '#eab98a',
    line: 'rgba(234, 185, 138, 0.34)',
  },
  'ch-deep': {
    dark: '#180a0e',
    mid: '#421820',
    glow: '#e88980',
    line: 'rgba(232, 137, 128, 0.36)',
  },
  'ch-afterglow': {
    dark: '#141021',
    mid: '#2d2148',
    glow: '#bda8f2',
    line: 'rgba(189, 168, 242, 0.36)',
  },
};

function buildProceduralChannelCanvas(
  channelKey: string,
  sourceImg?: HTMLImageElement | null
): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = 512;
  off.height = 320;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const pal = PALETTES[channelKey] || PALETTES['ch-main'];
  const grad = ctx.createLinearGradient(0, 0, off.width, off.height);
  grad.addColorStop(0, pal.dark);
  grad.addColorStop(0.55, pal.mid);
  grad.addColorStop(1, pal.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, off.width, off.height);

  if (sourceImg && sourceImg.naturalWidth > 0) {
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.drawImage(sourceImg, 0, 0, off.width, off.height);
    ctx.restore();
  }

  // Soft radial acoustic lens
  const rad = ctx.createRadialGradient(
    off.width * 0.62,
    off.height * 0.44,
    12,
    off.width * 0.62,
    off.height * 0.44,
    210
  );
  rad.addColorStop(0, pal.glow);
  rad.addColorStop(0.42, pal.line);
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, off.width, off.height);
  ctx.restore();

  // Fine architectural frequency rings (makes RGB chromatic split sharply visible)
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1.15;
  for (let r = 28; r <= 196; r += 28) {
    ctx.beginPath();
    ctx.arc(off.width * 0.62, off.height * 0.5, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let y = 32; y < off.height; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(off.width, y + 0.5);
    ctx.stroke();
  }

  return off;
}

export const AtollDistortionCanvas: React.FC<AtollDistortionCanvasProps> = ({
  active,
  channelKey,
  imageSrc = '/media/evening-poster.jpg',
  className = '',
}) => {
  const reducedMotion = Boolean(useReducedMotion());
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const elapsedRef = useRef(0);
  const [contextRevision, setContextRevision] = useState(0);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!active || !wrapper || !canvas) return;

    const gl = canvas.getContext('webgl', { alpha: true, antialias: false });
    if (!gl) return;
    const releaseContext = leaseWebGLContext(canvas, () => {
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    });

    let disposed = false;
    let rafId = 0;
    let onScreen = true;
    let docVisible = !document.hidden;

    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return releaseContext;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return releaseContext;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return releaseContext;
    }

    gl.useProgram(program);

    const posLoc = gl.getAttribLocation(program, 'position');
    const texLoc = gl.getAttribLocation(program, 'aTexCoord');
    const uTexture = gl.getUniformLocation(program, 'uTexture');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uStrength = gl.getUniformLocation(program, 'uStrength');
    const uMouse = gl.getUniformLocation(program, 'uMouse');
    const uHover = gl.getUniformLocation(program, 'uHover');

    const vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, 1, 1, 1, -1, -1, 1, -1]),
      gl.STATIC_DRAW
    );

    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]),
      gl.STATIC_DRAW
    );

    const texture = gl.createTexture();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(uTexture, 0);
    gl.clearColor(0, 0, 0, 0);
    const uploadSource = (src: TexImageSource) => {
      if (disposed || gl.isContextLost() || !texture) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    };

    uploadSource(buildProceduralChannelCanvas(channelKey, null));

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!disposed) {
        uploadSource(buildProceduralChannelCanvas(channelKey, img));
        wake();
      }
    };
    img.src = imageSrc;

    let sizeDirty = true;
    const syncSize = () => {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      const changed = canvas.width !== w || canvas.height !== h;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      gl.viewport(0, 0, canvas.width, canvas.height);
      sizeDirty = false;
      return changed;
    };

    let hoverStrength = 0;
    let targetHoverStrength = 0;
    let mouseX = 0.62;
    let mouseY = 0.5;
    let lastMoveTime = 0;
    let lastTime = performance.now();
    const description = wrapper.closest<HTMLElement>('.description');
    const canDraw = () => !disposed && onScreen && docVisible && !gl.isContextLost() &&
      description?.style.visibility !== 'hidden';

    const hostCard = wrapper.closest<HTMLElement>('[data-distort-host]') || wrapper;

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      const rect = wrapper.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        targetHoverStrength = 1.0;
        mouseX = (e.clientX - rect.left) / rect.width;
        mouseY = 1.0 - (e.clientY - rect.top) / rect.height;
        lastMoveTime = performance.now();
        wake();
      } else {
        targetHoverStrength = 0.0;
      }
    };

    const onPointerLeave = () => {
      targetHoverStrength = 0.0;
    };

    hostCard.addEventListener('pointermove', onPointerMove);
    hostCard.addEventListener('pointerleave', onPointerLeave);

    const drawOnce = (now: number) => {
      if (sizeDirty) syncSize();
      const dt = Math.min((now - lastTime) / 1000, 1 / 30);
      lastTime = now;
      const elapsed = (elapsedRef.current += dt);

      if (targetHoverStrength > 0 && now - lastMoveTime > 140) {
        targetHoverStrength = 0.28;
      }

      hoverStrength += (targetHoverStrength - hoverStrength) * Math.min(1, dt * 4.5);
      hoverStrength = Math.max(0, Math.min(1, hoverStrength));

      const audio = getReactiveAudioState(now * 0.001);
      const bassImpulse =
        !reducedMotion && audio.isPlaying
          ? Math.max(0, (audio.bass - 0.16) * 0.72)
          : 0;
      const effectiveStrength = reducedMotion
        ? 0
        : Math.min(1, hoverStrength + bassImpulse);

      // Gentle orbit center when driven purely by kick bass without pointer hover
      const activeMouseX =
        hoverStrength > 0.04 ? mouseX : 0.58 + Math.sin(elapsed * 0.9) * 0.12;
      const activeMouseY =
        hoverStrength > 0.04 ? mouseY : 0.5 + Math.cos(elapsed * 0.7) * 0.1;

      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uStrength, effectiveStrength);
      gl.uniform2f(uMouse, activeMouseX, activeMouseY);
      gl.uniform1i(uHover, effectiveStrength > 0.01 ? 1 : 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      return effectiveStrength > 0.006 || audio.isPlaying;
    };

    const loop = (now: number) => {
      rafId = 0;
      if (!canDraw()) return;
      const keepGoing = drawOnce(now);
      if (!reducedMotion && keepGoing) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const wake = () => {
      if (!rafId && canDraw()) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(loop);
      }
    };

    let audioWakeTimer = 0;
    const updateActivity = () => {
      if (canDraw()) {
        wake();
        if (!reducedMotion && !audioWakeTimer) {
          audioWakeTimer = window.setInterval(() => {
            if (!rafId && getReactiveAudioState().isPlaying) wake();
          }, 280);
        }
      } else {
        window.clearInterval(audioWakeTimer);
        audioWakeTimer = 0;
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const ro = new ResizeObserver(() => {
      sizeDirty = true;
      if (canDraw() && syncSize()) drawOnce(performance.now());
    });
    ro.observe(wrapper);

    let descriptionHidden = description?.style.visibility === 'hidden';
    const visibilityObserver = new MutationObserver(() => {
      const hidden = description?.style.visibility === 'hidden';
      if (hidden === descriptionHidden) return;
      descriptionHidden = hidden;
      updateActivity();
    });
    if (description) visibilityObserver.observe(description, { attributes: true, attributeFilter: ['style'] });

    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry?.isIntersecting ?? true;
        updateActivity();
      },
      { threshold: 0 }
    );
    io.observe(wrapper);

    const onVisibility = () => {
      docVisible = !document.hidden;
      updateActivity();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onLost = (event: Event) => {
      event.preventDefault();
      updateActivity();
    };
    const onRestored = () => setContextRevision((value) => value + 1);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    if (canDraw()) drawOnce(performance.now());
    updateActivity();

    return () => {
      disposed = true;
      window.clearInterval(audioWakeTimer);
      window.cancelAnimationFrame(rafId);
      hostCard.removeEventListener('pointermove', onPointerMove);
      hostCard.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
      io.disconnect();
      visibilityObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      img.onload = null;

      if (texture) gl.deleteTexture(texture);
      if (vertexBuffer) gl.deleteBuffer(vertexBuffer);
      if (texCoordBuffer) gl.deleteBuffer(texCoordBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      releaseContext();
    };
  }, [active, channelKey, imageSrc, reducedMotion, contextRevision]);

  return (
    <div ref={wrapperRef} className={`wrap-distort-canvas ${className}`.trim()} aria-hidden="true">
      <canvas key={String(active)} ref={canvasRef} className="distortion-webgl-canvas" />
    </div>
  );
};
