"use client";

import React, { useEffect, useRef, useState } from "react";
import { parseGIF, decompressFrames } from "gifuct-js";
import { cn } from "@/lib/utils";

/**
 * URL이 .gif 파일인지 확인합니다 (쿼리 파라미터 제외).
 */
export function isGifUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const cleanUrl = decodeURIComponent(url.split("?")[0]).toLowerCase();
    return cleanUrl.endsWith(".gif");
  } catch {
    return false;
  }
}

/**
 * GIF를 디코딩하여 지정된 횟수(기본 2회)만큼 재생한 뒤 마지막 프레임에 고정하고,
 * 클릭 시 1회 다시 재생하는 캔버스 컴포넌트
 */
export default function GifEmoticon({
  src,
  alt = "emoticon",
  initialLoops = 2,
  className,
  onClick,
}) {
  const canvasRef = useRef(null);
  const framesRef = useRef([]);
  const timerRef = useRef(null);
  const stateRef = useRef({
    frameIndex: 0,
    remainingLoops: initialLoops,
    isPlaying: false,
  });
  const [fallbackToImg, setFallbackToImg] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFallbackToImg(false);
    framesRef.current = [];
    if (timerRef.current) clearTimeout(timerRef.current);

    const loadAndPlay = async () => {
      try {
        const needsProxy =
          src.includes("firebasestorage.googleapis.com") ||
          src.includes("storage.googleapis.com");
        const fetchUrl = needsProxy
          ? `/api/gif-proxy?url=${encodeURIComponent(src)}`
          : src;

        const res = await fetch(fetchUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        if (cancelled) return;

        const gif = parseGIF(buffer);
        const frames = decompressFrames(gif, true);
        if (!frames || frames.length === 0) {
          setFallbackToImg(true);
          return;
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const width = gif.lsd.width || frames[0].dims.width;
        const height = gif.lsd.height || frames[0].dims.height;
        canvas.width = width;
        canvas.height = height;

        // 각 프레임을 합성된 ImageData로 미리 렌더링해 두어 재생/클릭 시 즉시 그릴 수 있게 함
        const offscreen = document.createElement("canvas");
        offscreen.width = width;
        offscreen.height = height;
        const offCtx = offscreen.getContext("2d");

        const patchCanvas = document.createElement("canvas");
        const patchCtx = patchCanvas.getContext("2d");

        const composedFrames = [];
        let previousImageData = null;

        for (const frame of frames) {
          const { dims, patch, delay, disposalType } = frame;

          if (disposalType === 3) {
            previousImageData = offCtx.getImageData(0, 0, width, height);
          }

          patchCanvas.width = dims.width;
          patchCanvas.height = dims.height;
          const patchImageData = patchCtx.createImageData(dims.width, dims.height);
          patchImageData.data.set(patch);
          patchCtx.putImageData(patchImageData, 0, 0);

          offCtx.drawImage(patchCanvas, dims.left, dims.top);
          composedFrames.push({
            imageData: offCtx.getImageData(0, 0, width, height),
            delay: Math.max(delay || 100, 20),
          });

          if (disposalType === 2) {
            offCtx.clearRect(dims.left, dims.top, dims.width, dims.height);
          } else if (disposalType === 3 && previousImageData) {
            offCtx.putImageData(previousImageData, 0, 0);
          }
        }

        if (cancelled) return;
        framesRef.current = composedFrames;

        if (composedFrames.length === 1) {
          ctx.putImageData(composedFrames[0].imageData, 0, 0);
          stateRef.current = { frameIndex: 0, remainingLoops: 0, isPlaying: false };
          return;
        }

        startPlayback(initialLoops);
      } catch {
        if (!cancelled) setFallbackToImg(true);
      }
    };

    const startPlayback = (loops) => {
      const frames = framesRef.current;
      const canvas = canvasRef.current;
      if (!canvas || frames.length === 0) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      if (timerRef.current) clearTimeout(timerRef.current);

      stateRef.current = {
        frameIndex: 0,
        remainingLoops: loops,
        isPlaying: true,
      };

      const step = () => {
        if (cancelled) return;
        const { frameIndex, remainingLoops } = stateRef.current;
        const current = frames[frameIndex];
        ctx.putImageData(current.imageData, 0, 0);

        const isLastFrame = frameIndex === frames.length - 1;
        if (isLastFrame && remainingLoops <= 1) {
          stateRef.current.isPlaying = false;
          stateRef.current.remainingLoops = 0;
          return;
        }

        timerRef.current = setTimeout(() => {
          if (isLastFrame) {
            stateRef.current.remainingLoops -= 1;
            stateRef.current.frameIndex = 0;
          } else {
            stateRef.current.frameIndex += 1;
          }
          step();
        }, current.delay);
      };

      step();
    };

    loadAndPlay();

    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [src, initialLoops]);

  const handleClick = (e) => {
    const frames = framesRef.current;
    const canvas = canvasRef.current;
    if (!stateRef.current.isPlaying && frames.length > 1 && canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        if (timerRef.current) clearTimeout(timerRef.current);
        stateRef.current = {
          frameIndex: 0,
          remainingLoops: 1,
          isPlaying: true,
        };

        const step = () => {
          const { frameIndex, remainingLoops } = stateRef.current;
          const current = frames[frameIndex];
          ctx.putImageData(current.imageData, 0, 0);

          const isLastFrame = frameIndex === frames.length - 1;
          if (isLastFrame && remainingLoops <= 1) {
            stateRef.current.isPlaying = false;
            stateRef.current.remainingLoops = 0;
            return;
          }

          timerRef.current = setTimeout(() => {
            if (isLastFrame) {
              stateRef.current.remainingLoops -= 1;
              stateRef.current.frameIndex = 0;
            } else {
              stateRef.current.frameIndex += 1;
            }
            step();
          }, current.delay);
        };

        step();
      }
    }

    if (onClick) {
      onClick(e);
    }
  };

  if (fallbackToImg) {
    return (
      <img
        src={src}
        alt={alt}
        onClick={onClick}
        className={cn("object-contain", className)}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={alt}
      onClick={handleClick}
      className={cn("object-contain cursor-pointer", className)}
    />
  );
}
