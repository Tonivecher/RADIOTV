import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { getReactiveAudioState } from '../audio/reactiveTelemetry';

interface AtollDistortionCanvasProps {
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
  channelKey,
  imageSrc = '/media/evening-poster.jpg',
  className = '',
}) => {
  const reducedMotion = Boolean(useReducedMotion());
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;

    const gl = canvas.getContext('webgl', { alpha: true, antialias: false });
    if (!gl) return;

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
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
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
    const uploadSource = (src: TexImageSource) => {
      if (disposed || !texture) return;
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
        drawOnce(performance.now());
      }
    };
    img.src = imageSrc;

    const syncSize = () => {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    syncSize();

    let hoverStrength = 0;
    let targetHoverStrength = 0;
    let mouseX = 0.62;
    let mouseY = 0.5;
    let lastMoveTime = 0;
    let lastTime = performance.now();
    let elapsed = 0;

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
      const dt = Math.min((now - lastTime) / 1000, 1 / 30);
      lastTime = now;
      elapsed += dt;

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

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);

      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
      gl.enableVertexAttribArray(texLoc);
      gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uTexture, 0);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uStrength, effectiveStrength);
      gl.uniform2f(uMouse, activeMouseX, activeMouseY);
      gl.uniform1i(uHover, effectiveStrength > 0.01 ? 1 : 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      return effectiveStrength > 0.006 || audio.isPlaying;
    };

    const loop = (now: number) => {
      rafId = 0;
      if (disposed || !onScreen || !docVisible) return;
      const keepGoing = drawOnce(now);
      if (!reducedMotion && keepGoing) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const wake = () => {
      if (!rafId && !disposed && onScreen && docVisible) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(loop);
      }
    };

    // Poll lightweight wake interval (250ms) so when radio playback starts, bass pulse wakes shader
    const audioWakeTimer = window.setInterval(() => {
      if (!reducedMotion && onScreen && docVisible && getReactiveAudioState().isPlaying) {
        wake();
      }
    }, 280);

    const ro = new ResizeObserver(() => {
      syncSize();
      drawOnce(performance.now());
    });
    ro.observe(wrapper);

    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry?.isIntersecting ?? true;
        if (onScreen) {
          drawOnce(performance.now());
          wake();
        } else if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0 }
    );
    io.observe(wrapper);

    const onVisibility = () => {
      docVisible = !document.hidden;
      if (docVisible) wake();
    };
    document.addEventListener('visibilitychange', onVisibility);

    drawOnce(performance.now());
    wake();

    return () => {
      disposed = true;
      window.clearInterval(audioWakeTimer);
      window.cancelAnimationFrame(rafId);
      hostCard.removeEventListener('pointermove', onPointerMove);
      hostCard.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
      io.disconnect();
      img.onload = null;

      if (texture) gl.deleteTexture(texture);
      if (vertexBuffer) gl.deleteBuffer(vertexBuffer);
      if (texCoordBuffer) gl.deleteBuffer(texCoordBuffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [channelKey, imageSrc, reducedMotion]);

  return (
    <div ref={wrapperRef} className={`wrap-distort-canvas ${className}`.trim()} aria-hidden="true">
      <canvas ref={canvasRef} className="distortion-webgl-canvas" />
    </div>
  );
};
